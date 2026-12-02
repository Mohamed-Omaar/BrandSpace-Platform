import { expect, test, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { signIn } from './own-workspace';

/**
 * THE LOADING PANEL STANDS IN THE PAGE'S PLACE, NEVER OUTSIDE THE LAYOUT
 * (owner, 2026-12-02).
 *
 * Staging: after a refresh, the first press on a sidebar item drew the
 * loading skeleton ("Loading… 0:00") outside the app layout. The page loaded
 * first keeps its panel inside its own shell's pass-through boxes until the
 * layout takes the rail over, and the rule that hides the old panel did not
 * reach it there: both panels stood in the grid, so the loading one fell into
 * a second row, under the rail. The second press looked right only because
 * that page was already cached and the skeleton never showed.
 *
 * Proven on two presses after a reload, each to a page held back 2 s, in
 * English and Arabic: the loading panel has exactly the page panel's box, the
 * old panel is hidden, the rail keeps its full height, and there is no clock.
 */

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const round = (box: Box): Box => ({
  x: Math.round(box.x),
  y: Math.round(box.y),
  width: Math.round(box.width),
  height: Math.round(box.height),
});

async function hold(page: Page, locale: string, path: string): Promise<void> {
  await page.route(`**/${locale}/${path}**`, async (route) => {
    if (route.request().headers()['rsc'] === '1') {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
    await route.continue();
  });
}

async function pressAndMeasure(
  page: Page,
  testId: string,
  panel: Box,
  rail: Box,
  locale: 'en' | 'ar',
): Promise<void> {
  await page.getByTestId(testId).click();
  const loading = page.getByTestId('page-loading');
  await expect(loading).toBeVisible();

  // In the page's place, to the pixel.
  expect(round((await loading.boundingBox())!)).toEqual(panel);
  // The page being left is hidden, not standing beside it.
  await expect(page.locator('.bs-panel.bsp-main:not(.bsp-loading-panel)')).toBeHidden();
  // The rail keeps its whole height (it used to share its column with the skeleton).
  expect(round((await page.getByTestId('sidebar').boundingBox())!)).toEqual(rail);

  // "Loading…" and no clock.
  const status = loading.getByTestId('page-loading-status');
  await expect(status).toContainText(locale === 'ar' ? 'جارٍ التحميل' : 'Loading');
  await expect(status.getByTestId('page-loading-status-time')).toHaveCount(0);
  await expect(status).not.toContainText(/\d:\d\d/);

  await expect(loading).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('heading')).toBeVisible();
}

for (const locale of ['en', 'ar'] as const) {
  test(`after a refresh, the loading panel stands in the page's place (${locale})`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'the rail is the desktop’s; the phone layout is post-launch');
    test.setTimeout(90_000);
    await signIn(page, locale);
    await page.goto(`${DASHBOARD_BASE_URL}/${locale}/overview`);
    await page.reload();
    await expect(page.getByTestId('heading')).toBeVisible();

    const panel = round((await page.locator('.bs-panel.bsp-main').first().boundingBox())!);
    const rail = round((await page.getByTestId('sidebar').boundingBox())!);
    await hold(page, locale, 'assets');
    await hold(page, locale, 'calendar');

    // The first press after the refresh: the layout takes the rail over here.
    await pressAndMeasure(page, 'nav-assets', panel, rail, locale);
    // A later press, once the layout holds the rail.
    await pressAndMeasure(page, 'nav-calendar', panel, rail, locale);
  });
}

/*
 * Owner, 2026-12-02 (CI on #136): Notes, Notifications and the Copilot are
 * links that open an overlay instead of a page. Their press is not a page on
 * its way: no loading panel, and the page (with the overlay in it) stays.
 */
for (const locale of ['en', 'ar'] as const) {
  test(`a top-bar link that opens an overlay shows no loading panel (${locale})`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'the top bar is the desktop’s; the phone layout is post-launch');
    test.setTimeout(90_000);
    await signIn(page, locale);
    await page.goto(`${DASHBOARD_BASE_URL}/${locale}/overview`);
    await page.reload();
    await expect(page.getByTestId('heading')).toBeVisible();
    // One page change first: from then on the layout holds the frame and
    // would draw a loading panel (the CI failure came after Approvals).
    await page.getByTestId('nav-calendar').click();
    await page.waitForURL(new RegExp(`/${locale}/calendar$`));
    await expect(page.getByTestId('heading')).toBeVisible();
    const page0 = page.locator('.bs-panel.bsp-main:not(.bsp-loading-panel)').first();

    for (const [trigger, overlay] of [
      ['topbar-notes', 'notes-popover'],
      ['topbar-notifications', 'notifications-feed'],
      ['topbar-copilot', 'copilot-drawer'],
    ] as const) {
      await page.getByTestId(trigger).click();
      await expect(page.getByTestId(overlay)).toBeVisible();
      // Sampled, never retried: a page on its way would show after 150 ms and
      // give up only after 10 s, so a retrying assertion would wait it out.
      for (let sample = 0; sample < 10; sample += 1) {
        await page.waitForTimeout(100);
        expect(await page.getByTestId('page-loading').count()).toBe(0);
        expect(await page0.isVisible()).toBe(true);
      }
      await expect(page.getByTestId(overlay)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/${locale}/calendar$`));
      await page.keyboard.press('Escape');
      await expect(page.getByTestId(overlay)).toBeHidden();
    }
  });
}
