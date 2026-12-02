import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { DASHBOARD_BASE_URL } from './apps';
import { E2E_CREDENTIALS_FILE, type E2eAdminCredentials } from './env';

/**
 * THUMBNAILS FOR UPLOADS (owner, 2026-12-02, D-617), end to end: a real photo
 * goes from the picker through the queue and the worker's virus scan, the
 * worker makes its thumbnail, and the Media tile shows the THUMBNAIL — a
 * small WebP — not the original. A photo too large to send to a grid as it is
 * (over 2 MB), which used to show a placeholder, now shows its thumbnail.
 * English and Arabic.
 */

function credentials(): E2eAdminCredentials {
  return JSON.parse(readFileSync(E2E_CREDENTIALS_FILE, 'utf8')) as E2eAdminCredentials;
}

async function openLibrary(page: Page, locale: 'en' | 'ar'): Promise<void> {
  const { customer } = credentials();
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/sign-in`);
  await page.fill('#email', customer.email);
  await page.fill('#password', customer.password);
  await page.click('[data-testid="signin-submit"]');
  await page.click(`[data-testid="choose-workspace-${customer.workspaceSlug}"]`);
  await page.waitForURL(new RegExp(`/${locale}/overview$`));
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/assets`);
}

/** A noisy 1600×1200 PNG: well over 2 MB, so it was never sent to a grid before. */
async function largePhoto(): Promise<Buffer> {
  return sharp({
    create: {
      width: 1_600,
      height: 1_200,
      channels: 3,
      background: { r: Math.floor(Math.random() * 256), g: 53, b: 254 },
      noise: { type: 'gaussian', mean: 128, sigma: 60 },
    },
  })
    .png({ compressionLevel: 0 })
    .toBuffer();
}

for (const locale of ['en', 'ar'] as const) {
  test(`a large photo's Media tile is its thumbnail, made by the worker (${locale})`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'the same tile on a phone; the phone layout is post-launch');
    test.setTimeout(120_000);
    const bytes = await largePhoto();
    expect(bytes.byteLength).toBeGreaterThan(2 * 1024 * 1024);

    await openLibrary(page, locale);
    const name = `d617-${locale}-${Date.now()}.png`;
    await page.getByTestId('assets-upload-open').click();
    await page
      .getByTestId('assets-file-input')
      .setInputFiles({ name, mimeType: 'image/png', buffer: bytes });
    await page.getByTestId('assets-upload-submit').click();
    await page.waitForURL(new RegExp(`/${locale}/assets`));

    // Through the queue, the scan and the worker: the tile settles with a picture.
    const tile = page.locator('[data-testid^="asset-tile-"]', { hasText: name });
    await expect(async () => {
      await page.reload();
      await expect(tile.locator('img')).toHaveCount(1);
    }).toPass({ timeout: 60_000 });

    const picture = tile.locator('img');
    await expect
      .poll(() => picture.evaluate((image) => (image as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    // What the tile was served, read the way the tile read it (the page's own session).
    const served = await picture.evaluate(async (image) => {
      const response = await fetch((image as HTMLImageElement).src);
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      return {
        status: response.status,
        type: response.headers.get('content-type'),
        size: blob.size,
        width: bitmap.width,
        height: bitmap.height,
      };
    });
    expect(served.status).toBe(200);
    // The thumbnail, not the original: a small WebP inside 320 px.
    expect(served.type).toBe('image/webp');
    expect(served.size).toBeLessThan(bytes.byteLength / 10);
    expect(Math.max(served.width, served.height)).toBeLessThanOrEqual(320);
  });
}
