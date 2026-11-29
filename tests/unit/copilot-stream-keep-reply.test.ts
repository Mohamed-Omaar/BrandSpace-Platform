import { describe, expect, it } from 'vitest';
import type {
  AiGateway,
  AiGatewayRequest,
  AiGatewayResult,
  AiOutput,
} from '@brandspace/ai-gateway';
import {
  AGENT_TOOLS,
  lastFullSentence,
  runAgentTurn,
  type AgentEvent,
  type AgentPrepared,
  type LiveAuthorization,
} from '@brandspace/copilot';

/**
 * A COPILOT REPLY THAT STREAMED IS NEVER LOST (owner, 2026-11-29).
 *
 * Staging: the answer streamed, and when it ended it disappeared and an
 * error showed. Every way the end of a stream could fail is proven here,
 * without a database (a scripted gateway and orchestrator), in English and
 * Arabic:
 *
 *   - an answer stopped at the output limit is KEPT to its last full
 *     sentence, saved and charged normally;
 *   - a retry never repeats text: the page is told to drop what the failed
 *     attempt streamed (`reset`), so it shows the answer once;
 *   - an answer charged and then not saved is REFUNDED, audited, and the page
 *     is told so (`answer_not_saved`, `refunded`).
 */

const AUTH: LiveAuthorization = {
  userId: '00000000-0000-4000-8000-000000000001',
  roleKey: 'owner',
  permissionKeys: [
    ...new Set([...AGENT_TOOLS.map((tool) => tool.permission), 'copilot.use', 'credits.spend']),
  ],
  brandScope: [],
};

const prepared = (language: 'en' | 'ar'): AgentPrepared => ({
  sessionId: '00000000-0000-4000-8000-000000000005',
  brandId: '00000000-0000-4000-8000-0000000000b1',
  correlationId: '00000000-0000-4000-8000-000000000006',
  brandBrain: true,
  language,
  citations: [],
  history: [],
  reference: [],
  productFacts: [],
  surfaceLine: 'THE CUSTOMER OPENED YOU FROM: the Copilot page.',
  subjectLine: null,
  factAreas: [],
  lexicalMiss: false,
  missing: null,
});

/** One gateway call, as the gateway would make it: streamed pieces, maybe a retry. */
interface Call {
  /** Attempts in order; every attempt but the last fails after streaming. */
  readonly attempts: readonly (readonly string[])[];
  readonly output: AiOutput;
  readonly charged?: bigint;
}

function harness(
  calls: readonly Call[],
  options: { failSave?: boolean; language?: 'en' | 'ar'; refund?: bigint } = {},
) {
  const events: AgentEvent[] = [];
  const requests: AiGatewayRequest[] = [];
  const saved: string[] = [];
  const marks: string[] = [];
  const refunds: { workspaceId: string; requestId: string }[] = [];
  const audits: { aiRequestId: string; refundedMilli: bigint }[] = [];
  let index = 0;
  const gateway = {
    async execute(request: AiGatewayRequest): Promise<AiGatewayResult> {
      requests.push(request);
      const call = calls[index]!;
      index += 1;
      call.attempts.forEach((pieces, attempt) => {
        // The gateway's own rule: before a retry, if the attempt before streamed.
        if (attempt > 0) request.onDeltaReset?.();
        for (const piece of pieces) request.onDelta?.(piece);
      });
      return {
        requestId: `req-${index}`,
        status: 'SUCCEEDED',
        modelKey: 'scripted',
        attemptedModelKeys: ['scripted'],
        output: call.output,
        usage: {},
        creditsChargedMilli: call.charged ?? 4000n,
        providerCostMicroMinor: 1n,
        failureClass: null,
        failureMessage: null,
        replayed: false,
        latencyMs: 1,
      };
    },
    async refundCharge(input: { workspaceId: string; requestId: string }): Promise<bigint> {
      refunds.push(input);
      return options.refund ?? 4000n;
    },
  } as unknown as AiGateway;
  const copilot = {
    prepareAgentTurn: async () => prepared(options.language ?? 'en'),
    agentStopped: async () => false,
    markAgentTurn: async (_input: unknown, status: string) => {
      marks.push(status);
    },
    finishAgentTurn: async (_input: unknown, _prepared: unknown, answer: { text: string }) => {
      if (options.failSave) throw new Error('the database went away');
      saved.push(answer.text);
      return { messageId: 'msg-1' };
    },
    auditAnswerRefund: async (
      _input: unknown,
      refund: { aiRequestId: string; refundedMilli: bigint },
    ) => {
      audits.push(refund);
    },
  };
  const run = () =>
    runAgentTurn(
      {
        gateway,
        run: async (fn) => fn(copilot as never),
        tools: {
          knowledge: async () => null,
          quoteImage: async () => 0n,
          run: async () => ({ ok: true, content: 'Calendar: three posts this week.' }),
        },
        emit: (event) => events.push(event),
        signal: new AbortController().signal,
        limits: { maxRounds: 3, maxInputTokens: 50_000, autoSpendLimitMilli: 10_000n },
      },
      {
        workspaceId: '00000000-0000-4000-8000-0000000000aa',
        sessionId: '00000000-0000-4000-8000-000000000005',
        request: options.language === 'ar' ? 'ما خطة الأسبوع؟' : 'What is the plan this week?',
        authorization: AUTH,
        planKey: null,
        idempotencyKey: `turn-${Math.random()}`,
        expiresAt: null,
      },
    );
  return { run, events, requests, saved, marks, refunds, audits };
}

/** What the page shows: deltas appended, a reset keeping only the first `keep` characters. */
function shown(events: readonly AgentEvent[]): string {
  let text = '';
  for (const event of events) {
    if (event.type === 'delta') text += event.text;
    if (event.type === 'reset') text = text.slice(0, event.keep);
  }
  return text;
}

const answer = (text: string, truncated = false): AiOutput =>
  truncated ? { kind: 'text', text, truncated: true } : { kind: 'text', text };

const COPY = {
  en: {
    whole: 'Monday is the launch. Wednesday is the reel. Friday is the off',
    kept: 'Monday is the launch. Wednesday is the reel.',
  },
  ar: {
    whole: 'الاثنين هو الإطلاق. الأربعاء للمقطع القصير؟ الجمعة للعرض الخا',
    kept: 'الاثنين هو الإطلاق. الأربعاء للمقطع القصير؟',
  },
} as const;

describe('a reply stopped at the output limit is kept, saved and charged', () => {
  for (const language of ['en', 'ar'] as const) {
    it(`kept to its last full sentence (${language})`, async () => {
      const { whole, kept } = COPY[language];
      const h = harness([{ attempts: [[whole]], output: answer(whole, true) }], { language });
      const result = await h.run();
      expect(h.requests[0]?.acceptTruncatedText).toBe(true);
      expect(result.answer).toBe(kept);
      expect(h.saved).toEqual([kept]);
      // Charged normally: what the gateway charged is what the message reports.
      expect(result.creditsChargedMilli).toBe(4000n);
      expect(h.refunds).toEqual([]);
    });
  }

  it('the cut keeps whole sentences only: decimals and addresses are not ends; a list line is', () => {
    expect(lastFullSentence('Up 2.5 times. Visit brandspace.com for mo')).toBe('Up 2.5 times.');
    expect(lastFullSentence('1. Monday: launch\n2. Tuesday: caro')).toBe('1. Monday: launch');
    expect(lastFullSentence('هل نبدأ؟ نعم، سنبد')).toBe('هل نبدأ؟');
    expect(lastFullSentence('no full sentence at all')).toBe('no full sentence at all…');
    expect(lastFullSentence('A whole answer.')).toBe('A whole answer.');
  });
});

describe('a retry never repeats text', () => {
  for (const language of ['en', 'ar'] as const) {
    it(`the page drops what the failed attempt streamed (${language})`, async () => {
      const text = language === 'ar' ? 'خطة الأسبوع جاهزة.' : 'The week is planned.';
      const half = text.slice(0, 8);
      const h = harness(
        [{ attempts: [[half], [text.slice(0, 5), text.slice(5)]], output: answer(text) }],
        { language },
      );
      await h.run();
      expect(h.events.filter((event) => event.type === 'reset')).toEqual([
        { type: 'reset', keep: 0 },
      ]);
      expect(shown(h.events)).toBe(text);
    });

    it(`a retry in a later round keeps what the earlier rounds streamed (${language})`, async () => {
      const first = language === 'ar' ? 'سأنظر في التقويم. ' : 'Let me check the calendar. ';
      const second = language === 'ar' ? 'في التقويم ثلاثة منشورات.' : 'There are three posts.';
      const h = harness(
        [
          {
            attempts: [[first]],
            output: {
              kind: 'text',
              text: first,
              toolCalls: [{ id: 'c1', name: 'calendar__read', arguments: '{}' }],
            },
            charged: 0n,
          },
          { attempts: [[second.slice(0, 6)], [second]], output: answer(second) },
        ],
        { language },
      );
      await h.run();
      expect(h.events.filter((event) => event.type === 'reset')).toEqual([
        { type: 'reset', keep: first.length },
      ]);
      expect(shown(h.events)).toBe(first + second);
    });
  }
});

describe('an answer charged and then not saved is refunded and audited', () => {
  for (const language of ['en', 'ar'] as const) {
    it(`refunded, audited, and the page told so (${language})`, async () => {
      const text = language === 'ar' ? 'خطة الأسبوع جاهزة.' : 'The week is planned.';
      const h = harness([{ attempts: [[text]], output: answer(text) }], {
        language,
        failSave: true,
      });
      await expect(h.run()).rejects.toMatchObject({
        code: 'INTERNAL',
        publicDetails: { reason: 'answer_not_saved', refunded: true },
      });
      expect(h.refunds).toEqual([
        {
          workspaceId: '00000000-0000-4000-8000-0000000000aa',
          requestId: 'req-1',
          reason: expect.any(String),
        },
      ]);
      expect(h.audits).toEqual([{ aiRequestId: 'req-1', refundedMilli: 4000n }]);
      expect(h.marks).toContain('failed');
      // The text streamed before the failure: the page keeps it.
      expect(shown(h.events)).toBe(text);
    });
  }

  it('nothing charged: nothing to refund, and the page is told it was not refunded', async () => {
    const h = harness([{ attempts: [['Done.']], output: answer('Done.'), charged: 0n }], {
      failSave: true,
    });
    await expect(h.run()).rejects.toMatchObject({
      publicDetails: { reason: 'answer_not_saved', refunded: false },
    });
    expect(h.refunds).toEqual([]);
    expect(h.audits).toEqual([]);
  });
});
