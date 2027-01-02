import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { useBrand } from './brand';
import { E2E_CREDENTIALS_FILE, type E2eAdminCredentials } from './env';
import { withPlatformPrisma } from './platform-prisma';

/**
 * PR 4 (D-635) — GENERATE AND THE BRAND KIT, IN A REAL BROWSER, on the desktop
 * and on the phone, in both languages. The provider is the deterministic
 * development double. Every test has a brand of its own.
 */

test.describe.configure({ timeout: 180_000 });

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(
  page: Page,
  data: { imageRules?: string[]; photoStylesOff?: string[] } = {},
): Promise<string> {
  const { customer } = JSON.parse(
    readFileSync(E2E_CREDENTIALS_FILE, 'utf8'),
  ) as E2eAdminCredentials;
  // axe reads the page at rest, not half-way through an entrance.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const suffix = randomUUID().slice(0, 8);
  const brand = await withPlatformPrisma((prisma) =>
    prisma.brand.create({
      data: {
        workspaceId: customer.workspaceId,
        name: `Kit ${suffix}`,
        slug: `kit-${suffix}`,
        status: 'ACTIVE',
        defaultLocale: 'EN',
        supportedLocales: ['EN', 'AR'],
        colorPalette: ['#7935FE', '#FFDD15', '#111114'],
        ...data,
      },
      select: { id: true },
    }),
  );
  await page.goto(`${DASHBOARD_BASE_URL}/en/sign-in`);
  await page.fill('#email', customer.email);
  await page.fill('#password', customer.password);
  await page.click('[data-testid="signin-submit"]');
  await page.waitForURL(
    (url) => !url.pathname.endsWith('/sign-in') || url.searchParams.has('error'),
  );
  await page.click(`[data-testid="choose-workspace-${customer.workspaceSlug}"]`);
  await page.waitForURL(/\/en\/overview$/);
  await useBrand(page, customer.workspaceId, brand.id);
  return brand.id;
}

const studio = (locale: string, query = '') => `${DASHBOARD_BASE_URL}/${locale}/creative${query}`;
const kit = (locale: string, brandId: string) =>
  `${DASHBOARD_BASE_URL}/${locale}/brand-brain?brand=${brandId}&tab=look`;

async function fits(page: Page): Promise<void> {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

for (const locale of ['en', 'ar'] as const) {
  test(`Generate: the three ways, what each needs, and the colour balance (${locale})`, async ({
    page,
  }) => {
    await open(page);
    await page.goto(studio(locale));
    const go = page.getByTestId('creative-generate');
    await expect(page.getByTestId('creative-estimate')).toBeVisible();

    // A product photo: the product is asked for; the balance says why it is not here.
    await expect(page.getByTestId('creative-mode')).toHaveAttribute('data-value', 'product');
    await expect(go).toBeDisabled();
    await page
      .getByTestId('creative-product')
      .fill(locale === 'ar' ? 'قهوة سعودية' : 'Saudi coffee');
    await expect(go).toBeEnabled();
    await expect(page.getByTestId('creative-colour-balance')).toHaveCount(0);
    await expect(page.getByTestId('creative-balance-hidden')).toBeVisible();

    // With "Brand colour" the option is there; a choice survives a look at another style.
    await page.getByTestId('creative-style-brand-colour').click();
    const balance = page.getByTestId('creative-colour-balance');
    await expect(balance).toBeVisible();
    await balance.getByTestId('creative-colour-balance-preset-50-30-20').click();
    await page.getByTestId('creative-style-white-studio').click();
    await expect(balance).toHaveCount(0);
    await expect(page.getByTestId('creative-balance-hidden')).toBeVisible();
    await page.getByTestId('creative-mode-words').click();
    await expect(balance.getByTestId('creative-colour-balance-preset-50-30-20')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // An offer needs its headline; the price-first layout needs the price too.
    await page.getByTestId('creative-mode-offer').click();
    await expect(go).toBeDisabled();
    await page
      .getByTestId('creative-offer-headline')
      .fill(locale === 'ar' ? 'خصم نهاية الأسبوع' : 'Weekend offer');
    await expect(go).toBeEnabled();
    await page.getByTestId('creative-layout-price-first').click();
    await expect(go).toBeDisabled();
    await page.getByTestId('creative-badge').fill('15 SAR');
    await expect(go).toBeEnabled();

    await fits(page);
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="creative-studio"]')
      .withTags(AXE_TAGS)
      .analyze();
    expect(axe.violations, JSON.stringify(axe.violations)).toEqual([]);
  });
}

test('the price is asked for once, then again only when something changes', async ({ page }) => {
  await open(page);
  let asked = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/api/creative/quote')) asked += 1;
  });
  await page.goto(studio('en'));
  await expect(page.getByTestId('creative-estimate')).toBeVisible();
  // The network goes quiet: a price asked for at every render never lets it.
  await page.waitForLoadState('networkidle', { timeout: 15_000 });
  const opened = asked;
  // One question; a window that takes the focus meanwhile may ask once more.
  expect(opened).toBeGreaterThan(0);
  expect(opened).toBeLessThanOrEqual(2);
  await page.getByTestId('creative-count').getByRole('button').nth(1).click();
  await expect.poll(() => asked).toBeGreaterThan(opened);
  await page.waitForLoadState('networkidle', { timeout: 15_000 });
  expect(asked).toBeLessThanOrEqual(opened + 2);
});

test('two images: made, shown in a grid, opened, checked and saved in Media', async ({ page }) => {
  const brandId = await open(page);
  await page.goto(studio('en'));
  await page.getByTestId('creative-product').fill(`Iced latte ${randomUUID().slice(0, 6)}`);
  // The button shows the number of images times the live price of one, in whole credits.
  const quoted = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/creative/quote') &&
      (response.request().postDataJSON() as { count?: number }).count === 2,
  );
  await page.getByTestId('creative-count').locator('[data-value="2"]').click();
  const each = Number(((await (await quoted).json()) as { estimateMilli: string }).estimateMilli);
  await expect(page.getByTestId('creative-estimate').locator('bdi')).toHaveText(
    String(Math.ceil((each * 2) / 1000)),
  );
  await page.getByTestId('creative-generate').click();
  for (const option of [1, 2]) {
    await expect(page.getByTestId(`creative-option-${option}-open`)).toBeVisible({
      timeout: 120_000,
    });
  }
  const jobs = await withPlatformPrisma((prisma) =>
    prisma.creativeGenerationJob.findMany({ where: { brandId } }),
  );
  expect(jobs.map((job) => job.status)).toEqual(['SUCCEEDED', 'SUCCEEDED']);
  expect(new Set(jobs.map((job) => job.batchId)).size).toBe(1);
  expect(new Set(jobs.map((job) => job.assetId)).size).toBe(2);
  for (const job of jobs) expect(Number(job.creditsChargedMilli)).toBe(each);

  await page.getByTestId('creative-option-2-open').click();
  await expect(page.getByTestId('creative-check-size')).toBeVisible();
  // No colour balance was asked for with this style, so none is checked.
  await expect(page.getByTestId('creative-check-colours')).toHaveCount(0);
  await expect(page.getByTestId('creative-open-library')).toHaveAttribute('href', /asset=/);
  await expect(page.getByTestId('creative-use-in-content')).toHaveAttribute('href', /compose/);
  await page.getByTestId('creative-back').click();
  await expect(page.getByTestId('creative-options')).toBeVisible();
});

test('a price that changed after the page opened is shown, and nothing starts', async ({
  page,
}) => {
  const brandId = await open(page);
  let price = '6000';
  const sent: unknown[] = [];
  await page.route('**/api/creative/quote', (route) =>
    route.fulfill({ json: { estimateMilli: price, covered: 4, offer: null } }),
  );
  await page.route('**/api/creative/generate', async (route) => {
    const body = route.request().postDataJSON() as { expectedPriceMilli: string };
    sent.push(body.expectedPriceMilli);
    // The operator changes the price between the page's reading and the press.
    if (sent.length === 1) price = '9000';
    // The server's own answer (proved against the live settings in the isolation suite).
    await route.fulfill({
      status: 409,
      json: {
        error: { code: 'CONFLICT', details: { reason: 'PRICE_CHANGED', priceMilli: price } },
      },
    });
  });
  await page.goto(studio('en'));
  await page.getByTestId('creative-product').fill('Iced latte');
  await expect(page.getByTestId('creative-estimate')).toContainText('6');
  await page.getByTestId('creative-generate').click();
  await expect(page.getByTestId('creative-price-changed')).toContainText('9');
  await expect(page.getByTestId('creative-estimate')).toContainText('9');
  expect(sent).toEqual(['6000']);
  // The next press agrees to the new price, the one on the screen.
  await page.getByTestId('creative-generate').click();
  await expect.poll(() => sent).toEqual(['6000', '9000']);

  // Changed while the page was out of sight: shown on return, before any press.
  price = '12000';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByTestId('creative-price-changed')).toContainText('12');
  await expect(page.getByTestId('creative-estimate')).toContainText('12');
  expect(sent).toHaveLength(2);
  expect(
    await withPlatformPrisma((prisma) =>
      prisma.creativeGenerationJob.count({ where: { brandId } }),
    ),
  ).toBe(0);
});

test('credits that cover only some of the images are said before starting', async ({ page }) => {
  await open(page);
  let started = false;
  await page.route('**/api/creative/quote', (route) => {
    const { count } = route.request().postDataJSON() as { count: number };
    return route.fulfill({
      json: { estimateMilli: '6000', covered: Math.min(count, 2), offer: count > 2 ? 2 : null },
    });
  });
  await page.route('**/api/creative/generate', (route) => {
    started = true;
    return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED' } } });
  });
  await page.goto(studio('en'));
  await page.getByTestId('creative-product').fill('Iced latte');
  await page.getByTestId('creative-count').locator('[data-value="4"]').click();
  await expect(page.getByTestId('creative-credits-short')).toBeVisible();
  await expect(page.getByTestId('creative-generate')).toBeDisabled();
  expect(started).toBe(false);
  await page.getByTestId('creative-credits-offer').click();
  await expect(page.getByTestId('creative-count')).toHaveAttribute('data-value', '2');
  await expect(page.getByTestId('creative-credits-short')).toHaveCount(0);
  await expect(page.getByTestId('creative-generate')).toBeEnabled();
});

for (const locale of ['en', 'ar'] as const) {
  test(`the Brand kit: styles, rules, readability and templates (${locale})`, async ({ page }) => {
    const brandId = await open(page, {
      photoStylesOff: ['morning-light', 'warm-evening', 'saudi-heritage'],
    });
    await page.goto(kit(locale, brandId));
    await expect(page.getByTestId('look-card')).toBeVisible();

    // What is missing is named, never a percentage.
    await expect(page.getByTestId('kit-missing')).toBeVisible();
    await expect(page.getByTestId('kit-top')).not.toContainText('%');

    // White on the yellow is weak; black on it is readable. Measured.
    const pair = (key: string) => page.getByTestId(`look-colour-pair-${key}`);
    await expect(pair('0-white')).toHaveAttribute('data-ok', 'true');
    await expect(pair('1-white')).toHaveAttribute('data-ok', 'false');
    await expect(pair('1-black')).toHaveAttribute('data-ok', 'true');
    await expect(pair('2-black')).toHaveAttribute('data-ok', 'false');

    // A style off: gone from Generate. The last one on cannot be turned off.
    await page.getByTestId('kit-style-switch-white-studio').click();
    await page.waitForURL(/ok=BRAND_STYLES_SAVED/);
    await expect(page.getByTestId('kit-style-switch-white-studio')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(page.getByTestId('kit-style-switch-brand-colour')).toBeDisabled();

    // A rule added, then removed.
    const rule = locale === 'ar' ? 'لا نستخدم أكوابًا بلاستيكية' : 'No plastic cups';
    await page.getByTestId('kit-rule-input').fill(rule);
    await page.getByTestId('kit-rule-add').click();
    await page.waitForURL(/ok=BRAND_RULES_SAVED/);
    await expect(page.getByTestId('kit-rule')).toHaveText([new RegExp(rule)]);
    expect(
      await withPlatformPrisma((prisma) =>
        prisma.brand.findUniqueOrThrow({
          where: { id: brandId },
          select: { imageRules: true, photoStylesOff: true },
        }),
      ),
    ).toEqual({
      imageRules: [rule],
      photoStylesOff: ['morning-light', 'warm-evening', 'saudi-heritage', 'white-studio'],
    });

    await fits(page);
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="look-card"]')
      .withTags(AXE_TAGS)
      .analyze();
    expect(axe.violations, JSON.stringify(axe.violations)).toEqual([]);

    // A template opens Generate on it, with only the styles that are on.
    await page.getByTestId('kit-layout-corner-badge').click();
    await page.waitForURL(/\/creative\?/);
    await expect(page.getByTestId('creative-mode')).toHaveAttribute('data-value', 'offer');
    await expect(page.getByTestId('creative-layout')).toHaveAttribute('data-value', 'corner-badge');
    await expect(page.getByTestId('creative-style').getByRole('button')).toHaveCount(1);
    await expect(page.getByTestId('creative-kit-rules')).toContainText('1');

    await page.goto(kit(locale, brandId));
    await page.getByTestId('kit-rule-remove').click();
    await expect(page.getByTestId('kit-rule')).toHaveCount(0);
  });
}
