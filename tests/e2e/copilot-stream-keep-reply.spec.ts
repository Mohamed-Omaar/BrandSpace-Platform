import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { CreditLedgerService } from '@brandspace/entitlements';
import { DASHBOARD_BASE_URL } from './apps';
import { enter, ownWorkspace } from './own-workspace';
import { withPlatformPrisma } from './platform-prisma';

/**
 * A COPILOT REPLY THAT STREAMED NEVER DISAPPEARS (owner, 2026-11-29).
 *
 * Staging: the answer streamed, then vanished and an error showed. The stream
 * is answered here by the test (the shape the API sends), so each ending is
 * exact:
 *
 *   - an error after the text: the text stays, marked "Not saved"; when the
 *     server returned the credits the banner says so; Try again sends the same
 *     words as a NEW turn (a new key, never a replay of the failed one);
 *   - a retry (`reset`): the text the failed attempt streamed is dropped, so
 *     the answer shows once.
 *
 * English and Arabic.
 */

const sse = (events: readonly [string, unknown][]) =>
  events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');

async function fresh(page: Page, locale: 'en' | 'ar') {
  const world = await ownWorkspace(`keep-${locale}`);
  await withPlatformPrisma(async (prisma) => {
    await prisma.creditWallet.upsert({
      where: { workspaceId: world.workspaceId },
      create: { workspaceId: world.workspaceId },
      update: {},
    });
    await new CreditLedgerService({ prisma }).grant({
      workspaceId: world.workspaceId,
      source: 'PROMOTIONAL_GRANT',
      credits: 100,
      reason: 'stream-keep end-to-end allowance',
      idempotencyKey: `e2e-keep-grant:${world.workspaceId}`,
    });
  });
  await enter(page, world.slug, locale);
  // The page loads the saved conversation once it opens, and that load
  // replaces what is on screen: send only after it, so it cannot clear the
  // turn under test.
  const loaded = page.waitForResponse(
    (response) => response.url().includes('/api/copilot/conversation') && response.ok(),
  );
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/copilot`);
  await loaded;
}

async function send(page: Page, text: string): Promise<void> {
  await expect
    .poll(async () => {
      await page.getByTestId('copilot-request').fill(text);
      return page.getByTestId('copilot-propose').isEnabled();
    })
    .toBe(true);
  await page.getByTestId('copilot-request').press('Enter');
}

const WORDS = {
  en: {
    ask: 'Plan my week',
    reply: 'Monday is the launch. Wednesday is the reel.',
    notSaved: 'Not saved',
    refunded: 'its credits were returned',
    retry: 'Try again',
  },
  ar: {
    ask: 'خطط لأسبوعي',
    reply: 'الاثنين هو الإطلاق. الأربعاء للمقطع القصير.',
    notSaved: 'لم يُحفظ',
    refunded: 'فأُعيد رصيدها',
    retry: 'حاول مرة أخرى',
  },
} as const;

for (const locale of ['en', 'ar'] as const) {
  const words = WORDS[locale];

  test(`an error after the answer streamed: the answer stays, marked, with Try again (${locale})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await fresh(page, locale);
    const sent: { request: string; idempotencyKey: string }[] = [];
    await page.route('**/api/copilot/stream', async (route: Route) => {
      sent.push(route.request().postDataJSON() as { request: string; idempotencyKey: string });
      await route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
        body: sse([
          ['delta', { type: 'delta', text: words.reply.slice(0, 10) }],
          ['delta', { type: 'delta', text: words.reply.slice(10) }],
          ['error', { code: 'INTERNAL', details: { reason: 'answer_not_saved', refunded: true } }],
        ]),
      });
    });
    const ask = `${words.ask} ${randomUUID().slice(0, 6)}`;
    await send(page, ask);

    const kept = page.getByTestId('copilot-message-assistant').last();
    await expect(kept).toContainText(words.reply);
    await expect(kept.getByTestId('copilot-worked-on')).toHaveText(words.notSaved);
    await expect(page.getByTestId('copilot-error')).toContainText(words.refunded);

    // Try again: the same words, a new turn.
    await page.getByTestId('copilot-retry').click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]?.request).toBe(ask);
    expect(sent[1]?.idempotencyKey).not.toBe(sent[0]?.idempotencyKey);
  });

  test(`a retry never repeats text: what the failed attempt streamed is dropped (${locale})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await fresh(page, locale);
    await page.route('**/api/copilot/stream', (route: Route) =>
      route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
        body: sse([
          ['delta', { type: 'delta', text: words.reply.slice(0, 12) }],
          ['reset', { type: 'reset', keep: 0 }],
          ['delta', { type: 'delta', text: words.reply }],
          // Ended by an error so the page keeps what it was shown, to read it.
          ['error', { code: 'INTERNAL', details: null }],
        ]),
      }),
    );
    await send(page, `${words.ask} ${randomUUID().slice(0, 6)}`);
    const kept = page.getByTestId('copilot-message-assistant').last();
    await expect(kept).toContainText(words.reply);
    // Once, not the first piece and then the whole answer again.
    const text = (await kept.getByTestId('copilot-markdown').innerText()).trim();
    expect(text).toBe(words.reply);
  });
}
