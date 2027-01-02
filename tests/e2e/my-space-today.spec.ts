import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { instantForIntent } from '../../packages/content/src/timezone';
import { open, widget } from './my-space-page';
import { inlineEndOverhang } from './overflow';
import { enter, ownWorkspace, type OwnWorkspace } from './own-workspace';
import { withPlatformPrisma } from './platform-prisma';

/**
 * MY SPACE — TODAY, QUICK ADD AND THE REMINDERS (D-631), in a browser.
 *
 * The person is in New York and their workspace in Riyadh. The browser's clock
 * stands at 14:20 TOMORROW, so what is "today" on the page has a morning gone
 * and an afternoon to come whatever time the suite runs, and a reminder set for
 * it is still ahead for the server.
 */
test.use({ timezoneId: 'America/New_York' });
const ZONE = 'America/New_York';

const dayFromNow = (count: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(
    new Date(Date.now() + count * 86_400_000),
  );

/** The first day of a month that is never the server's own, whatever day the suite runs. */
function firstOfAnotherMonth(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 1))
    .toISOString()
    .slice(0, 10);
}

async function start(
  page: Page,
  name: string,
  locale = 'en',
  role?: string,
  day: string = dayFromNow(1),
) {
  const own = await ownWorkspace(`${name}-${randomUUID().slice(0, 4)}`, {
    timezone: 'Asia/Riyadh',
  });
  if (role) {
    await withPlatformPrisma(async (prisma) => {
      const { id } = await prisma.role.findFirstOrThrow({
        where: { key: role, workspaceId: null, realm: 'WORKSPACE' },
        select: { id: true },
      });
      await prisma.membership.updateMany({
        where: { workspaceId: own.workspaceId, userId: own.ownerId },
        data: { roleId: id },
      });
    });
  }
  await enter(page, own.slug, locale);
  await page.clock.install({ time: instantForIntent(`${day}T14:20`, ZONE)! });
  await open(page, locale);
  return own;
}

const line = (page: Page) => page.getByTestId('my-space-quick-line');
const hint = (page: Page) => page.getByTestId('my-space-quick-hint');

async function quick(page: Page, kind: 'task' | 'event' | 'reminder', text: string) {
  await page.getByTestId(`my-space-quick-${kind}`).first().click();
  await line(page).fill(text);
  await page.getByTestId('my-space-quick-add').click();
  await expect(line(page)).toHaveValue('');
}

const reminderRows = (own: OwnWorkspace) =>
  withPlatformPrisma((prisma) =>
    prisma.personalNoteReminder.findMany({
      where: { workspaceId: own.workspaceId },
      orderBy: { remindAt: 'asc' },
      select: { remindAt: true, timeZone: true, state: true },
    }),
  );

const SAID = {
  en: {
    task: 'Taste the menu tomorrow at 5',
    title: 'Taste the menu',
    understood: /Will be added: .*Taste the menu.*, Task, Tomorrow, 17:00/,
    every: 'Pay the rent every two weeks',
    once: /^This kind of repeat is not available\. Will be added once: .*Pay the rent every two weeks/,
    event: 'Supplier call today at 15:30',
    eventTitle: 'Supplier call',
    counts: ['Tasks left: 1', 'Events: 1', 'Reminders: 1', 'Posts: 0'],
    clear: 'Nothing else at a set time today.',
    next: 'Next at 15:30 Supplier call',
    reminder: 'Call the printer today at 18:00',
    reminderTitle: 'Call the printer',
    past: 'Choose a time in the future for a reminder.',
    pastLine: 'Call today at 9',
  },
  ar: {
    task: 'تذوّق القائمة غدًا الساعة 5',
    title: 'تذوّق القائمة',
    understood: /سيُضاف: .*تذوّق القائمة.*، مهمة، غدًا، 17:00/,
    every: 'دفع الإيجار كل أسبوعين',
    once: /^هذا النوع من التكرار غير متاح\. سيُضاف مرة واحدة: .*دفع الإيجار كل أسبوعين/,
    event: 'مكالمة المورّد اليوم الساعة 15:30',
    eventTitle: 'مكالمة المورّد',
    counts: ['المهام المتبقية: 1', 'الأحداث: 1', 'التذكيرات: 1', 'المنشورات: 0'],
    clear: 'لا شيء آخر بوقت محدد اليوم.',
    next: 'التالي 15:30 مكالمة المورّد',
    reminder: 'الاتصال بالمطبعة اليوم الساعة 18:00',
    reminderTitle: 'الاتصال بالمطبعة',
    past: 'اختر للتذكير وقتًا في المستقبل.',
    pastLine: 'الاتصال اليوم الساعة 9',
  },
} as const;

for (const locale of ['en', 'ar'] as const) {
  const said = SAID[locale];
  test(`${locale}: one line adds a task, an event and a reminder, and Today counts them`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const own = await start(page, `today-${locale}`, locale);
    await expect(page.getByTestId('my-space-today-date')).toContainText(
      new Intl.DateTimeFormat(locale === 'ar' ? 'ar-u-nu-latn' : 'en-US', {
        weekday: 'long',
        timeZone: 'UTC',
      }).format(new Date(`${dayFromNow(1)}T00:00:00.000Z`)),
    );
    await expect(page.getByTestId('my-space-next-up')).toHaveText(said.clear);

    // What was understood is said before it is saved; nothing is sent until then.
    await line(page).fill(said.task);
    await expect(hint(page)).toHaveText(said.understood);
    await expect(page.getByTestId('my-space-quick-task')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('my-space-added')).toContainText(said.title);
    await expect(line(page)).toHaveValue('');
    await page.getByTestId('my-space-tab-later').click();
    await expect(page.getByTestId('my-space-tasks').locator('li')).toHaveText(
      new RegExp(`^${said.title}.*17:00$`),
    );

    // A repeat there is not: it says so, and the words stay.
    await line(page).fill(said.every);
    await expect(hint(page)).toHaveText(said.once);
    await page.getByTestId('my-space-quick-add').click();
    await expect(page.getByTestId('my-space-tasks')).toContainText(said.every);

    // A reminder in the past is not offered.
    await page.getByTestId('my-space-quick-reminder').first().click();
    await line(page).fill(said.pastLine);
    await expect(hint(page)).toHaveText(said.past);
    await expect(page.getByTestId('my-space-quick-add')).toBeDisabled();

    await quick(page, 'event', said.event);
    await quick(page, 'reminder', said.reminder);
    await quick(page, 'task', locale === 'ar' ? 'مهمة اليوم' : 'One for today');
    await expect(page.getByTestId('my-space-next-up')).toHaveText(said.next);

    // The reminder is a note's, on the person's own clock.
    const at = instantForIntent(`${dayFromNow(1)}T18:00`, ZONE);
    expect(await reminderRows(own)).toEqual([{ remindAt: at, timeZone: ZONE, state: 'PENDING' }]);
    await expect(page.getByTestId('my-space-notes')).toContainText(said.reminderTitle);

    await open(page, locale);
    await expect(page.getByTestId('my-space-next-up')).toHaveText(said.next);
    const counts = page.getByTestId('my-space-today-counts').locator('li');
    await expect(counts).toHaveText([...said.counts]);
    // Another day on the timeline changes nothing here.
    await page.getByTestId('my-space-next').click();
    await expect(counts).toHaveText([...said.counts]);
  });
}

test('the reminders: every month’s, done with Undo, and added in place', async ({ page }) => {
  test.setTimeout(90_000);
  const own = await start(page, 'reminders');
  await expect(page.getByTestId('my-space-reminders-empty')).toBeVisible();
  const field = page.locator('form[data-testid="my-space-quick-reminder"]');
  const add = async (text: string) => {
    await field.getByRole('textbox').fill(text);
    await page.keyboard.press('Enter');
    await expect(field.getByRole('textbox')).toHaveValue('');
  };
  const list = page.getByTestId('my-space-reminders').locator('li');
  await add('Renew the licence in 90 days');
  await add('Call the printer tomorrow at 10');
  await expect(list).toHaveText([/^Call the printer.*10:00$/, /^Renew the licence.*09:00$/]);

  // The far one is there after a reload too, though its month is not on the page.
  await open(page);
  await expect(list).toHaveText([/^Call the printer/, /^Renew the licence/]);

  await list.first().getByRole('checkbox').focus();
  await page.keyboard.press('Space');
  await expect(list).toHaveText([/^Renew the licence/]);
  // The keyboard goes on to the next one.
  await expect(list.first().getByRole('checkbox')).toBeFocused();
  await expect
    .poll(async () => (await reminderRows(own)).map((row) => row.state))
    .toEqual(['DONE', 'PENDING']);
  await page.getByTestId('my-space-undo').click();
  await expect(list).toHaveText([/^Call the printer/, /^Renew the licence/]);
  await expect
    .poll(async () => (await reminderRows(own)).map((row) => row.state))
    .toEqual(['PENDING', 'PENDING']);

  // One opens its note.
  await list.first().getByRole('button').click();
  await expect(page.getByTestId('my-space-note-title')).toHaveValue('Call the printer');
});

/*
 * THE PAGE'S DAY IS IN A MONTH THE SERVER DID NOT SEND, so the page asks for that
 * month as it opens. What was done meanwhile was saved, but its notice was lost,
 * and the Undo with it. The suite met this only on the last day of a month; here
 * the month is always another one, and it is held until the work is done.
 */
test('while another month loads, what is added and done is still said, with its Undo', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const day = firstOfAnotherMonth();
  const own = await start(page, 'month', 'en', undefined, day);
  const field = page.locator('form[data-testid="my-space-quick-reminder"]');
  const list = page.getByTestId('my-space-reminders').locator('li');

  /** Opens the page with its month's request held, and returns what lets it go. */
  const openHeld = async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let asked = false;
    await page.unrouteAll();
    await page.route('**/my-space', async (route) => {
      const body = route.request().postData() ?? '';
      if (route.request().method() === 'POST' && body === `["en","${day.slice(0, 7)}"]`) {
        asked = true;
        await held;
      }
      await route.continue();
    });
    await open(page);
    await expect.poll(() => asked).toBe(true);
    return release;
  };

  const letAdd = await openHeld();
  await field.getByRole('textbox').fill('Call the printer tomorrow at 10');
  await page.keyboard.press('Enter');
  letAdd();
  await expect(page.getByTestId('my-space-added')).toContainText('Call the printer');
  await expect(list).toHaveText([/^Call the printer/]);

  const letTick = await openHeld();
  await list.first().getByRole('checkbox').focus();
  await page.keyboard.press('Space');
  letTick();
  await expect(list).toHaveCount(0);
  await page.getByTestId('my-space-undo').click();
  await expect(list).toHaveText([/^Call the printer/]);
  await expect
    .poll(async () => (await reminderRows(own)).map((row) => row.state))
    .toEqual(['PENDING']);
});

test('someone who may not read posts is not told there are none', async ({ page, isMobile }) => {
  test.skip(isMobile === true, 'the desktop run covers it');
  await start(page, 'no-posts', 'en', 'designer');
  await expect(page.getByTestId('my-space-today-counts').locator('li')).toHaveText([
    'Tasks left: 0',
    'Events: 0',
    'Reminders: 0',
  ]);
});

for (const locale of ['en', 'ar'] as const) {
  test(`${locale}: the new widgets fit, are accessible, and never cut the line off`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await start(page, `fit-${locale}`, locale);
    await quick(page, 'reminder', SAID[locale].reminder);
    await line(page).fill(SAID[locale].every);
    await expect(hint(page)).not.toBeEmpty();
    await page.clock.runFor(1_000);
    // With what was understood on show, all of Today is still in its card.
    const spill = await widget(page, 'today')
      .locator('.bsp-ms-today')
      .evaluate((body) => body.scrollHeight - body.clientHeight);
    expect(spill).toBeLessThanOrEqual(1);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    ).toEqual([]);
    const overhang = await inlineEndOverhang(page);
    expect(overhang.px, overhang.offender).toBeLessThanOrEqual(1);
  });
}
