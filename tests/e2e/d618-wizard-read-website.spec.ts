import { expect, test, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { enter, ownWorkspace } from './own-workspace';
import { withPlatformPrisma } from './platform-prisma';

/**
 * THE SETUP WIZARD READS THE WEBSITE (owner, 2026-12-02, D-618).
 *
 * "Read my website" stands beside "Upload files" in the wizard's teach step
 * (the prototype's two sources). It is the Brand Brain's own website read,
 * through the same safe reader, against the stand-in site (`fake-web.ts`):
 *
 *   - the tile names the site; pressing it reads the site into ONE source,
 *     back on the same step, where the source is listed;
 *   - nothing becomes brand knowledge without review: whatever the site
 *     proposes waits as a pending fact, and no knowledge item exists;
 *   - a brand with no website gets the tile's way to the Brand step;
 *   - an address the reader refuses says why, on the step.
 *
 * English and Arabic.
 */

/** The dictionary's own words for an address the reader refuses. */
const UNSAFE_AR = 'تعذّرت قراءة عنوان الموقع: يجب أن يكون عنوانًا عامًا يبدأ بـ https://.';

async function wizard(
  page: Page,
  label: string,
  locale: 'en' | 'ar',
  websiteUrl: string | null,
): Promise<{ workspaceId: string; brandId: string }> {
  const world = await ownWorkspace(`d618-${label}-${locale}`);
  await withPlatformPrisma((prisma) =>
    prisma.brand.update({ where: { id: world.brandId }, data: { websiteUrl } }),
  );
  await enter(page, world.slug, locale);
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/onboarding?step=learn`);
  await expect(page.getByTestId('setup-learn')).toBeVisible();
  return world;
}

for (const locale of ['en', 'ar'] as const) {
  test(`"Read my website" reads the site into one source; every fact waits for review (${locale})`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const world = await wizard(page, 'read', locale, 'https://bayt-coffee.example.com');

    const tile = page.getByTestId('setup-read-website');
    await expect(tile).toContainText(locale === 'ar' ? 'اقرأ موقعي' : 'Read my website');
    await expect(page.getByTestId('setup-website-host')).toHaveText('bayt-coffee.example.com');
    // Beside "Upload files", as in the prototype.
    await expect(page.getByTestId('setup-upload-tile')).toBeVisible();

    await tile.click();
    // The read finishes on the server, then the step comes back with the source.
    const findSource = () =>
      withPlatformPrisma((prisma) =>
        prisma.brandSourceDocument.findFirst({
          where: { workspaceId: world.workspaceId, brandId: world.brandId },
          select: { id: true, fileName: true },
        }),
      );
    await expect.poll(findSource, { timeout: 60_000 }).not.toBeNull();
    const source = (await findSource())!;
    await expect(page).toHaveURL(new RegExp(`/${locale}/onboarding\\?.*step=learn`));
    expect(source.fileName).toBe('bayt-coffee.example.com — website (3 pages).txt');
    await expect(page.getByTestId(`setup-source-${source.id}`)).toBeVisible();

    // Read and processed by the worker, then: proposals only, never knowledge.
    await expect
      .poll(
        () =>
          withPlatformPrisma((prisma) =>
            prisma.brandSourceDocument
              .findUniqueOrThrow({ where: { id: source.id }, select: { status: true } })
              .then((row) => row.status),
          ),
        { timeout: 120_000 },
      )
      .toMatch(/READY|FAILED/);
    const [candidates, knowledge] = await withPlatformPrisma((prisma) =>
      Promise.all([
        prisma.brandKnowledgeCandidate.findMany({
          where: { workspaceId: world.workspaceId, brandId: world.brandId },
          select: { status: true },
        }),
        prisma.brandKnowledgeItem.count({
          where: { workspaceId: world.workspaceId, brandId: world.brandId },
        }),
      ]),
    );
    expect(candidates.every((candidate) => candidate.status === 'PENDING')).toBe(true);
    expect(knowledge).toBe(0);
  });

  test(`no website yet: the tile leads to the Brand step (${locale})`, async ({ page }) => {
    test.setTimeout(90_000);
    await wizard(page, 'none', locale, null);
    await expect(page.getByTestId('setup-read-website')).toHaveCount(0);
    const missing = page.getByTestId('setup-website-missing');
    await expect(missing).toContainText(
      locale === 'ar'
        ? 'أضف عنوان موقعك في خطوة العلامة لقراءته.'
        : 'Add your website on the Brand step to read it.',
    );
    await missing.getByRole('link').click();
    await page.waitForURL(new RegExp(`/${locale}/onboarding\\?step=brand`));
  });

  test(`an address the reader refuses says why, on the step (${locale})`, async ({ page }) => {
    test.setTimeout(90_000);
    const world = await wizard(page, 'refused', locale, 'https://127.0.0.1');
    await page.getByTestId('setup-read-website').click();
    await page.waitForURL(/error=WEBSITE_NOT_READ_unsafe_address/);
    await expect(page).toHaveURL(new RegExp(`/${locale}/onboarding\\?`));
    await expect(
      page.getByText(
        locale === 'ar'
          ? UNSAFE_AR
          : "The website address can't be read: it must be a public https:// address.",
      ),
    ).toBeVisible();
    expect(
      await withPlatformPrisma((prisma) =>
        prisma.brandSourceDocument.count({ where: { workspaceId: world.workspaceId } }),
      ),
    ).toBe(0);
  });
}
