import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { CreditLedgerService } from '@brandspace/entitlements';
import { DASHBOARD_BASE_URL } from './apps';
import { answered } from './copilot-answered';
import { enter, ownWorkspace } from './own-workspace';
import { withPlatformPrisma } from './platform-prisma';

/**
 * A MESSAGE SENT TO THE COPILOT STAYS ON THE SCREEN, and so does its answer.
 *
 *   - on a slow connection the saved conversation can arrive after the person
 *     has already sent something: it goes above their message, never over it;
 *   - a connection that drops in the middle of an answer is said, with the
 *     words that arrived and Try again, never an answer that quietly vanishes;
 *     and when the server had saved the answer, it is shown, with no error.
 */
async function world(page: Page) {
  const own = await ownWorkspace('kept');
  await withPlatformPrisma(async (prisma) => {
    await prisma.creditWallet.upsert({
      where: { workspaceId: own.workspaceId },
      create: { workspaceId: own.workspaceId },
      update: {},
    });
    await new CreditLedgerService({ prisma }).grant({
      workspaceId: own.workspaceId,
      source: 'PROMOTIONAL_GRANT',
      credits: 100,
      reason: 'copilot message-kept end-to-end allowance',
      idempotencyKey: `e2e-kept-grant:${own.workspaceId}`,
    });
  });
  await enter(page, own.slug, 'en');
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

const mine = (page: Page) => page.getByTestId('copilot-message-user');
const answers = (page: Page) => page.getByTestId('copilot-message-assistant');
const conversation = '**/api/copilot/conversation';
const delta = (text: string) =>
  `event: delta\ndata: ${JSON.stringify({ type: 'delta', text })}\n\n`;
const streamed = (body: string) => ({
  status: 200,
  headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  body,
});

test('sent before the saved conversation arrives: the message and its answer stay', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await world(page);

  // The first read is answered by the server at once, and reaches the page late.
  let arrive = () => {};
  const late = new Promise<void>((resolve) => (arrive = resolve));
  let reads = 0;
  await page.route(conversation, async (route) => {
    reads += 1;
    if (reads > 1) return route.continue();
    const response = await route.fetch();
    await late;
    return route.fulfill({ response });
  });
  await page.goto(`${DASHBOARD_BASE_URL}/en/copilot`);
  await expect.poll(() => reads).toBe(1);
  const ask = `What is our tone of voice? ${randomUUID().slice(0, 6)}`;
  await send(page, ask);
  await expect(mine(page)).toContainText(ask);

  arrive();
  // A real answer replaces the greeting; both are read back from the server.
  await expect.poll(() => reads, { timeout: 30_000 }).toBe(2);
  await expect(page.getByTestId('copilot-propose')).toBeVisible();
  await expect(mine(page)).toHaveCount(1);
  await expect(mine(page)).toContainText(ask);
  await expect(answers(page)).toHaveCount(1);
});

test('the late conversation does not wipe a message that is still being answered', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await world(page);
  let arrive = () => {};
  const late = new Promise<void>((resolve) => (arrive = resolve));
  let answer = () => {};
  const answering = new Promise<void>((resolve) => (answer = resolve));
  await page.route(conversation, async (route) => {
    const response = await route.fetch();
    await late;
    return route.fulfill({ response });
  });
  await page.route('**/api/copilot/stream', async (route) => {
    await answering;
    await route.fulfill(streamed(`event: error\ndata: {"code":"INTERNAL","details":null}\n\n`));
  });
  await page.goto(`${DASHBOARD_BASE_URL}/en/copilot`);
  const ask = `Plan my week ${randomUUID().slice(0, 6)}`;
  await send(page, ask);
  await expect(mine(page)).toContainText(ask);
  const arrived = page.waitForResponse(conversation);
  arrive();
  await arrived;
  answer();
  // It failed, and what they wrote is still there to read and to send again.
  await expect(page.getByTestId('copilot-retry')).toBeVisible();
  await expect(mine(page)).toContainText(ask);
});

test('a connection that drops mid-answer keeps the words and says so', async ({ page }) => {
  test.setTimeout(90_000);
  await world(page);
  await page.goto(`${DASHBOARD_BASE_URL}/en/copilot`);
  // An earlier answer is saved: it must not be taken for the one that was lost.
  const earlier = `What is our tone of voice? ${randomUUID().slice(0, 6)}`;
  await send(page, earlier);
  await answered(page, earlier);
  await page.route('**/api/copilot/stream', (route) =>
    route.fulfill(streamed(delta('Monday is the launch.'))),
  );
  const ask = `Plan my week ${randomUUID().slice(0, 6)}`;
  await send(page, ask);
  await expect(page.getByTestId('copilot-error')).toBeVisible();
  await expect(page.getByTestId('copilot-retry')).toBeVisible();
  await expect(mine(page).last()).toContainText(ask);
  await expect(answers(page).last()).toContainText('Monday is the launch.');
  await expect(answers(page).last().getByTestId('copilot-worked-on')).toHaveText('Not saved');
});

test('a connection that drops after the answer was saved shows the answer, and no error', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await world(page);
  await page.route('**/api/copilot/stream', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    // Everything but the last event: the server saved it, the page never heard.
    await route.fulfill({ response, body: body.slice(0, body.indexOf('event: done')) });
  });
  await page.goto(`${DASHBOARD_BASE_URL}/en/copilot`);
  const ask = `What is our tone of voice? ${randomUUID().slice(0, 6)}`;
  await send(page, ask);
  await expect(mine(page)).toContainText(ask);
  await expect(page.getByTestId('copilot-propose')).toBeVisible();
  await expect(answers(page)).toHaveCount(1);
  await expect(page.getByTestId('copilot-error')).toHaveCount(0);
});

test('an answer that cannot be read back stays on the screen', async ({ page }) => {
  test.setTimeout(90_000);
  await world(page);
  const first = page.waitForResponse(conversation);
  await page.goto(`${DASHBOARD_BASE_URL}/en/copilot`);
  await first;
  await page.route(conversation, (route) => route.abort());
  const ask = `What is our tone of voice? ${randomUUID().slice(0, 6)}`;
  await send(page, ask);
  await answered(page, ask);
  await expect(page.getByTestId('copilot-propose')).toBeVisible();
  await expect(mine(page)).toContainText(ask);
  await expect(answers(page)).toHaveCount(1);
  await expect(answers(page).getByTestId('copilot-markdown')).not.toBeEmpty();
});
