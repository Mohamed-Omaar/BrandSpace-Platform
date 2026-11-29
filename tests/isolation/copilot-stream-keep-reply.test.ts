import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AiGateway,
  type AiConfiguration,
  type AiFailureClass,
  type AiProviderAdapter,
  type TextRequest,
  type TextResult,
} from '@brandspace/ai-gateway';
import { CreditLedgerService, type CreditPolicy } from '@brandspace/entitlements';
import { appRoleClient, createIsolationFixtures, type IsolationFixtures } from './fixtures';

/**
 * A COPILOT REPLY THAT STREAMED IS NEVER LOST (owner, 2026-11-29) — the
 * gateway and the ledger, against real PostgreSQL.
 *
 *   - a retry after an attempt that streamed: the caller is told to drop that
 *     attempt's text (`onDeltaReset`), once, and the message is charged once;
 *   - a reply stopped at the output limit: accepted and charged normally when
 *     the caller keeps it (`acceptTruncatedText`); otherwise it fails as
 *     before and charges nothing;
 *   - a charge whose answer could not be saved: refunded into the wallet as
 *     REFUND rows, once however often it is asked, never across workspaces.
 */

const POLICY: CreditPolicy = {
  hardStopAtZero: true,
  purchasedPackExpiryMonths: 12,
  promotionalExpiryMonths: 3,
  planGrantExpiryMonths: 0,
  lowBalanceThresholdPercents: [],
  reservationTimeoutSeconds: 900,
};
const MODEL = 'scripted-model';
const TASK = 'copilot.chat';

type Attempt =
  | { readonly stream: readonly string[]; readonly fail: 'unavailable' }
  | { readonly stream: readonly string[]; readonly truncated?: boolean };
const script: Attempt[] = [];

class ScriptedError extends Error {
  constructor(readonly failureClass: AiFailureClass) {
    super('scripted');
  }
}

class ScriptedAdapter implements AiProviderAdapter {
  readonly key = 'scripted';
  readonly supportedModalities = ['text'] as const;
  async testConnection() {
    return { ok: true, latencyMs: 0, message: 'ok' };
  }
  async generateText(request: TextRequest): Promise<TextResult> {
    const next = script.shift() ?? { stream: ['Fine.'] };
    for (const piece of next.stream) request.onDelta?.(piece);
    if ('fail' in next) throw new ScriptedError('PROVIDER_UNAVAILABLE');
    if (next.truncated && !request.acceptTruncated) throw new ScriptedError('OUTPUT_TRUNCATED');
    return {
      text: next.stream.join(''),
      usage: { promptTokens: 40, completionTokens: 20 },
      modelKey: request.modelKey,
      ...(next.truncated ? { truncated: true } : {}),
    };
  }
  classifyError(error: unknown): AiFailureClass {
    return error instanceof ScriptedError ? error.failureClass : 'UNKNOWN';
  }
}

function configuration(): AiConfiguration {
  return {
    providers: [
      {
        key: 'scripted',
        baseUrl: 'https://scripted.invalid',
        apiKeySecretRef: null,
        status: 'active',
        timeoutMs: 30_000,
      },
    ],
    models: [
      {
        key: MODEL,
        providerKey: 'scripted',
        modality: 'text',
        qualityTier: 'fast',
        status: 'available',
        disableSwitch: false,
      },
    ],
    costBases: [
      {
        modelKey: MODEL,
        inputCostPerUnitMicroMinor: 15_000,
        outputCostPerUnitMicroMinor: 60_000,
        costUnit: '1k_tokens',
        costCurrency: 'USD',
      },
    ],
    routingRules: [
      {
        taskKey: TASK,
        scope: 'global',
        planKey: null,
        workspaceId: null,
        primaryModelKey: MODEL,
        fallbackModelKeys: [],
        timeoutMs: 5_000,
        maxCostPerRequestMinor: null,
        priority: 0,
        parameters: {
          temperature: 1,
          maxOutputTokens: 1_200,
          promptTemplateVersion: 1,
          persistOutput: false,
          outputRetentionDays: null,
        },
        retryPolicy: { maxAttempts: 2, backoff: 'none', initialDelayMs: 0, jitter: false },
        moderateInput: false,
        moderationModelKey: null,
      },
    ],
    creditRules: [
      {
        taskKey: TASK,
        modelKey: MODEL,
        baseMilliCredits: 4000,
        perUnitMilliCredits: 0,
        unit: 'request',
      },
    ],
    budgets: {
      defaults: {
        creditsPerDayMilli: null,
        creditsPerMonthMilli: null,
        maxConcurrentRequests: null,
      },
      perPlan: [],
    },
  };
}

let fixtures: IsolationFixtures;
let app: PrismaClient;
let platform: PrismaClient;
let ledger: CreditLedgerService;
let gateway: AiGateway;

const wallet = (workspaceId: string) =>
  platform.creditWallet.findUniqueOrThrow({ where: { workspaceId } });

/** One message, as the Copilot asks for it; what the page would show, and the outcome. */
async function ask(options: { keepCut?: boolean } = {}) {
  let shown = '';
  let resets = 0;
  const result = await gateway.execute({
    workspaceId: fixtures.a.workspaceId,
    userId: fixtures.a.userId,
    taskKey: TASK,
    planKey: null,
    idempotencyKey: `stream-keep-${randomUUID()}`,
    input: {
      kind: 'text',
      prompt: 'You are the Copilot.',
      conversation: [{ role: 'user', text: 'Plan?' }],
    },
    onDelta: (text) => {
      shown += text;
    },
    onDeltaReset: () => {
      resets += 1;
      shown = '';
    },
    ...(options.keepCut ? { acceptTruncatedText: true } : {}),
  });
  return { result, shown, resets };
}

beforeAll(async () => {
  app = appRoleClient();
  fixtures = await createIsolationFixtures(app);
  const connectionString = process.env['DATABASE_PLATFORM_URL'];
  if (!connectionString) throw new Error('DATABASE_PLATFORM_URL is required.');
  platform = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  ledger = new CreditLedgerService({ prisma: platform, policy: POLICY });
  gateway = new AiGateway({
    prisma: platform,
    ledger,
    adapters: new Map<string, AiProviderAdapter>([['scripted', new ScriptedAdapter()]]),
    configuration: { load: async () => configuration() },
    credentials: { resolve: async () => null },
    environment: 'DEVELOPMENT',
  });
  for (const workspaceId of [fixtures.a.workspaceId, fixtures.b.workspaceId]) {
    await platform.creditWallet.upsert({
      where: { workspaceId },
      create: { workspaceId },
      update: {},
    });
    await ledger.grant({
      workspaceId,
      source: 'PLAN_GRANT',
      credits: 200,
      reason: 'stream-keep fixture allowance',
      idempotencyKey: `stream-keep-grant-${workspaceId}`,
    });
  }
}, 120_000);

beforeEach(() => {
  script.length = 0;
});

afterAll(async () => {
  await app?.$disconnect();
  await platform?.$disconnect();
});

describe('a retry never repeats text', () => {
  for (const [language, partial, whole] of [
    ['en', ['The week ', 'is pl'], ['The week ', 'is planned.']],
    ['ar', ['خطة ', 'الأسب'], ['خطة ', 'الأسبوع جاهزة.']],
  ] as const) {
    it(`the caller drops the failed attempt's text once; charged once (${language})`, async () => {
      const before = await wallet(fixtures.a.workspaceId);
      script.push({ stream: partial, fail: 'unavailable' }, { stream: whole });
      const { result, shown, resets } = await ask();
      expect(result.status).toBe('SUCCEEDED');
      expect(resets).toBe(1);
      expect(shown).toBe(whole.join(''));
      const after = await wallet(fixtures.a.workspaceId);
      expect(before.balanceMilliCredits - after.balanceMilliCredits).toBe(4000n);
    });
  }

  it('a first attempt that streamed nothing asks for no reset', async () => {
    script.push({ stream: [], fail: 'unavailable' }, { stream: ['Fine.'] });
    const { resets, shown } = await ask();
    expect(resets).toBe(0);
    expect(shown).toBe('Fine.');
  });
});

describe('a reply stopped at the output limit', () => {
  for (const [language, text] of [
    ['en', 'Monday is the launch. Wednesday is the re'],
    ['ar', 'الاثنين هو الإطلاق. الأربعاء للمقط'],
  ] as const) {
    it(`kept when the caller keeps it: SUCCEEDED, marked truncated, charged normally (${language})`, async () => {
      const before = await wallet(fixtures.a.workspaceId);
      script.push({ stream: [text], truncated: true });
      const { result } = await ask({ keepCut: true });
      expect(result.status).toBe('SUCCEEDED');
      expect(result.output).toMatchObject({ kind: 'text', text, truncated: true });
      expect(result.creditsChargedMilli).toBe(4000n);
      const after = await wallet(fixtures.a.workspaceId);
      expect(before.balanceMilliCredits - after.balanceMilliCredits).toBe(4000n);
    });
  }

  it('otherwise it fails as before, OUTPUT_TRUNCATED, and charges nothing', async () => {
    const before = await wallet(fixtures.a.workspaceId);
    script.push({ stream: ['Cut off'], truncated: true });
    const { result } = await ask();
    expect(result.status).toBe('FAILED');
    expect(result.failureClass).toBe('OUTPUT_TRUNCATED');
    const after = await wallet(fixtures.a.workspaceId);
    expect(after.balanceMilliCredits).toBe(before.balanceMilliCredits);
    expect(after.reservedMilliCredits).toBe(before.reservedMilliCredits);
  });
});

describe('an answer charged and not saved is refunded', () => {
  it('the whole charge goes back as REFUND rows, once, however often it is asked', async () => {
    const before = await wallet(fixtures.a.workspaceId);
    script.push({ stream: ['Saved? No.'] });
    const { result } = await ask();
    expect(result.creditsChargedMilli).toBe(4000n);

    const refunded = await gateway.refundCharge({
      workspaceId: fixtures.a.workspaceId,
      requestId: result.requestId,
      reason: 'copilot: answer not saved',
    });
    expect(refunded).toBe(4000n);
    const after = await wallet(fixtures.a.workspaceId);
    expect(after.balanceMilliCredits).toBe(before.balanceMilliCredits);
    expect(after.reservedMilliCredits).toBe(before.reservedMilliCredits);

    const request = await platform.aiRequest.findUniqueOrThrow({ where: { id: result.requestId } });
    const rows = await platform.creditTransaction.findMany({
      where: { reservationId: request.creditReservationId!, type: 'REFUND' },
    });
    expect(rows.reduce((sum, row) => sum + row.amountMilliCredits, 0n)).toBe(4000n);

    // Asked again (a retry, a second failure): nothing more goes back.
    expect(
      await gateway.refundCharge({
        workspaceId: fixtures.a.workspaceId,
        requestId: result.requestId,
        reason: 'copilot: answer not saved',
      }),
    ).toBe(0n);
    expect((await wallet(fixtures.a.workspaceId)).balanceMilliCredits).toBe(
      before.balanceMilliCredits,
    );
  });

  it('another workspace cannot refund it', async () => {
    script.push({ stream: ['Mine.'] });
    const { result } = await ask();
    const otherBefore = await wallet(fixtures.b.workspaceId);
    expect(
      await gateway.refundCharge({
        workspaceId: fixtures.b.workspaceId,
        requestId: result.requestId,
        reason: 'not theirs',
      }),
    ).toBe(0n);
    expect((await wallet(fixtures.b.workspaceId)).balanceMilliCredits).toBe(
      otherBefore.balanceMilliCredits,
    );
  });
});
