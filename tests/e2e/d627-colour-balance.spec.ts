import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { useBrand } from './brand';
import { E2E_CREDENTIALS_FILE, type E2eAdminCredentials } from './env';
import { withPlatformPrisma } from './platform-prisma';

/**
 * 4b (D-627) — THE IMAGE STUDIO'S COLOUR BALANCE, IN A REAL BROWSER.
 *
 *   - the row sits under the purple "Uses … from Brand Brain" line, with the
 *     brand's first three colours, the presets (60 / 30 / 10 recommended and
 *     chosen by default) and Custom;
 *   - the bar is split in proportion, in the brand's own colours, main at the
 *     start side (the right in Arabic);
 *   - Custom's sliders always add up to 100, by mouse and by keyboard;
 *   - the balance shown is the one posted with the image;
 *   - "Save as the brand's default" saves it, and the Studio opens on it;
 *   - a brand with fewer than three colours shows no row and sends nothing;
 *   - the row is clean under axe in both directions;
 *   - a generated image shows "Target … · Measured …".
 *
 * Every test runs on a brand of its own, created here, so nothing another
 * suite does to the shared brand's palette can move these numbers. The
 * provider is the deterministic development double (`seed-ai.ts`).
 */

test.describe.configure({ timeout: 180_000 });

const PALETTE = ['#7935FE', '#FFDD15', '#111114'];

function credentials(): E2eAdminCredentials {
  try {
    return JSON.parse(readFileSync(E2E_CREDENTIALS_FILE, 'utf8')) as E2eAdminCredentials;
  } catch {
    throw new Error('The end-to-end credentials file is missing. Run `pnpm e2e:seed` first.');
  }
}

/** A brand of its own in the e2e customer's workspace. */
async function ownBrand(palette: readonly string[]): Promise<{ id: string; name: string }> {
  const { customer } = credentials();
  const suffix = randomUUID().slice(0, 8);
  return withPlatformPrisma((prisma) =>
    prisma.brand.create({
      data: {
        workspaceId: customer.workspaceId,
        name: `Balance ${suffix}`,
        slug: `balance-${suffix}`,
        status: 'ACTIVE',
        defaultLocale: 'EN',
        supportedLocales: ['EN', 'AR'],
        colorPalette: [...palette],
      },
      select: { id: true, name: true },
    }),
  );
}

async function openStudio(page: Page, brandId: string, locale: 'en' | 'ar'): Promise<void> {
  const { customer } = credentials();
  await page.goto(`${DASHBOARD_BASE_URL}/en/sign-in`);
  await page.fill('#email', customer.email);
  await page.fill('#password', customer.password);
  await page.click('[data-testid="signin-submit"]');
  await page.waitForURL(
    (url) => !url.pathname.endsWith('/sign-in') || url.searchParams.has('error'),
  );
  await page.click(`[data-testid="choose-workspace-${customer.workspaceSlug}"]`);
  await page.waitForURL(/\/en\/overview$/);
  await useBrand(page, customer.workspaceId, brandId);
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/creative`);
  await expect(page.getByTestId('creative-studio')).toBeVisible();
  // PR 4 (D-635): the Studio opens on a product photo; the balance belongs to
  // "Brand colour" and to "Your words", the free description these tests use.
  await page.getByTestId('creative-mode-words').click();
}

/** The three slider values as shown, in role order. */
async function shownValues(row: Locator): Promise<number[]> {
  return Promise.all(
    ['main', 'second', 'accent'].map(async (role) =>
      Number(
        (await row.getByTestId(`creative-colour-balance-value-${role}`).innerText()).replace(
          '%',
          '',
        ),
      ),
    ),
  );
}

/** Each bar segment's share of the bar's inner width, in role order. */
async function barShares(row: Locator): Promise<number[]> {
  const bar = row.getByTestId('creative-colour-balance-bar');
  return bar.evaluate((element) => {
    const inner = element.clientWidth;
    return Array.from(element.children).map((child) =>
      Math.round((child.getBoundingClientRect().width / inner) * 100),
    );
  });
}

for (const locale of ['en', 'ar'] as const) {
  test(`the colour balance row: presets, Custom adding up to 100, the bar and saving (${locale})`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'the phone layout is post-launch (D-468 (b))');
    const brand = await ownBrand(PALETTE);
    await openStudio(page, brand.id, locale);

    const row = page.getByTestId('creative-colour-balance');
    await expect(row).toBeVisible();
    expect(await page.locator('html').getAttribute('dir')).toBe(locale === 'ar' ? 'rtl' : 'ltr');

    // Under the purple line, inside the brief card, before Generate.
    const uses = (await page.getByTestId('creative-uses').boundingBox())!;
    const rowBox = (await row.boundingBox())!;
    const go = (await page.getByTestId('creative-generate').boundingBox())!;
    const form = (await page.getByTestId('creative-form').boundingBox())!;
    expect(rowBox.y).toBeGreaterThanOrEqual(uses.y + uses.height - 1);
    expect(go.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height - 1);
    expect(rowBox.x).toBeGreaterThanOrEqual(form.x - 1);
    expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(form.x + form.width + 1);

    // The brand's three colours, in palette order.
    const swatches = row.getByTestId('creative-colour-balance-swatches');
    for (const colour of PALETTE) await expect(swatches).toContainText(colour);
    const dots = await row
      .locator('.bsp-cb-swatch .bsp-cb-dot')
      .evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).backgroundColor),
      );
    expect(dots).toEqual(['rgb(121, 53, 254)', 'rgb(255, 221, 21)', 'rgb(17, 17, 20)']);

    // 60 / 30 / 10 is recommended and chosen by default.
    const presets = row.getByTestId('creative-colour-balance-presets');
    await expect(presets).toHaveAttribute('data-value', '60-30-10');
    await expect(row.getByTestId('creative-colour-balance-preset-60-30-10')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(row.getByTestId('creative-colour-balance-preset-60-30-10')).toContainText(
      locale === 'ar' ? 'موصى به' : 'Recommended',
    );
    await expect(row.getByTestId('creative-colour-balance-preset-70-20-10')).toBeVisible();
    await expect(row.getByTestId('creative-colour-balance-preset-50-30-20')).toBeVisible();
    await expect(row.getByTestId('creative-colour-balance-sliders')).toHaveCount(0);

    // The bar: in proportion, in the brand's colours, main at the start side.
    await expect.poll(() => barShares(row)).toEqual([60, 30, 10]);
    const bar = row.getByTestId('creative-colour-balance-bar');
    const barBox = (await bar.boundingBox())!;
    const mainBox = (await row.getByTestId('creative-colour-balance-bar-main').boundingBox())!;
    if (locale === 'ar') {
      expect(Math.abs(mainBox.x + mainBox.width - (barBox.x + barBox.width))).toBeLessThanOrEqual(
        2,
      );
    } else {
      expect(Math.abs(mainBox.x - barBox.x)).toBeLessThanOrEqual(2);
    }
    expect(
      await row
        .getByTestId('creative-colour-balance-bar-second')
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    ).toBe('rgb(255, 221, 21)');

    // Another preset moves the bar.
    await row.getByTestId('creative-colour-balance-preset-70-20-10').click();
    await expect(presets).toHaveAttribute('data-value', '70-20-10');
    await expect.poll(() => barShares(row)).toEqual([70, 20, 10]);

    // Custom: three labelled sliders, always adding up to 100.
    await row.getByTestId('creative-colour-balance-custom').click();
    await expect(presets).toHaveAttribute('data-value', 'custom');
    const sliders = row.getByTestId('creative-colour-balance-sliders');
    await expect(sliders).toBeVisible();
    expect(await shownValues(row)).toEqual([70, 20, 10]);
    const main = row.getByTestId('creative-colour-balance-slider-main');
    await expect(main).toHaveAttribute('step', '5');
    await expect(main).toHaveAccessibleName(new RegExp(PALETTE[0]!));
    expect(await main.evaluate((element) => getComputedStyle(element).direction)).toBe(
      locale === 'ar' ? 'rtl' : 'ltr',
    );

    // The keyboard: one step up on the main colour; the other two make room.
    await main.focus();
    await page.keyboard.press('ArrowRight');
    const keyed = await shownValues(row);
    expect(keyed.reduce((sum, value) => sum + value, 0)).toBe(100);
    for (const value of keyed) expect(value % 5).toBe(0);
    expect(keyed[0]).not.toBe(70);

    // A set value on the accent; still 100, the accent exactly as set.
    await row.getByTestId('creative-colour-balance-slider-accent').fill('30');
    const filled = await shownValues(row);
    expect(filled[2]).toBe(30);
    expect(filled.reduce((sum, value) => sum + value, 0)).toBe(100);
    await expect.poll(() => barShares(row)).toEqual(filled);
    await expect(row.getByTestId('creative-colour-balance-slider-accent')).toHaveAttribute(
      'aria-valuetext',
      '30%',
    );

    // Accessible in this direction.
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="creative-colour-balance"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations, JSON.stringify(axe.violations)).toEqual([]);

    // The balance shown is the balance posted with the image.
    let posted: unknown = null;
    await page.route('**/api/creative/generate', async (route) => {
      posted = (JSON.parse(route.request().postData() ?? '{}') as { colourBalance?: unknown })
        .colourBalance;
      // Nothing is made or charged here: the answer is a refusal.
      await route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'VALIDATION_FAILED' } }),
      });
    });
    await page.getByTestId('creative-brief').fill('A cup on a table');
    await page.getByTestId('creative-generate').click();
    await expect
      .poll(() => posted)
      .toEqual({ main: filled[0], second: filled[1], accent: filled[2] });
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // Save as the brand's default: stored, said, and the Studio opens on it.
    const save = row.getByTestId('creative-colour-balance-save');
    await expect(save).toBeEnabled();
    await save.click();
    await expect(row.getByTestId('creative-colour-balance-status')).toContainText(brand.name);
    await expect
      .poll(() =>
        withPlatformPrisma(
          async (prisma) =>
            (
              await prisma.brand.findUniqueOrThrow({
                where: { id: brand.id },
                select: { colourBalance: true },
              })
            ).colourBalance,
        ),
      )
      .toEqual({ main: filled[0], second: filled[1], accent: filled[2] });
    expect(
      await withPlatformPrisma((prisma) =>
        prisma.auditEvent.count({
          where: { action: 'brand.colour_balance_updated', resourceId: brand.id },
        }),
      ),
    ).toBe(1);
    await expect(save).toBeDisabled();

    await page.reload();
    await page.getByTestId('creative-mode-words').click();
    const reopened = page.getByTestId('creative-colour-balance');
    await expect(reopened.getByTestId('creative-colour-balance-presets')).toHaveAttribute(
      'data-value',
      'custom',
    );
    expect(await shownValues(reopened)).toEqual(filled);
  });
}

test('a brand with fewer than three colours shows no colour balance row and sends none', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile === true, 'the phone layout is post-launch (D-468 (b))');
  const brand = await ownBrand(PALETTE.slice(0, 2));
  await openStudio(page, brand.id, 'en');
  await expect(page.getByTestId('creative-uses')).toBeVisible();
  await expect(page.getByTestId('creative-colour-balance')).toHaveCount(0);

  let body: Record<string, unknown> | null = null;
  await page.route('**/api/creative/generate', async (route) => {
    body = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>;
    await route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'VALIDATION_FAILED' } }),
    });
  });
  await page.getByTestId('creative-brief').fill('A cup on a table');
  await page.getByTestId('creative-generate').click();
  await expect.poll(() => body).not.toBeNull();
  expect(body).not.toHaveProperty('colourBalance');
});

test('a generated image shows the target beside the measured balance (en)', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile === true, 'the phone layout is post-launch (D-468 (b))');
  /*
   * THE DEVELOPMENT IMAGE DOUBLE draws from a hash of the prompt, and about
   * one drawing in nine is all lavender and ink: every pixel a neutral, so
   * there is honestly nothing to measure and the line correctly stays hidden.
   * The prompt cannot be pinned to a colourful drawing — the library refuses
   * the same bytes twice in a workspace, so a fixed prompt passes once per
   * database — so each attempt asks for a fresh brief. An attempt that draws
   * only neutrals is still checked (measured null, no line) before the next
   * one; five all-neutral drawings in a row is about one run in 59,000.
   */
  const brand = await ownBrand(PALETTE);
  await openStudio(page, brand.id, 'en');
  const line = page.getByTestId('creative-colour-balance-result');
  const latestJob = () =>
    withPlatformPrisma((prisma) =>
      prisma.creativeGenerationJob.findFirst({
        where: { brandId: brand.id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          assetId: true,
          colourBalance: true,
          colourBalanceMeasured: true,
          status: true,
        },
      }),
    );

  let shown = false;
  for (let attempt = 0; attempt < 5 && !shown; attempt += 1) {
    const before = (await latestJob())?.id ?? null;
    await page
      .getByTestId('creative-brief')
      .fill(`A ceramic mug in morning light, ${randomUUID()}`);
    await page.getByTestId('creative-generate').click();
    // This attempt's job, finished.
    await expect
      .poll(
        async () => {
          const job = await latestJob();
          return job && job.id !== before ? job.status : 'waiting';
        },
        { timeout: 150_000, intervals: [2_000] },
      )
      .toBe('SUCCEEDED');
    const job = await latestJob();
    if (!job?.assetId) throw new Error('a succeeded job has an asset');
    expect(job.colourBalance).toEqual({ main: 60, second: 30, accent: 10 });
    // The screen shows THIS result.
    await expect(page.getByTestId('creative-open-library')).toHaveAttribute(
      'href',
      new RegExp(`asset=${job.assetId}$`),
      { timeout: 60_000 },
    );

    if (job.colourBalanceMeasured === null) {
      // Nothing that counts in the drawing: no measurement, and no line.
      await expect(line).toHaveCount(0);
      continue;
    }
    shown = true;
    await expect(line).toHaveText(/^Target 60 \/ 30 \/ 10 · Measured \d+ \/ \d+ \/ \d+$/);
    const measured = ((await line.innerText()).split('Measured ')[1] ?? '')
      .split(' / ')
      .map(Number);
    expect(measured.reduce((sum, value) => sum + value, 0)).toBe(100);
    // The job holds the same measurement the line shows.
    expect(job.colourBalanceMeasured).toEqual({
      main: measured[0],
      second: measured[1],
      accent: measured[2],
    });
  }
  expect(shown).toBe(true);
});
