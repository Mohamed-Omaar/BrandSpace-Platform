import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { instantForIntent } from '../../packages/shared/src/timezone';
import { DASHBOARD_BASE_URL } from './apps';
import { open } from './my-space-page';
import { inlineEndOverhang } from './overflow';
import { enter, ownWorkspace, type OwnWorkspace } from './own-workspace';
import { withPlatformPrisma } from './platform-prisma';

/** MY SPACE (D-632), in a browser: a project's pictures, and reminders that repeat. */
const ZONE = 'America/New_York';
test.use({ timezoneId: ZONE });

async function start(page: Page, name: string, locale = 'en'): Promise<OwnWorkspace> {
  const own = await ownWorkspace(`${name}-${randomUUID().slice(0, 4)}`, { timezone: ZONE });
  await enter(page, own.slug, locale);
  return own;
}

/** Real pictures, through Media's own upload, scan and thumbnails. */
async function upload(page: Page, locale: string, colours: readonly string[]): Promise<void> {
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/assets`);
  for (const colour of colours) {
    const buffer = await sharp({
      create: { width: 640, height: 480, channels: 3, background: colour },
    })
      .png()
      .toBuffer();
    await page.getByTestId('assets-upload-open').click();
    await page
      .getByTestId('assets-file-input')
      .setInputFiles({ name: `${colour}.png`, mimeType: 'image/png', buffer });
    await page.getByTestId('assets-upload-submit').click();
    const tile = page.locator('[data-testid^="asset-tile-"]', { hasText: `${colour}.png` });
    await expect(async () => {
      await page.goto(`${DASHBOARD_BASE_URL}/${locale}/assets`);
      await expect(tile.locator('img')).toHaveCount(1);
    }).toPass({ timeout: 60_000 });
  }
}

/** Pictures in Media with no file behind them, for counting. */
const seed = (own: OwnWorkspace, count: number) =>
  withPlatformPrisma((prisma) =>
    prisma.asset.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        workspaceId: own.workspaceId,
        brandId: own.brandId,
        name: `seed-${String(i).padStart(2, '0')}.png`,
        kind: 'IMAGE' as const,
        mimeType: 'image/png',
        sizeBytes: 4_096,
        width: 100,
        height: 100,
        storageKey: `e2e/my-space/${randomUUID()}`,
        checksumSha256: randomUUID().replace(/-/g, '').padEnd(64, '0'),
        status: 'READY' as const,
        scanStatus: 'CLEAN' as const,
      })),
    }),
  );

async function addProject(page: Page, name: string): Promise<void> {
  await page.getByTestId('my-space-add-project').click();
  await page.getByTestId('my-space-project-name').fill(name);
  await page.getByTestId('my-space-project-save').click();
  await expect(page.getByTestId('my-space-project-edit')).toBeVisible();
}

const media = (page: Page) => page.getByTestId('my-space-picker-media').getByRole('button');
const pictures = (page: Page) => page.getByTestId('my-space-pictures').locator('img');
const loaded = (images: ReturnType<Page['locator']>) =>
  expect
    .poll(() =>
      images.evaluateAll((all) => all.map((one) => (one as HTMLImageElement).naturalWidth > 0)),
    )
    .not.toContain(false);

const accessible = async (page: Page) => {
  // A dialog still fading in has the contrast of neither its start nor its end.
  await page.waitForFunction(() =>
    document.getAnimations().every((one) => {
      const { iterations } = one.effect?.getComputedTiming() ?? {};
      return one.playState !== 'running' || iterations === Infinity;
    }),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
  const overhang = await inlineEndOverhang(page);
  expect(overhang.px, overhang.offender).toBeLessThanOrEqual(1);
};

for (const locale of ['en', 'ar'] as const) {
  test(`${locale}: pictures from Media, the first three on the folder`, async ({ page }) => {
    test.setTimeout(240_000);
    const own = await start(page, `pics-${locale}`, locale);
    await upload(page, locale, ['tomato', 'teal', 'gold', 'navy']);
    await open(page, locale);
    await addProject(page, locale === 'ar' ? 'حملة الصيف' : 'Summer campaign');
    await page.getByTestId('my-space-pick-pictures').click();
    // Newest first. Ticked in the person's own order.
    await expect(media(page)).toHaveCount(4);
    for (const name of ['teal', 'navy', 'tomato', 'gold']) {
      await media(page)
        .and(page.locator(`[aria-label="${name}.png"]`))
        .click();
    }
    await loaded(page.getByTestId('my-space-picker-media').locator('img'));
    await accessible(page);
    await page.getByTestId('my-space-pictures-save').click();
    const names = () =>
      pictures(page).evaluateAll((all) => all.map((one) => one.getAttribute('alt')));
    await expect.poll(names).toEqual(['teal.png', 'navy.png', 'tomato.png', 'gold.png']);
    await expect(page.getByTestId('my-space-pick-pictures')).toBeFocused();
    await accessible(page);

    // Three on the folder, and still there after a reload.
    await open(page, locale);
    const peek = page.locator('[data-testid^="my-space-peek-"] img');
    await expect(peek).toHaveCount(3);
    await peek.first().scrollIntoViewIfNeeded();
    await loaded(peek);
    await accessible(page);

    // One archived in Media is gone here, and from the download.
    await withPlatformPrisma((prisma) =>
      prisma.asset.updateMany({
        where: { workspaceId: own.workspaceId, name: 'teal.png' },
        data: { status: 'ARCHIVED' },
      }),
    );
    await open(page, locale);
    await page.locator('.bsp-ms-folder').first().click();
    await expect.poll(names).toEqual(['navy.png', 'tomato.png', 'gold.png']);
    // Read with the page's own session.
    const saved = await page.evaluate(
      async (url) =>
        (await (await fetch(url)).json()) as {
          version: number;
          projects: { pictures: { name: string }[] }[];
        },
      `/${locale}/my-space/export`,
    );
    expect(saved.version).toBe(3);
    expect(saved.projects[0]?.pictures.map((one) => one.name)).toEqual([
      'navy.png',
      'tomato.png',
      'gold.png',
    ]);

    // One taken off.
    await page.getByTestId('my-space-pictures').getByRole('button').first().click();
    await expect.poll(names).toEqual(['tomato.png', 'gold.png']);
    await expect(page.getByTestId('my-space-pick-pictures')).toBeFocused();
  });
}

test('twelve at most, with search and more', async ({ page }) => {
  test.setTimeout(90_000);
  const own = await start(page, 'twelve');
  await seed(own, 50);
  await open(page);
  await addProject(page, 'Many');
  await page.getByTestId('my-space-pick-pictures').click();
  await expect(media(page)).toHaveCount(48);
  await page.getByTestId('my-space-pictures-more').click();
  await expect(media(page)).toHaveCount(50);
  for (let i = 0; i < 12; i += 1) await media(page).nth(i).click();
  await media(page).nth(12).click({ force: true });
  await expect(media(page).nth(12)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('my-space-pictures-save')).toContainText('(12)');
  await page.getByTestId('my-space-pictures-search').fill('seed-07');
  await expect(media(page)).toHaveCount(1);
  await page.getByTestId('my-space-pictures-search').fill('nothing like it');
  await expect(page.getByTestId('my-space-picker')).toContainText('No picture matches.');
  await page.getByTestId('my-space-pictures-save').click();
  await expect(pictures(page)).toHaveCount(12);
});

const reminder = (own: OwnWorkspace) =>
  withPlatformPrisma((prisma) =>
    prisma.personalNoteReminder.findFirstOrThrow({ where: { workspaceId: own.workspaceId } }),
  );
const dayFromNow = (count: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(
    new Date(Date.now() + count * 86_400_000),
  );

const SAID = {
  en: { line: 'Post a story tomorrow at 10 every day', title: 'Post a story', every: 'Every day' },
  ar: { line: 'نشر قصة غدًا الساعة 10 صباحًا كل يوم', title: 'نشر قصة', every: 'كل يوم' },
} as const;

for (const locale of ['en', 'ar'] as const) {
  test(`${locale}: a reminder every day, done for one day, then changed and turned off`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const said = SAID[locale];
    const own = await start(page, `repeat-${locale}`, locale);
    await open(page, locale);
    const field = page.getByTestId('my-space-quick-line');
    await field.fill(said.line);
    // It becomes a reminder by itself, and says how often.
    await expect(page.getByTestId('my-space-quick-reminder').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('my-space-quick-hint').first()).toContainText(said.every);
    await page.getByTestId('my-space-quick-add').click();
    await expect(field).toHaveValue('');
    const at = (day: number, clock: string) =>
      instantForIntent(`${dayFromNow(day)}T${clock}`, ZONE);
    expect(await reminder(own)).toMatchObject({
      repeat: 'DAILY',
      repeatMinute: 600,
      remindAt: at(1, '10:00'),
      nextAt: at(2, '10:00'),
    });

    const row = page.getByTestId('my-space-reminders').locator('li');
    await expect(row).toContainText(said.title);
    await expect(row).toContainText(said.every);
    await accessible(page);

    // On the days after, too.
    for (let i = 0; i < 3; i += 1) await page.getByTestId('my-space-next').click();
    await expect(page.getByTestId('my-space-widget-day')).toContainText(said.title);

    // Done finishes tomorrow's; the day after's is there in its place, and Undo returns it.
    await row.getByRole('checkbox').click();
    await expect.poll(async () => (await reminder(own)).state).toBe('DONE');
    await expect(row).toHaveCount(1);
    await page.getByTestId('my-space-undo').click();
    await expect.poll(async () => (await reminder(own)).state).toBe('PENDING');

    // Another time and every week, from its note; then no repeat.
    await row.getByRole('button').click();
    const repeat = page.getByTestId('my-space-note-repeat');
    await expect(repeat).toHaveValue('DAILY');
    await accessible(page);
    await page.getByTestId('my-space-note-when').fill(`${dayFromNow(3)}T11:30`);
    await repeat.selectOption('WEEKLY');
    await page.getByTestId('my-space-note-remind').click();
    await expect.poll(async () => (await reminder(own)).repeat).toBe('WEEKLY');
    expect(await reminder(own)).toMatchObject({
      remindAt: at(3, '11:30'),
      nextAt: at(10, '11:30'),
    });
    await repeat.selectOption('');
    await page.getByTestId('my-space-note-remind').click();
    await expect.poll(async () => (await reminder(own)).repeat).toBeNull();
    expect((await reminder(own)).nextAt).toBeNull();

    // The Notes page has the same choice.
    const { noteId } = await reminder(own);
    await page.goto(`${DASHBOARD_BASE_URL}/${locale}/notes?note=${noteId}`);
    await expect(page.getByTestId('my-note-repeat')).toHaveValue('');
    await page.getByTestId('my-note-repeat').selectOption('MONTHLY');
    await page.getByTestId('my-note-remind-set').click();
    await expect.poll(async () => (await reminder(own)).repeat).toBe('MONTHLY');
    await accessible(page);
  });
}
