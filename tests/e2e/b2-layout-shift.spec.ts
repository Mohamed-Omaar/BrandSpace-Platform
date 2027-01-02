import { expect, test, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { signIn } from './own-workspace';

/**
 * B2 (owner, 2026-11-14) — NOTHING JUMPS WHILE A PAGE FILLS IN.
 *
 * Cumulative Layout Shift under 0.1 on every main page, in English and Arabic,
 * with every picture held back 1.5 s: a tile, a cover or a piece of artwork
 * keeps its box from the first paint, so its picture arriving later moves
 * nothing around it.
 */

const PAGES = [
  'overview',
  'assets',
  'brand-brain',
  'content',
  'calendar',
  'analytics',
  'approvals',
  'copilot',
  'publishing',
] as const;

async function layoutShift(page: Page, path: string): Promise<number> {
  await page.goto(`${DASHBOARD_BASE_URL}${path}`);
  await page.waitForLoadState('networkidle');
  // Let the held-back pictures land and anything late settle.
  await page.waitForTimeout(2_000);
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as (PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          })[]) {
            if (!entry.hadRecentInput) total += entry.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => resolve(total), 250);
      }),
  );
}

for (const locale of ['en', 'ar'] as const) {
  test(`every main page shifts less than 0.1 while its pictures arrive late (${locale})`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.route('**/assets/file/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue();
    });
    await signIn(page, locale);
    const shifts: Record<string, number> = {};
    for (const name of PAGES) {
      shifts[name] = Number((await layoutShift(page, `/${locale}/${name}`)).toFixed(4));
    }
    test.info().annotations.push({ type: 'cls', description: JSON.stringify(shifts) });
    for (const [name, value] of Object.entries(shifts)) {
      expect(value, `${name} (${locale})`).toBeLessThan(0.1);
    }
  });
}

/*
 * The race made certain: the page is painted before its code arrives, as on a
 * slow phone. The first-visit hint has to be there from that first paint, and
 * once closed it must not come back even for a moment.
 */
for (const path of ['brand-brain', 'strategy'] as const) {
  test(`the first-visit hint moves nothing when the page's code arrives late (${path})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, 'en');
    const hint = page.getByTestId(path === 'strategy' ? 'hint-strategy' : 'hint-brain');
    await page.route('**/_next/static/**/*.js*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue();
    });

    expect(await layoutShift(page, `/en/${path}`), 'first visit').toBeLessThan(0.1);
    await expect(hint).toBeVisible();
    await hint.getByRole('button').click();
    await expect(hint).toHaveCount(0);

    await page.goto(`${DASHBOARD_BASE_URL}/en/${path}`, { waitUntil: 'commit' });
    await expect(page.locator('main h1, header h1').first()).toBeVisible();
    await expect(hint, 'closed before the code arrives').toBeHidden();
    expect(await layoutShift(page, `/en/${path}`), 'after closing it').toBeLessThan(0.1);
    await expect(hint).toHaveCount(0);
  });
}

/*
 * The phone header keeps the Copilot button's room from the first paint. It
 * used to appear only once the page's code had measured the button: on a page
 * with a short title that pushed the header's buttons onto a second row, and
 * until then the button stood over the menu button.
 */
for (const locale of ['en', 'ar'] as const) {
  test(`the phone header and its Copilot button are in place before the page's code arrives (${locale})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, locale);
    await page.route('**/_next/static/**/*.js*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      await route.continue();
    });
    const button = page.getByTestId('topbar-copilot');
    const slot = page.locator('.bsp-fab-slot');
    const places = async () => {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return {
        page: (await page.locator('#main').boundingBox())!,
        button: (await button.boundingBox())!,
        menu: (await page.getByTestId('open-navigation').boundingBox())!,
      };
    };
    for (const width of [320, 393, 480, 767]) {
      await page.setViewportSize({ width, height: 727 });
      await page.goto(`${DASHBOARD_BASE_URL}/${locale}/analytics`, { waitUntil: 'commit' });
      await expect(button).toBeVisible();
      const before = await places();
      await expect(slot, 'measured before the code arrived').not.toHaveAttribute('data-on', '');
      await expect(slot).toHaveAttribute('data-on', '');
      const after = await places();
      const at = `${width}px`;
      expect(Math.abs(after.page.y - before.page.y), `${at}: the page stays`).toBeLessThan(1);
      expect(Math.abs(after.button.x - before.button.x), `${at}: the button stays`).toBeLessThan(1);
      expect(Math.abs(after.button.y - before.button.y), `${at}: the button stays`).toBeLessThan(1);
      expect(Math.abs(after.button.width - before.button.width)).toBeLessThan(1);
      const { button: b, menu: m } = before;
      const over =
        b.x < m.x + m.width && m.x < b.x + b.width && b.y < m.y + m.height && m.y < b.y + b.height;
      expect(over, `${at}: the button is not over the menu button`).toBe(false);
    }
  });
}

test("Brand Brain's top card and queue are in their places before the page's code arrives", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'ar');
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    await route.continue();
  });
  const places = () =>
    page.evaluate(() =>
      ['brand-orb', 'completion-card', 'brand-brain-add', 'next-up', 'area-grid'].map((id) => {
        const box = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return [box.x, box.y, box.width] as const;
      }),
    );
  // The canvas keeps its default 300 pixels until the page's code sizes it.
  const sized = () =>
    page
      .getByTestId('brand-orb')
      .locator('canvas')
      .evaluate((canvas) => (canvas as HTMLCanvasElement).width !== 300);

  await page.goto(`${DASHBOARD_BASE_URL}/ar/brand-brain`, { waitUntil: 'commit' });
  await expect(page.getByTestId('area-grid')).toBeVisible();
  const before = await places();
  expect(await sized(), 'measured before the code arrived').toBe(false);
  await expect.poll(sized).toBe(true);
  await page.waitForTimeout(100);
  const after = await places();
  for (const [index, place] of after.entries()) {
    for (const [axis, value] of place.entries()) {
      expect(Math.abs(value - before[index]![axis]!), `part ${index} stays`).toBeLessThan(1);
    }
  }
});
