import { expect, test, type Locator, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { signIn } from './own-workspace';

/**
 * THE COPILOT CHAT'S SCROLLBARS (owner, 2026-12-02) — the Copilot page and its
 * side panel only.
 *
 * Windows showed the browser's own scrollbars, with arrow buttons, in the chat.
 * Chrome and Edge draw their own bar whenever an element has `scrollbar-width`
 * or `scrollbar-color` (inherited from the frame's round 4 rule), and ignore
 * the site's thin, arrow-less one.
 *
 * Headless Chromium hides every scrollbar by default; these tests switch that
 * off, so Chromium draws real bars (classic ones, arrows included, as on
 * Windows) and their thickness can be measured:
 *
 *   - the message box starts at one line, grows to five, then scrolls; it has
 *     no bar until it overflows and no resize handle;
 *   - the suggestion chips stay in one row that scrolls sideways with no
 *     visible bar, fading at an edge with more behind it (start on the right
 *     in Arabic), and a mouse wheel scrolls it;
 *   - the conversation has the site's thin bar, with no arrows (Chromium's own
 *     bar, arrows included, is wider).
 *
 * Every other scroll area keeps the frame's rule (checked on the page's own
 * scroll area). English and Arabic; Edge is Chromium, the same engine.
 */

// The project's own launch options (the local Chromium, when one is named) and
// real scrollbars.
const chromium = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'];
test.use({
  launchOptions: {
    ...(chromium ? { executablePath: chromium } : {}),
    ignoreDefaultArgs: ['--hide-scrollbars'],
  },
});

/** The site's thin bars: UI-1 (8 px) and the frame's prototype bar (10 px). */
const SITE_BAR = { least: 8, most: 10 } as const;

/** How wide the vertical bar is: the box minus its client area and borders, in whole pixels. */
const barWidth = (box: Locator) =>
  box.evaluate((element) => {
    const html = element as HTMLElement;
    const style = getComputedStyle(element);
    const borders = Math.round(
      Number.parseFloat(style.borderInlineStartWidth) +
        Number.parseFloat(style.borderInlineEndWidth),
    );
    return Math.max(0, html.offsetWidth - html.clientWidth - borders);
  });

/** How tall the horizontal bar is. */
const barHeight = (box: Locator) =>
  box.evaluate((element) => {
    const html = element as HTMLElement;
    const style = getComputedStyle(element);
    const borders = Math.round(
      Number.parseFloat(style.borderBlockStartWidth) + Number.parseFloat(style.borderBlockEndWidth),
    );
    return Math.max(0, html.offsetHeight - html.clientHeight - borders);
  });

/** The browser's own bar in this page, for comparison: what Windows showed. */
const nativeBar = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;inset-block-start:0;inline-size:100px;block-size:100px;overflow-y:scroll;scrollbar-color:auto;scrollbar-width:thin';
    document.body.append(probe);
    const width = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return width;
  });

/** One of the site's thin, arrow-less bars (a pixel either way for rounding); the browser's own is wider. */
async function expectSiteBar(page: Page, width: number): Promise<void> {
  expect(width).toBeGreaterThanOrEqual(SITE_BAR.least - 1);
  expect(width).toBeLessThanOrEqual(SITE_BAR.most + 1);
  expect(width).toBeLessThan(await nativeBar(page));
}

const standard = (box: Locator) =>
  box.evaluate((element) => {
    const style = getComputedStyle(element);
    return { width: style.scrollbarWidth, color: style.scrollbarColor, resize: style.resize };
  });

async function typeLines(page: Page, box: Locator, lines: number): Promise<void> {
  await box.fill('');
  await box.focus();
  for (let line = 0; line < lines; line += 1) {
    if (line > 0) await page.keyboard.press('Shift+Enter');
    await page.keyboard.type(`line ${line + 1}`);
  }
}

for (const locale of ['en', 'ar'] as const) {
  test(`the message box grows to five lines, then scrolls with the thin bar (${locale})`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'Windows desktop browsers; the phone layout is post-launch');
    test.setTimeout(90_000);
    await signIn(page, locale);
    await page.goto(`${DASHBOARD_BASE_URL}/${locale}/copilot`);
    const box = page.getByTestId('copilot-request');
    await expect(box).toBeVisible();

    // One line, no bar, no resize handle, and Chromium told to use the site's bar.
    expect(await standard(box)).toEqual({ width: 'auto', color: 'auto', resize: 'none' });
    const one = (await box.boundingBox())!.height;
    expect(await barWidth(box)).toBe(0);

    await typeLines(page, box, 3);
    const three = (await box.boundingBox())!.height;
    expect(three).toBeGreaterThan(one);
    expect(await barWidth(box)).toBe(0);

    await typeLines(page, box, 5);
    const five = (await box.boundingBox())!.height;
    expect(five).toBeGreaterThan(three);
    expect(await barWidth(box)).toBe(0);

    // Past five lines it stops growing and scrolls, with the site's thin bar.
    await typeLines(page, box, 9);
    expect(Math.round((await box.boundingBox())!.height)).toBe(Math.round(five));
    await expectSiteBar(page, await barWidth(box));

    // Sent or cleared, it is one line again.
    await box.fill('');
    expect(Math.round((await box.boundingBox())!.height)).toBe(Math.round(one));
  });

  test(`the conversation scrolls with the thin bar; the rest of the page is unchanged (${locale})`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'Windows desktop browsers; the phone layout is post-launch');
    test.setTimeout(90_000);
    await signIn(page, locale);
    await page.goto(`${DASHBOARD_BASE_URL}/${locale}/copilot`);
    const log = page.getByTestId('copilot-conversation');
    await expect(log).toBeVisible();
    expect(await standard(log)).toMatchObject({ width: 'auto', color: 'auto' });

    // Taller than the conversation box, so it must scroll.
    await log.evaluate((element) => {
      const filler = document.createElement('div');
      filler.setAttribute('data-testid', 'filler');
      filler.style.blockSize = '3000px';
      element.append(filler);
    });
    await expectSiteBar(page, await barWidth(log));
    // In Arabic the bar sits on the left.
    // `clientLeft` counts a bar standing on the left.
    const side = await log.evaluate((element) =>
      element.clientLeft > Number.parseFloat(getComputedStyle(element).borderLeftWidth) + 1
        ? 'left'
        : 'right',
    );
    expect(side).toBe(locale === 'ar' ? 'left' : 'right');

    // Outside the chat, the frame's rule stands as it was.
    expect(await standard(page.locator('main.bsp-scroll'))).toMatchObject({ width: 'thin' });
  });

  test(`the suggestion chips: one row, no visible bar, soft edges, wheel-scrollable (${locale})`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'Windows desktop browsers; the phone layout is post-launch');
    test.setTimeout(90_000);
    await signIn(page, locale);
    await page.goto(`${DASHBOARD_BASE_URL}/${locale}/overview`);
    await page.getByTestId('topbar-copilot').click();
    const row = page.getByTestId('copilot-drawer').getByTestId('copilot-suggestions');
    await expect(row).toBeVisible();

    const chips = row.locator('button');
    expect(await chips.count()).toBeGreaterThan(3);
    // One row: every chip on the first chip's line.
    const tops = await chips.evaluateAll((all) =>
      all.map((chip) => Math.round(chip.getBoundingClientRect().top)),
    );
    expect(new Set(tops).size).toBe(1);

    // It overflows, and shows no bar.
    expect(await row.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    expect(await barHeight(row)).toBe(0);

    // At the start, the end fades; after a wheel turn, both; at the end, the start.
    await expect(row).toHaveAttribute('data-fade', 'end');
    const mask = await row.evaluate((element) => getComputedStyle(element).maskImage);
    expect(mask).toContain(locale === 'ar' ? 'to left' : 'to right');
    await row.hover();
    await page.mouse.wheel(0, 40);
    await expect(row).toHaveAttribute('data-fade', 'both');
    await row.evaluate((element) => {
      element.scrollLeft = getComputedStyle(element).direction === 'rtl' ? -1e6 : 1e6;
    });
    await expect(row).toHaveAttribute('data-fade', 'start');

    // A chip reached with the keyboard is scrolled into view.
    await chips.first().focus();
    await expect(row).toHaveAttribute('data-fade', 'end');
  });
}
