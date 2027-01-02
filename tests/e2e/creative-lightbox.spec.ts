import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { useBrand } from './brand';
import { withPlatformPrisma } from './platform-prisma';
import { E2E_CREDENTIALS_FILE, brandFixtures, type E2eAdminCredentials } from './env';

/**
 * IMAGE GENERATION, SMALL FIXES (owner, 2026-12-02).
 *
 *   - "You can leave this page; …" stands on its own line BELOW the
 *     "Generating… 0:07" line — in the Image Studio and in a post's media
 *     drawer alike.
 *   - A generated image opens larger on a press (mouse or keyboard) in a
 *     dialog with a Download button; Escape closes it and gives focus back;
 *     focus stays inside while it is open; in Arabic it reads right to left.
 *
 * The provider is the deterministic development double (`seed-ai.ts`).
 */

test.describe.configure({ timeout: 180_000 });

function credentials(): E2eAdminCredentials {
  return JSON.parse(readFileSync(E2E_CREDENTIALS_FILE, 'utf8')) as E2eAdminCredentials;
}

async function signIn(page: Page): Promise<void> {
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
  await useBrand(page, customer.workspaceId, brandFixtures(credentials()).primaryBrandId);
}

/** The job's answers come a little late, so the working state can be read. */
async function slowJobAnswers(page: Page): Promise<void> {
  await page.route('**/api/creative/jobs/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.continue();
  });
}

/** `below` starts on a line under `above`, at the same start edge. */
async function expectOwnLineBelow(above: Locator, below: Locator, locale: 'en' | 'ar') {
  const top = (await above.boundingBox())!;
  const under = (await below.boundingBox())!;
  expect(under.y).toBeGreaterThanOrEqual(top.y + top.height - 1);
  if (locale === 'ar') {
    expect(Math.abs(under.x + under.width - (top.x + top.width))).toBeLessThanOrEqual(2);
  } else {
    expect(Math.abs(under.x - top.x)).toBeLessThanOrEqual(2);
  }
}

for (const locale of ['en', 'ar'] as const) {
  test(`the Image Studio: the leave line sits under the progress; the result opens larger with Download (${locale})`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'the phone layout is post-launch (D-468 (b))');
    await signIn(page);
    await page.goto(`${DASHBOARD_BASE_URL}/${locale}/creative`);
    await expect(page.getByTestId('creative-studio')).toBeVisible();
    await slowJobAnswers(page);

    // PR 4 (D-635): the Studio opens on a product photo; a free description is "Your words".
    await page.getByTestId('creative-mode-words').click();
    await page
      .getByTestId('creative-brief')
      .fill(`A ceramic mug in morning light, ${randomUUID()}`);
    await page.getByTestId('creative-generate').click();

    // "Generating… 0:07", then the leave line on a line of its own, under it.
    const status = page.getByTestId('creative-job-status');
    const leave = page.getByTestId('creative-job-leave');
    await expect(status).toBeVisible({ timeout: 30_000 });
    await expect(leave).toBeVisible();
    await expectOwnLineBelow(status, leave, locale);

    // The result, with its picture (a fresh image may still be scanning: come back).
    await expect
      .poll(
        async () => {
          if ((await page.getByTestId('creative-image-open').count()) > 0) return true;
          if ((await page.getByTestId('creative-scanning').count()) > 0) await page.reload();
          return false;
        },
        { timeout: 150_000, intervals: [2_000] },
      )
      .toBe(true);
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    const open = page.getByTestId('creative-image-open');
    const thumb = (await open.boundingBox())!;

    // A press opens it larger.
    await open.click();
    const dialog = page.getByTestId('creative-lightbox');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    const large = dialog.getByTestId('creative-lightbox-image');
    await expect(large).toBeVisible();
    await expect
      .poll(() => large.evaluate((image) => (image as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    expect((await large.boundingBox())!.width).toBeGreaterThan(thumb.width);

    // Right to left in Arabic: the close button stands at the start's opposite edge.
    const close = dialog.getByTestId('dialog-close');
    const title = dialog.locator('.bs-dialog-title');
    const closeBox = (await close.boundingBox())!;
    const titleBox = (await title.boundingBox())!;
    if (locale === 'ar') expect(closeBox.x).toBeLessThan(titleBox.x);
    else expect(closeBox.x).toBeGreaterThan(titleBox.x);

    // Download: the file itself.
    const button = dialog.getByTestId('creative-download');
    await expect(button).toHaveText(locale === 'ar' ? 'تنزيل' : 'Download');
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    expect(download.suggestedFilename()).not.toBe('');

    // Focus stays inside while it is open.
    for (let step = 0; step < 4; step += 1) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(
        true,
      );
    }

    // Escape closes it and gives focus back to the picture.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();

    // The keyboard opens it too.
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await close.click();
    await expect(dialog).toHaveCount(0);
  });
}

test('a post’s media drawer: the leave line sits under the progress (en)', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile === true, 'the phone layout is post-launch (D-468 (b))');
  const loaded = credentials();
  const brandId = brandFixtures(loaded).primaryBrandId;
  const itemId = await withPlatformPrisma(async (prisma) => {
    const item = await prisma.contentItem.create({
      data: {
        workspaceId: loaded.customer.workspaceId,
        brandId,
        title: `Lightbox ${randomUUID().slice(0, 6)}`,
        status: 'DRAFT',
        contentType: 'POST',
        primaryLocale: 'EN',
      },
      select: { id: true },
    });
    await prisma.contentVariant.create({
      data: {
        workspaceId: loaded.customer.workspaceId,
        brandId,
        contentItemId: item.id,
        platformKey: 'instagram',
        locale: 'EN',
        body: 'A post that wants a picture.',
        assetIds: [],
      },
    });
    return item.id;
  });
  await signIn(page);
  await page.goto(`${DASHBOARD_BASE_URL}/en/content/compose?item=${itemId}`);
  await slowJobAnswers(page);
  await page.getByTestId('studio-tab-visual').click();
  await page.getByTestId('content-media-instagram-add').click();
  await page.getByTestId('media-tab-generate').click();
  await page.getByTestId('media-generate-prompt').fill(`A calm spring window, ${randomUUID()}`);
  await page.getByTestId('media-generate-submit').click();

  const status = page.getByTestId('media-generating');
  const leave = page.getByTestId('media-generating-leave');
  await expect(status).toBeVisible({ timeout: 30_000 });
  await expect(leave).toBeVisible();
  await expectOwnLineBelow(status, leave, 'en');
});
