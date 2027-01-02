import { expect, test, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { seedFact, seedProposals } from './brand-brain-facts';
import { enter, noSeriousViolations, ownWorkspace } from './own-workspace';
import { withPlatformPrisma } from './platform-prisma';

/**
 * D-633 — the new Brand Brain: the top card, "Next up", the fact rows and the
 * Voice tab, as a person meets them. Each test has a workspace of its own.
 */

const open = async (page: Page, locale: string, query = '') => {
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/brand-brain${query}`);
  await expect(page.getByTestId('brand-brain-tabs')).toBeVisible();
};

/** Entry motion finished: a contrast check mid-fade reads half a colour. */
const settled = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              (animation) =>
                animation.playState === 'running' &&
                animation.timeline === document.timeline &&
                animation.effect?.getTiming().iterations !== Infinity,
            ).length,
      ),
    )
    .toBe(0);

const item = (id: string) =>
  withPlatformPrisma((prisma) => prisma.brandKnowledgeItem.findUniqueOrThrow({ where: { id } }));

for (const locale of ['en', 'ar'] as const) {
  test(`the whole page, ${locale}: no overflow, no serious accessibility violation`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const w = await ownWorkspace(`bbkv-${locale}`);
    const words = (en: string, ar: string) => (locale === 'ar' ? { ar } : { en });
    await seedFact(w.workspaceId, w.brandId, {
      area: 'IDENTITY',
      itemKey: 'identity.what',
      body: words('A café that roasts its own beans.', 'مقهى نحمّص فيه حبوبنا.'),
    });
    await seedFact(w.workspaceId, w.brandId, {
      area: 'OFFERS',
      itemKey: 'offers.autumn',
      body: words('Date latte at a lower price.', 'لاتيه التمر بسعر أقل.'),
      validUntil: '2020-08-31',
    });
    await seedProposals(w.workspaceId, w.brandId, [
      {
        area: 'AUDIENCE',
        itemKey: 'audience.families',
        text: words('Families come at the weekend.', 'تأتي العائلات في نهاية الأسبوع.'),
      },
      {
        area: 'DO_DONT',
        itemKey: 'do-dont.prices',
        text: words('Prices include tax.', 'الأسعار شاملة الضريبة.'),
      },
    ]);
    await enter(page, w.slug, locale);
    for (const tab of ['', '?tab=voice', '?tab=look', '?tab=sources']) {
      await open(page, locale, tab);
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await settled(page);
      await noSeriousViolations(page);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        `sideways scroll on ${tab || 'knowledge'}`,
      ).toBeLessThanOrEqual(0);
    }
    await open(page, locale);
    // Two facts are held; the expired one is not used, so one is counted.
    await expect(page.getByTestId('brand-brain-knows')).toContainText(
      locale === 'ar' ? 'معلومة واحدة' : 'knows 1 thing',
    );
    await expect(page.getByTestId('panel-knowledge')).not.toContainText('%');
    await page.getByTestId('brand-brain-add').click();
    await expect(page.getByTestId('add-write')).toBeVisible();
    await settled(page);
    await noSeriousViolations(page);
  });
}

test.describe('one run each', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile === true, 'the desktop run covers it');
  });

  test('"Next up": reviews, then expired facts, then questions; Later writes nothing', async ({
    page,
  }) => {
    const w = await ownWorkspace('bbkv-queue');
    const expired = await seedFact(w.workspaceId, w.brandId, {
      area: 'OFFERS',
      itemKey: 'offers.autumn',
      body: { en: 'Date latte at a lower price.' },
      validUntil: '2020-08-31',
    });
    const [family] = await seedProposals(w.workspaceId, w.brandId, [
      { area: 'AUDIENCE', itemKey: 'audience.families', text: { en: 'Families come early.' } },
    ]);
    await enter(page, w.slug);
    await open(page, 'en', '?queue=review');
    await expect(page.getByTestId('queue-review')).toContainText('2');
    await expect(page.getByTestId(`intel-${family}`)).toBeVisible();
    await page.getByTestId(`later-${family}`).click();
    await expect(page.getByTestId(`expired-${expired}`)).toBeVisible();
    await page.getByTestId(`later-${expired}`).click();
    await page.getByTestId(`accept-${family}`).click();
    await page.waitForURL(/ok=CANDIDATE_ACCEPTED/);
    await expect(page).toHaveURL(/queue=review/);

    // Still true: a new end date is asked for, from today on.
    await page.getByTestId(`still-true-${expired}`).click();
    const date = page.getByTestId(`renew-date-${expired}`);
    await expect(date).toHaveAttribute('min', /^\d{4}-\d{2}-\d{2}$/);
    await date.fill('2099-12-31');
    await page.getByTestId(`renew-save-${expired}`).click();
    await page.waitForURL(/ok=KNOWLEDGE_SAVED/);
    expect(await item(expired)).toMatchObject({
      version: 2,
      body: { en: 'Date latte at a lower price.' },
      validUntil: new Date('2099-12-31T00:00:00Z'),
    });
    await expect(page.getByTestId('review-inbox-empty')).toBeVisible();

    // The review is done; the questions are one press away, answered in place.
    await page.getByTestId('review-inbox-empty').getByRole('button').click();
    const answer = page.getByTestId('queue-answer');
    const asked = await page.getByTestId('queue-item').getByRole('heading').textContent();
    await answer.fill('Coffee and cake');
    await page.getByTestId('queue-answer-save').click();
    await page.waitForURL(/queue=missing/);
    await expect(page.getByTestId('queue-item').getByRole('heading')).not.toHaveText(asked!);
    await expect(page.getByTestId('area-row-OFFERS')).toContainText('Coffee and cake');
  });

  test('an expired fact can be kept with no end date', async ({ page }) => {
    const w = await ownWorkspace('bbkv-nodate');
    const id = await seedFact(w.workspaceId, w.brandId, {
      area: 'OFFERS',
      itemKey: 'offers.what',
      body: { en: 'Cake', ar: 'كيك' },
      validUntil: '2020-08-31',
    });
    await enter(page, w.slug);
    await open(page, 'en');
    // Its question is not asked beside it.
    await expect(page.getByTestId('brand-brain-missing-offers.what')).toHaveCount(0);
    await page.getByTestId(`still-true-${id}`).click();
    await page.getByTestId(`renew-none-${id}`).click();
    await page.waitForURL(/ok=KNOWLEDGE_SAVED/);
    expect(await item(id)).toMatchObject({ validUntil: null, body: { en: 'Cake', ar: 'كيك' } });
  });

  test('a rule from a file: the reviewer picks "we do" or "we don’t"', async ({ page }) => {
    const w = await ownWorkspace('bbkv-rules');
    const [one, two] = await seedProposals(w.workspaceId, w.brandId, [
      { area: 'DO_DONT', itemKey: 'do-dont.tax', text: { en: 'Prices include tax.' } },
      { area: 'DO_DONT', itemKey: 'do-dont.best', text: { en: 'Saying "the best".' } },
    ]);
    await enter(page, w.slug);
    await open(page, 'en');
    await expect(page.getByTestId(`intel-${one}`)).toBeVisible();
    await expect(page.getByTestId(`accept-${one}`)).toHaveCount(0);
    // A choice is never one of the confident ones, nor of "Approve all".
    await expect(page.getByTestId('accept-confident-open')).toHaveCount(0);
    await expect(page.getByTestId('approve-all-open')).toHaveCount(0);
    await page.getByTestId(`accept-do-${one}`).click();
    await page.waitForURL(/ok=CANDIDATE_ACCEPTED/);

    await open(page, 'en', '?tab=voice');
    await expect(page.getByTestId('voice-do')).toContainText('Prices include tax.');
    await page.getByTestId(`voice-accept-dont-${two}`).click();
    await page.waitForURL(/tab=voice/);
    await expect(page.getByTestId('voice-dont')).toContainText('Saying "the best".');
  });

  test('facts are searched, added, edited and archived in place', async ({ page }) => {
    const w = await ownWorkspace('bbkv-rows');
    const id = await seedFact(w.workspaceId, w.brandId, {
      area: 'GLOSSARY',
      itemKey: 'glossary.cake',
      title: { en: 'The cake', ar: 'الكيك' },
      body: { en: 'We say "date cake".', ar: 'نقول «كيك التمر».' },
      validUntil: '2099-12-31',
    });
    await enter(page, w.slug);
    await open(page, 'en');

    await page.getByTestId('fact-search').fill('كيك');
    await expect(page.getByTestId(`fact-${id}`)).toBeVisible();
    await expect(page.getByTestId('area-row-OFFERS')).toHaveCount(0);
    await page.getByTestId('fact-search').fill('nothing here');
    await expect(page.getByTestId('fact-search-none')).toHaveText(
      'No fact here contains those words. Tone and rules are in Voice.',
    );
    await page.getByTestId('fact-search').fill('');

    // Two in a row: the second save returns to the address the first one left.
    for (const text of ['Open until midnight.', 'مفتوح حتى منتصف الليل.']) {
      await page.getByTestId('area-add-IDENTITY').click();
      await page.getByTestId('area-add-text-IDENTITY').fill(text);
      await page.getByTestId('area-add-save-IDENTITY').click();
      await expect(page.getByTestId('area-row-IDENTITY').getByRole('list')).toContainText(text);
      await expect(page.getByTestId('area-add-form-IDENTITY')).toHaveCount(0);
    }
    const added = await withPlatformPrisma((prisma) =>
      prisma.brandKnowledgeItem.findMany({
        where: { brandId: w.brandId, area: 'IDENTITY' },
        select: { itemKey: true, body: true },
      }),
    );
    expect(added.map((entry) => entry.body)).toEqual(
      expect.arrayContaining([{ en: 'Open until midnight.' }, { ar: 'مفتوح حتى منتصف الليل.' }]),
    );
    for (const entry of added) expect(entry.itemKey).toMatch(/^identity\.[0-9a-f]{8}$/);

    // Editing changes the words alone: both languages, the title and the date stay.
    await page.getByTestId(`fact-${id}`).hover();
    await page.getByTestId(`fact-edit-${id}`).click();
    await page.getByTestId(`fact-edit-en-${id}`).fill('We always say "date cake".');
    await page.getByTestId(`fact-save-${id}`).click();
    await expect(page.getByTestId(`fact-${id}`)).toContainText('We always say');
    expect(await item(id)).toMatchObject({
      title: { en: 'The cake', ar: 'الكيك' },
      body: { en: 'We always say "date cake".', ar: 'نقول «كيك التمر».' },
      validUntil: new Date('2099-12-31T00:00:00Z'),
    });

    await page.getByTestId(`fact-${id}`).hover();
    await page.getByTestId(`fact-archive-${id}`).click();
    await expect(page.getByTestId(`fact-${id}`)).toHaveCount(0);
    expect((await item(id)).status).toBe('ARCHIVED');
  });

  test('"Add knowledge": a rule is written under its side, a file goes to Sources to confirm', async ({
    page,
  }) => {
    const w = await ownWorkspace('bbkv-add');
    await enter(page, w.slug);
    await open(page, 'en');
    await page.getByTestId('brand-brain-add').click();
    await page.getByTestId('add-write').click();
    await expect(page.getByTestId('add-write-save')).toBeDisabled();
    await page.getByTestId('add-write-text').fill('Name the branch.');
    await page.getByTestId('add-write-place-do.').click();
    await page.getByTestId('add-write-save').click();
    await page.waitForURL(/ok=KNOWLEDGE_SAVED/);
    await page.getByTestId('tab-voice').click();
    await expect(page.getByTestId('voice-do')).toContainText('Name the branch.');

    await page.getByTestId('tab-knowledge').click();
    await page.getByTestId('brand-brain-add').click();
    await expect(page.getByTestId('brand-brain-upload')).toHaveAttribute('accept', /pdf/);
    await page.getByTestId('brand-brain-upload').setInputFiles({
      name: 'menu.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Menu'),
    });
    await expect(page.getByTestId('upload-chosen')).toHaveText('menu.txt');
    await page.getByTestId('tab-knowledge').click();
    await page.getByTestId('brand-brain-add').click();
    await page.getByTestId('add-website').click();
    await expect(page.getByTestId('website-form')).toBeInViewport();
  });

  test('a member who may edit but not review sends facts for review, and accepts none', async ({
    page,
  }) => {
    const w = await ownWorkspace('bbkv-editor');
    const [waiting] = await seedProposals(w.workspaceId, w.brandId, [
      { area: 'TONE_OF_VOICE', itemKey: 'tone.short', text: { en: 'Short sentences.' } },
    ]);
    await enter(page, w.slug);
    await withPlatformPrisma(async (prisma) => {
      const keys = ['workspace.read', 'brand.read', 'brand_brain.read', 'brand_brain.edit'];
      const permissions = await prisma.permission.findMany({ where: { key: { in: keys } } });
      const role = await prisma.role.create({
        data: {
          workspaceId: w.workspaceId,
          key: 'e2e_brain_editor',
          nameEn: 'Brain editor',
          nameAr: 'محرر',
        },
      });
      await prisma.rolePermission.createMany({
        data: permissions.map((permission) => ({
          roleId: role.id,
          permissionId: permission.id,
        })),
      });
      await prisma.membership.updateMany({
        where: { workspaceId: w.workspaceId },
        data: { roleId: role.id },
      });
    });
    await open(page, 'en');
    await expect(page.getByTestId('review-inbox-count')).toContainText('1');
    await expect(page.getByTestId(`intel-${waiting}`)).toHaveCount(0);
    await expect(page.getByTestId('accept-confident-open')).toHaveCount(0);
    await page.getByTestId('brand-brain-add').click();
    await expect(page.getByTestId('brand-brain-upload')).toHaveCount(0);
    await expect(page.getByTestId('add-website')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // The answer waits for a reviewer, and its question is not asked again.
    const chip = page.getByTestId('brand-brain-missing-identity.what');
    await chip.click();
    await page.getByTestId('area-add-text-IDENTITY').fill('A café.');
    await page.getByTestId('area-add-save-IDENTITY').click();
    await page.waitForURL(/ok=/);
    await expect(chip).toHaveCount(0);
    const rows = await withPlatformPrisma((prisma) =>
      prisma.brandKnowledgeCandidate.findMany({
        where: { brandId: w.brandId, itemKey: 'identity.what' },
        select: { status: true, sourceKind: true },
      }),
    );
    expect(rows).toEqual([{ status: 'PENDING', sourceKind: 'MEMBER' }]);

    await page.getByTestId('tab-voice').click();
    await expect(page.getByTestId('voice-tone-waiting')).toBeVisible();
    await expect(page.getByTestId(`voice-suggestion-${waiting}`)).toHaveCount(0);
  });

  test('every address that opened something still opens it', async ({ page }) => {
    test.setTimeout(90_000);
    const w = await ownWorkspace('bbkv-links');
    const fact = await seedFact(w.workspaceId, w.brandId, {
      area: 'OFFERS',
      itemKey: 'offers.what',
      body: { en: 'Cake' },
    });
    const [, second] = await seedProposals(w.workspaceId, w.brandId, [
      { area: 'AUDIENCE', itemKey: 'audience.one', text: { en: 'First' } },
      { area: 'AUDIENCE', itemKey: 'audience.two', text: { en: 'Second' } },
    ]);
    await enter(page, w.slug);
    await open(page, 'en', `?candidate=${second}`);
    await expect(page.getByTestId(`intel-${second}`)).toBeVisible();
    await open(page, 'en', '?area=OFFERS');
    await expect(page.getByTestId('area-drawer')).toBeVisible();
    await open(page, 'en', '?area=IDENTITY&question=identity.what');
    await expect(page.getByTestId('new-item-key')).toHaveValue('identity.what');
    await open(page, 'en', '?mode=add&area=AUDIENCE&title=Who&body=Neighbours');
    await expect(page.getByTestId('new-item-body-en')).toHaveValue('Neighbours');
    await open(page, 'en', `?mode=edit&fact=${fact}`);
    await expect(page.getByTestId(`edit-item-form-${fact}`)).toBeVisible();
    await open(page, 'en', '?tab=look');
    await expect(page.getByTestId('look-card')).toBeVisible();
    await open(page, 'en', '?tab=sources');
    await expect(page.getByTestId('sources-card')).toBeVisible();
    await expect(page.getByTestId('tab-sources')).toHaveAttribute('aria-pressed', 'true');
    await open(page, 'en', '?tab=chat');
    await expect(page.getByTestId('panel-knowledge')).toBeVisible();

    // An area's own view, and its "Review" back to the queue.
    await page.getByTestId('area-card-AUDIENCE').click();
    await page.getByTestId('drawer-open-inbox').click();
    await expect(page.getByTestId('intel-card')).toBeVisible();
    await expect(page.getByTestId('queue-review')).toHaveAttribute('aria-pressed', 'true');
  });
});
