import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { scaled } from './scale';
import { E2E_VISUAL_FILE, type E2eVisualFixture } from './env';

/**
 * THE GEOMETRY OF BRAND BRAIN — docs/UI-FIDELITY-CONTRACT.md §6.3.93.
 *
 * REPLACED (D-633): the numbers were the prototype's big orb and its hero; the
 * owner's design of 2026-12-29 superseded them, so they are now that design's
 * and the baselines were re-taken in the same change. The rules stay: the orb
 * is transparent and never carries the brand's name, and the rest is DOM.
 *
 * TWO KINDS OF ASSERTION, AND THE FIRST IS THE BINDING ONE.
 *
 * 1. DOM GEOMETRY, transcribed here, not imported, so an edit to the stylesheet
 *    cannot make this file agree with it. It means the same on every machine.
 *
 * 2. SCREENSHOT COMPARISON against committed baselines, skipped where
 *    `BRANDSPACE_VISUAL_BASELINE` is explicitly `0`: two machines with other
 *    fonts installed draw the same layout differently, so the first half is
 *    what gates the build.
 *
 * The project sets `reducedMotion: reduce`, so the orb draws one frame (D-86);
 * its links are bent at random, so the canvas alone is hidden for a picture.
 */

const PIXEL_COMPARISON = process.env['BRANDSPACE_VISUAL_BASELINE'] !== '0';

function fixture(): E2eVisualFixture {
  try {
    return JSON.parse(readFileSync(E2E_VISUAL_FILE, 'utf8')) as E2eVisualFixture;
  } catch {
    throw new Error(
      'The visual fixture is missing. Run `pnpm e2e:seed` first — `pnpm test:e2e` does it for you.',
    );
  }
}

/* --- the design's own numbers, transcribed ------------------------------- */

/** D-484: the product draws them at 0.88, so every comparison scales them. */
const DESIGN = {
  orb: 92,
  orbPhone: 64,
  cardRadius: 22,
  bar: 260,
  barParts: 10,
  areas: 8,
  areaName: 200,
} as const;

const MOBILE = { width: 390, height: 844 };

/* --- helpers -------------------------------------------------------------- */

async function signIn(page: Page, locale: 'en' | 'ar'): Promise<void> {
  const { email, password, workspaceSlug } = fixture();
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/sign-in`);
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.click('[data-testid="signin-submit"]');
  await page.waitForURL(
    (url) => !url.pathname.endsWith('/sign-in') || url.searchParams.has('error'),
  );

  /*
   * THE CHOOSER IS NOT OPTIONAL. Sign-in lands on it whenever no workspace is
   * active, and navigating straight to the route from there bounces back to it
   * — which is how this suite first failed, with every assertion reporting that
   * the orb was missing from a page that was never the Brand Brain page.
   */
  await page.click(`[data-testid="choose-workspace-${workspaceSlug}"]`);
  await page.waitForURL(new RegExp(`/${locale}/overview$`));

  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/brand-brain`);
  await settle(page);
}

/** Fonts first, then the orb's first frame, which sizes its canvas. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      page
        .getByTestId('brand-orb')
        .locator('canvas')
        .evaluate((canvas) => (canvas as HTMLCanvasElement).width),
    )
    .not.toBe(300);
}

async function box(locator: Locator): Promise<{ width: number; height: number }> {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error('element has no box');
  return { width: bounds.width, height: bounds.height };
}

const style = (locator: Locator, property: string): Promise<string> =>
  locator.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

/**
 * The comparison picture, with the orb's particles HIDDEN rather than masked: a
 * mask would paint over the card behind them as well.
 */
async function shot(page: Page, name: string, target?: Locator): Promise<void> {
  if (!PIXEL_COMPARISON) return;
  await page.addStyleTag({ content: '.bsp-bb-orb canvas { visibility: hidden !important; }' });
  try {
    await expect(target ?? page).toHaveScreenshot(name);
  } finally {
    // Undo it, so a later assertion in the same test sees the real page.
    await page.addStyleTag({ content: '.bsp-bb-orb canvas { visibility: visible !important; }' });
  }
}

/* --- the page ------------------------------------------------------------- */

test.describe('the page has the approved design’s geometry', () => {
  test('the top card: a small transparent orb, and a bar of ten parts', async ({ page }) => {
    await signIn(page, 'en');
    const hero = page.getByTestId('brand-brain-hero');
    expect(await style(hero, 'border-radius')).toBe(`${scaled(DESIGN.cardRadius)}px`);

    // The particles are drawn on the card itself: no container, and no name.
    for (const id of ['brand-orb', 'orb-center']) {
      const orb = page.getByTestId(id);
      const size = await box(orb);
      expect(Math.abs(size.width - scaled(DESIGN.orb))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(size.height - scaled(DESIGN.orb))).toBeLessThanOrEqual(0.5);
      expect(await style(orb, 'background-color')).toBe('rgba(0, 0, 0, 0)');
      expect(await style(orb, 'border-radius')).toBe('50%');
      await expect(orb).toHaveText('');
    }

    const bar = hero.locator('.bsp-bb-seg');
    expect(Math.abs((await box(bar)).width - scaled(DESIGN.bar))).toBeLessThanOrEqual(0.5);
    await expect(bar.locator('i')).toHaveCount(DESIGN.barParts);
    // Started is hollow and is counted in words, so the bar never looks finished.
    const begun = bar.locator('i[data-level="1"]');
    expect(await begun.count()).toBeGreaterThan(0);
    expect(await style(begun.first(), 'background-color')).toBe('rgba(0, 0, 0, 0)');
    expect(await style(begun.first(), 'box-shadow')).toContain('inset');
    await expect(hero.getByTestId('completion-started')).toHaveText(
      `Started, not complete: ${await begun.count()}`,
    );

    await shot(page, 'top-desktop-en.png', hero);
  });

  test('eight areas in three groups, each a name column beside its facts', async ({ page }) => {
    await signIn(page, 'en');
    const rows = page.getByTestId('area-grid').locator('[data-testid^="area-row-"]');
    await expect(rows).toHaveCount(DESIGN.areas);
    await expect(page.locator('[data-testid^="fact-group-"]')).toHaveCount(3);
    for (const row of await rows.all()) {
      const name = (await style(row, 'grid-template-columns')).split(' ')[0]!;
      expect(Math.abs(Number.parseFloat(name) - scaled(DESIGN.areaName))).toBeLessThanOrEqual(0.5);
    }
  });

  test('on a phone it stacks and nothing scrolls sideways', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await signIn(page, 'en');
    const orb = await box(page.getByTestId('brand-orb'));
    expect(Math.abs(orb.width - scaled(DESIGN.orbPhone))).toBeLessThanOrEqual(0.5);
    expect(await sideways(page)).toBeLessThanOrEqual(1);
    await shot(page, 'top-mobile-en.png', page.getByTestId('brand-brain-hero'));
  });
});

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/* --- right to left -------------------------------------------------------- */

test.describe('Arabic renders the same design, mirrored', () => {
  test('the orb is first on the right and the menu last on the left', async ({ page }) => {
    await signIn(page, 'ar');
    expect(await page.getAttribute('html', 'dir')).toBe('rtl');
    const orb = (await page.getByTestId('brand-orb').boundingBox())!;
    const text = (await page.getByTestId('completion-card').boundingBox())!;
    const add = (await page.getByTestId('brand-brain-add').boundingBox())!;
    expect(orb.x).toBeGreaterThanOrEqual(text.x + text.width);
    expect(text.x).toBeGreaterThanOrEqual(add.x + add.width);
    await shot(page, 'top-desktop-ar.png', page.getByTestId('brand-brain-hero'));
  });

  test('the Arabic phone layout holds together', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await signIn(page, 'ar');
    expect(await sideways(page)).toBeLessThanOrEqual(1);
    await shot(page, 'top-mobile-ar.png', page.getByTestId('brand-brain-hero'));
  });
});

/* --- asking: the Copilot (PR B, D-594) ------------------------------------ */

test.describe('the orb centre asks the Copilot (the chat card is retired)', () => {
  test('the centre opens the Copilot side panel over the page; the hero stays', async ({
    page,
  }) => {
    await signIn(page, 'en');
    await page.getByTestId('orb-center').click();
    const drawer = page.getByTestId('copilot-drawer');
    await expect(drawer).toBeVisible();
    // No chat card replaces the hero: the page stays, the panel floats beside it.
    await expect(page.getByTestId('brand-brain-hero')).toBeVisible();
    await expect(page.getByTestId('brand-chat')).toHaveCount(0);
    await expect(page.getByTestId('tab-chat')).toHaveCount(0);
  });

  test('the panel stays inside the window when a message is sent, its composer reachable (D-592)', async ({
    page,
  }) => {
    // The retired chat card had a fixed height. The Copilot side panel is as
    // tall as its content, capped at the window (D-592, #112): whatever is
    // sent, it never runs past the window and Send stays on screen.
    await signIn(page, 'en');
    await page.getByTestId('orb-center').click();
    const drawer = page.getByTestId('copilot-drawer');
    await expect(drawer).toBeVisible();
    for (const question of [
      `What is our tone of voice? (${Date.now()})`,
      `And our positioning? (${Date.now()})`,
    ]) {
      const answered = await drawer.getByTestId('copilot-message-assistant').count();
      await expect
        .poll(
          async () => {
            await drawer.getByTestId('copilot-request').fill(question);
            return drawer.getByTestId('copilot-propose').isEnabled();
          },
          { timeout: 30_000 },
        )
        .toBe(true);
      await drawer.getByTestId('copilot-propose').click();
      await expect
        .poll(async () => drawer.getByTestId('copilot-message-assistant').count(), {
          timeout: 30_000,
        })
        .toBeGreaterThan(answered);
    }
    const viewport = page.viewportSize();
    const panel = await drawer.boundingBox();
    expect((panel?.y ?? 0) + (panel?.height ?? 0)).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
    await expect(drawer.getByTestId('copilot-propose')).toBeInViewport();
  });
});

/* --- an open area --------------------------------------------------------- */

test.describe('an open area', () => {
  test('opens in place of the rows, in two columns', async ({ page }) => {
    await signIn(page, 'en');

    await page.getByTestId('area-card-IDENTITY').click();
    const area = page.getByTestId('area-drawer');
    await expect(area).toBeVisible();

    // The prototype opens the area where the cards were (lines 817–866): the
    // hero, the queue and the rows give way, and the facts sit beside
    // what is waiting, `1.3fr 1fr`.
    await expect(page.getByTestId('area-grid')).toHaveCount(0);
    await expect(page.getByTestId('brand-brain-hero')).toHaveCount(0);
    const facts = await box(page.locator('.bsp-bb-facts'));
    const waiting = await box(page.getByTestId('drawer-review'));
    expect(facts.width / waiting.width).toBeGreaterThan(1.2);
    expect(facts.width / waiting.width).toBeLessThan(1.4);

    await shot(page, 'area-open-desktop-en.png');
  });

  test('starts on the right in Arabic', async ({ page }) => {
    await signIn(page, 'ar');

    await page.getByTestId('area-card-IDENTITY').click();
    await expect(page.getByTestId('area-drawer')).toBeVisible();

    // "← All areas" at the inline START, which in RTL is the right.
    const back = (await page.getByTestId('drawer-close').boundingBox())!;
    const area = (await page.getByTestId('area-drawer').boundingBox())!;
    expect(back.x + back.width / 2).toBeGreaterThan(area.x + area.width / 2);

    await shot(page, 'area-open-desktop-ar.png');
  });
});

/* --- the fixture itself --------------------------------------------------- */

test.describe('the fixture is what the baseline was taken against', () => {
  test('the page shows the numbers the seed produced', async ({ page }) => {
    await signIn(page, 'en');
    const expected = fixture();

    /*
     * THE GUARD ON EVERY SCREENSHOT ABOVE. If the fixture drifts — an extra
     * knowledge item, a different completion rule — the pixel comparison would
     * fail and the tempting fix would be to re-approve the baseline. This makes
     * the drift itself the failure, and names it.
     */
    await expect(page.getByTestId('metric-items')).toHaveText(String(expected.knowledgeItems));
    await expect(page.getByTestId('metric-sources')).toHaveText(String(expected.sourceDocuments));
    // Q19 (D-357): "answered n of m", never a percentage.
    await expect(page.getByTestId('completion-answered')).toHaveText(/^answered \d+ of \d+$/);
  });
});
