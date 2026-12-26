import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';
import { inlineEndOverhang } from './overflow';
import { enter, ownWorkspace, type OwnWorkspace } from './own-workspace';
import { withPlatformPrisma } from './platform-prisma';
import { finger } from './pointer-drag';

/**
 * MY SPACE (D-628), in a browser: the arrangement by mouse, finger and
 * keyboard, kept for the person; the day, moved and undone; the checklist and
 * the notes; and who sees the workspace's posts.
 *
 * The person is in New York and their workspace is in Riyadh, so every time on
 * the page proves whose clock it is on.
 */
test.use({ timezoneId: 'America/New_York' });
const WORKSPACE_ZONE = 'Asia/Riyadh';

/** Tomorrow on the person's clock: always ahead, whatever time the suite runs. */
function tomorrow(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(
    new Date(Date.now() + 86_400_000),
  );
}

async function role(own: OwnWorkspace, key: string): Promise<void> {
  await withPlatformPrisma(async (prisma) => {
    const { id } = await prisma.role.findFirstOrThrow({
      where: { key, workspaceId: null, realm: 'WORKSPACE' },
      select: { id: true },
    });
    await prisma.membership.updateMany({
      where: { workspaceId: own.workspaceId, userId: own.ownerId },
      data: { roleId: id },
    });
  });
}

async function propose(own: OwnWorkspace, title: string, proposedLocalTime: string) {
  await withPlatformPrisma((prisma) =>
    prisma.contentItem.create({
      data: {
        workspaceId: own.workspaceId,
        brandId: own.brandId,
        title,
        status: 'DRAFT',
        primaryLocale: 'EN',
        proposedLocalTime,
        publishChoice: 'PICK',
      },
    }),
  );
}

async function open(page: Page, locale = 'en', query = ''): Promise<void> {
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/my-space${query}`);
  await expect(page.getByTestId('my-space-grid')).toHaveAttribute('data-placed', '');
  await expect(page.getByTestId('my-space-grid')).toHaveAttribute('data-drag-ready', '');
}

const widget = (page: Page, id: string) => page.getByTestId(`my-space-widget-${id}`);

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not on screen');
  return box;
}

/** The widget where it comes to rest (it glides there). */
async function settled(locator: Locator) {
  let last = await boxOf(locator);
  await expect
    .poll(async () => {
      const next = await boxOf(locator);
      const still = Math.abs(next.x - last.x) + Math.abs(next.y - last.y) < 0.5;
      last = next;
      return still;
    })
    .toBe(true);
  return last;
}

/**
 * In the middle of the day, away from its edges: there a drag scrolls the day
 * along, and lands later than the distance travelled.
 */
async function toMiddle(locator: Locator): Promise<void> {
  await locator.evaluate((element) =>
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }),
  );
}

/** Press on `from`, travel by (dx, dy), and release. */
async function drag(page: Page, from: Locator, dx: number, dy: number): Promise<void> {
  const box = await boxOf(from);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 14 });
  await page.mouse.up();
}

const layoutSaved = (page: Page, id: string, box: string) =>
  expect(async () => {
    await page.reload();
    await expect(widget(page, id)).toHaveAttribute('data-box', box, { timeout: 1500 });
  }).toPass({ timeout: 20_000 });

async function addTask(
  page: Page,
  title: string,
  more: { date?: string; time?: string; important?: boolean } = {},
): Promise<void> {
  await page.getByTestId('my-space-add-task').click();
  await page.getByTestId('my-space-item-title').fill(title);
  if (more.date !== undefined) await page.getByTestId('my-space-item-date').fill(more.date);
  if (more.time) await page.getByTestId('my-space-item-time').fill(more.time);
  if (more.important) await page.getByTestId('my-space-item-important').check();
  await page.getByTestId('my-space-item-save').click();
  await expect(page.getByTestId('my-space-item-dialog')).toHaveCount(0);
}

for (const locale of ['en', 'ar'] as const) {
  test(`${locale}: widgets are arranged by mouse, keyboard and menu, and stay arranged`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'the phone has its own test');
    test.setTimeout(120_000);
    const own = await ownWorkspace(`space-${locale}`);
    await enter(page, own.slug, locale);
    await open(page, locale);
    await expect(page.getByTestId('nav-my-space').first()).toHaveAttribute('aria-current', 'page');

    // The day across, the checklist at the start edge, the notes beside it.
    const day = await settled(widget(page, 'day'));
    const tasks = await settled(widget(page, 'tasks'));
    const notes = await settled(widget(page, 'notes'));
    expect(tasks.y).toBeGreaterThan(day.y + day.height);
    expect(Math.abs(tasks.y - notes.y)).toBeLessThan(1);
    if (locale === 'ar') expect(tasks.x).toBeGreaterThan(notes.x + notes.width);
    else expect(notes.x).toBeGreaterThan(tasks.x + tasks.width);

    // Mouse: the notes, by their grip, to the top.
    await page.getByTestId('my-space-grip-notes').scrollIntoViewIfNeeded();
    const from = await boxOf(widget(page, 'notes'));
    const top = await boxOf(widget(page, 'day'));
    await drag(page, page.getByTestId('my-space-grip-notes'), 0, top.y - from.y);
    await expect(widget(page, 'notes')).toHaveAttribute('data-box', '5,0,7,9');
    // Mouse: resize from the corner, two columns narrower and one row shorter.
    await page.getByTestId('my-space-corner-notes').scrollIntoViewIfNeeded();
    const grid = await boxOf(page.getByTestId('my-space-grid'));
    const column = (grid.width + 14) / 12;
    await drag(
      page,
      page.getByTestId('my-space-corner-notes'),
      (locale === 'ar' ? 2 : -2) * column,
      -54,
    );
    await expect(widget(page, 'notes')).toHaveAttribute('data-box', '5,0,5,8');

    // Keyboard: the arrow that points at the start edge, in either direction.
    const grip = page.getByTestId('my-space-grip-notes');
    await grip.focus();
    await page.keyboard.press(locale === 'ar' ? 'ArrowRight' : 'ArrowLeft');
    await expect(widget(page, 'notes')).toHaveAttribute('data-box', '4,0,5,8');
    await expect(page.getByTestId('my-space-placed')).not.toHaveText('');
    await page.keyboard.press(locale === 'ar' ? 'Shift+ArrowLeft' : 'Shift+ArrowRight');
    await expect(widget(page, 'notes')).toHaveAttribute('data-box', '4,0,6,8');
    await expect(grip).toBeFocused();

    // Escape puts a drag back.
    await page.mouse.move((await boxOf(grip)).x + 10, (await boxOf(grip)).y + 10);
    await page.mouse.down();
    await page.mouse.move(400, 500, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(widget(page, 'notes')).toHaveAttribute('data-box', '4,0,6,8');

    await layoutSaved(page, 'notes', '4,0,6,8');

    // The menu: one press at a time, and hide.
    await page.getByTestId('my-space-options-notes').click();
    await page.getByTestId('my-space-notes-taller').click();
    await expect(widget(page, 'notes')).toHaveAttribute('data-box', '4,0,6,9');
    if ((await page.getByTestId('my-space-notes-hide').count()) === 0) {
      await page.getByTestId('my-space-options-notes').click();
    }
    await page.getByTestId('my-space-notes-hide').click();
    await expect(widget(page, 'notes')).toHaveCount(0);
    await expect(page.getByTestId('my-space-widgets')).toBeFocused();
    await page.waitForTimeout(600);
    await page.reload();
    await expect(widget(page, 'day')).toBeVisible();
    await expect(widget(page, 'notes')).toHaveCount(0);

    // Shown again where it was; then the original arrangement.
    await page.getByTestId('my-space-widgets').click();
    await page.getByTestId('my-space-show-notes').click();
    await expect(widget(page, 'notes')).toHaveAttribute('data-box', '4,0,6,9');
    if ((await page.getByTestId('my-space-reset').count()) === 0) {
      await page.getByTestId('my-space-widgets').click();
    }
    await page.getByTestId('my-space-reset').click();
    await expect(widget(page, 'day')).toHaveAttribute('data-box', /^0,0,12,/);
  });

  test(`${locale}: the day, in the person's own time, dragged and undone`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'the phone has its own test');
    test.setTimeout(120_000);
    const own = await ownWorkspace(`day-${locale}`, { timezone: WORKSPACE_ZONE });
    const day = tomorrow();
    // 20:00 in Riyadh is the same day's early afternoon in New York.
    await propose(own, 'Riyadh evening post', `${day}T20:00`);
    await enter(page, own.slug, locale);
    await open(page, locale);
    // The time now, at the line, in the part of the day that is on screen.
    await expect(page.getByTestId('my-space-now')).toBeInViewport();
    await page.getByTestId('my-space-next').click();
    await expect(page.getByTestId('my-space-day')).toHaveAttribute('data-day', day);
    await expect(page.getByTestId('my-space-now')).toHaveCount(0);

    // The post: the person's time first, the workspace's beside it, read only.
    const post = page.locator('[data-kind="post"]').filter({ hasText: 'Riyadh evening post' });
    await expect(post.locator('[data-time]')).toHaveText(/^1[23]:00$/);
    await expect(post.getByTestId('my-space-workspace-time')).toContainText('20:00');
    // All of it: nothing of either time is cut off.
    expect(
      await post.locator('.bsp-ms-ev-s').evaluate((line) => line.scrollWidth - line.clientWidth),
    ).toBeLessThanOrEqual(0);
    expect(await post.getAttribute('data-move')).toBeNull();
    await expect(post.getByRole('link')).toHaveAttribute(
      'href',
      new RegExp(`^/${locale}/content/compose\\?item=`),
    );

    // Two of the person's own, set for the same morning.
    await addTask(page, 'Early call', { date: day, time: '09:00' });
    await addTask(page, 'Second call', { date: day, time: '09:15' });
    const early = page.locator('[data-kind="task"]').filter({ hasText: 'Early call' });
    const second = page.locator('[data-kind="task"]').filter({ hasText: 'Second call' });
    await toMiddle(early);
    // One row below the last, once both are in place, and later is further
    // from the start edge.
    await expect
      .poll(async () => Math.round((await boxOf(second)).y - (await boxOf(early)).y))
      .toBe(54);
    const a = await settled(early);
    const b = await settled(second);
    if (locale === 'ar') expect(b.x + b.width).toBeLessThan(a.x + a.width);
    else expect(b.x).toBeGreaterThan(a.x);

    // Drag an hour later: 84 px, the other way in Arabic.
    const later = locale === 'ar' ? -84 : 84;
    await settled(early);
    await drag(page, early, later, 0);
    await expect(early.locator('[data-time]')).toHaveText('10:00');
    await expect(page.getByTestId('my-space-item-dialog')).toHaveCount(0);
    await page.getByTestId('my-space-undo').click();
    await expect(early.locator('[data-time]')).toHaveText('09:00');
    await settled(early);
    await drag(page, early, later, 0);
    await expect(page.getByTestId('my-space-moved').last()).toBeVisible();
    await page.reload();
    await page.getByTestId('my-space-next').click();
    await expect(early.locator('[data-time]')).toHaveText('10:00');

    // Ticked on the line, and in the list.
    await early.getByRole('checkbox').check();
    await expect(early).toHaveAttribute('data-done', '');
    await page.getByTestId('my-space-tab-done').click();
    await expect(page.getByTestId('my-space-tasks')).toContainText('Early call');

    // A note's reminder: moved for real, and put back by Undo.
    await page.getByTestId('my-space-new-note').click();
    await page.getByTestId('my-space-note-title').fill('Call the printer');
    await page.getByTestId('my-space-note-save').click();
    await page.getByTestId('my-space-notes').getByText('Call the printer').click();
    await page.getByTestId('my-space-note-when').fill(`${day}T15:00`);
    await page.getByTestId('my-space-note-remind').click();
    const stored = () =>
      withPlatformPrisma(async (prisma) =>
        (
          await prisma.personalNoteReminder.findFirst({
            where: { workspaceId: own.workspaceId },
            select: { remindAt: true },
          })
        )?.remindAt.toISOString(),
      );
    await expect.poll(stored).toBeTruthy();
    const before = await stored();
    await page.keyboard.press('Escape');
    const reminder = page.locator('[data-kind="reminder"]');
    await toMiddle(reminder);
    await settled(reminder);
    await drag(page, reminder, later, 0);
    await expect(reminder.locator('[data-time]')).toHaveText('16:00');
    await expect
      .poll(async () => Date.parse((await stored()) ?? '') - Date.parse(before ?? ''))
      .toBe(3_600_000);
    await page.getByTestId('my-space-undo').last().click();
    await expect(reminder.locator('[data-time]')).toHaveText('15:00');
    await expect.poll(stored).toBe(before);

    // Pick a day: the days with something say so.
    await page.getByTestId('my-space-pick').click();
    await expect(page.getByTestId('my-space-picker')).toBeVisible();
    await expect(page.getByTestId(`my-space-date-${day}`)).toHaveAttribute('data-busy', '');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('my-space-picker')).toHaveCount(0);
  });
}

test('the checklist: today, later, done, important first, and a delete undone', async ({
  page,
}) => {
  const own = await ownWorkspace('tasks');
  await enter(page, own.slug);
  await open(page);
  const list = page.getByTestId('my-space-tasks');
  await addTask(page, 'Plain task');
  await addTask(page, 'Starred task', { important: true });
  await expect(list.locator('li')).toHaveText([/Starred task/, /Plain task/]);
  await addTask(page, 'Some day', { date: '' });
  await expect(page.getByTestId('my-space-tab-later')).toHaveAttribute('aria-pressed', 'true');
  await expect(list.locator('li')).toHaveText([/Some day/]);

  // An empty title is refused here, and says so.
  await page.getByTestId('my-space-add-task').click();
  await page.getByTestId('my-space-item-title').fill('   ');
  await page.getByTestId('my-space-item-save').click();
  await expect(page.locator('#my-space-item-title:invalid')).toHaveAttribute(
    'title',
    'Write a title.',
  );
  await page.keyboard.press('Escape');

  await list.getByText('Some day').click();
  await page.getByTestId('my-space-item-delete').click();
  await expect(page.getByTestId('my-space-tasks-empty')).toBeVisible();
  await page.getByTestId('my-space-undo').click();
  await expect(list).toContainText('Some day');
  await page.reload();
  await page.getByTestId('my-space-tab-later').click();
  await expect(list).toContainText('Some day');
});

for (const [key, seesPosts] of [
  ['designer', false],
  ['client_viewer', true],
] as const) {
  test(`${key}: their own space in full, ${seesPosts ? 'with' : 'without'} the workspace’s posts`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile === true, 'the desktop run covers it');
    const own = await ownWorkspace(`role-${key.slice(0, 6).replace('_', '-')}`);
    const day = tomorrow();
    await propose(own, 'Team post', `${day}T18:00`);
    await role(own, key);
    await enter(page, own.slug);
    await expect(page.getByTestId('nav-my-space').first()).toBeVisible();
    await open(page);
    await page.getByTestId('my-space-next').click();
    await addTask(page, 'Mine alone', { date: day, time: '08:00' });
    await expect(page.locator('[data-kind="task"]')).toHaveCount(1);
    await expect(page.locator('[data-kind="post"]')).toHaveCount(seesPosts ? 1 : 0);
    if (!seesPosts) expect(await page.content()).not.toContain('Team post');

    await page.getByTestId('my-space-new-note').click();
    await page.getByTestId('my-space-note-title').fill('A private note');
    await page.getByTestId('my-space-note-save').click();
    const note = page.getByTestId('my-space-notes').getByRole('button').first();
    await expect(note).toContainText('A private note');
    // A reminder's link names the note on Notes; it opens wherever they may read it.
    const noteId = ((await note.getAttribute('data-testid')) ?? '').replace('my-space-note-', '');
    await page.goto(`${DASHBOARD_BASE_URL}/en/notes?tab=mine&note=${noteId}`);
    if (key === 'designer') {
      await expect(page).toHaveURL(new RegExp(`/en/my-space\\?note=${noteId}$`));
      await expect(page.getByTestId('my-space-note-title')).toHaveValue('A private note');
    } else {
      await expect(page.getByTestId(`my-note-pane-${noteId}`)).toBeVisible();
    }

    // Their download holds what they wrote.
    await open(page);
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('my-space-download').click(),
    ]);
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    expect(text).toContain('Mine alone');
    expect(text).toContain('A private note');
    expect(text).not.toContain('Team post');
  });
}

test('a phone: one column, and a finger moves widgets and times', async ({ page, isMobile }) => {
  test.skip(isMobile !== true, 'a touch screen is needed');
  test.setTimeout(120_000);
  const own = await ownWorkspace('space-touch');
  const day = tomorrow();
  await enter(page, own.slug);
  await open(page);
  await expect(page.getByTestId('my-space-grid')).toHaveAttribute('data-width', 'narrow');
  const lefts = await Promise.all(
    ['day', 'tasks', 'notes'].map(async (id) => Math.round((await settled(widget(page, id))).x)),
  );
  expect(new Set(lefts).size).toBe(1);

  await addTask(page, 'Finger task', { date: day, time: '09:00' });
  await page.getByTestId('my-space-next').click();
  const task = page.locator('[data-kind="task"]').filter({ hasText: 'Finger task' });
  await task.scrollIntoViewIfNeeded();
  await settled(task);
  const touch = await finger(page);

  // Held, then an hour along (70 px on a phone).
  const from = await touch.start(task);
  await expect(task).toHaveAttribute('data-live', '');
  await touch.moveTo(from.x + 70, from.y);
  await touch.end();
  await expect(task.locator('[data-time]')).toHaveText('10:00');
  await expect(page.getByTestId('my-space-item-dialog')).toHaveCount(0);

  // A swipe on the header is a scroll, never a drag.
  const title = widget(page, 'tasks').getByRole('heading');
  const swipe = await touch.start(title);
  await touch.moveTo(swipe.x, swipe.y - 90);
  await expect(widget(page, 'tasks')).not.toHaveAttribute('data-live', /.+/);
  await touch.end();
  await expect(widget(page, 'tasks')).toHaveAttribute('data-box', /^0,9,1,/);

  // The grip drags at once: the checklist above the day.
  const grip = page.getByTestId('my-space-grip-tasks');
  await grip.scrollIntoViewIfNeeded();
  const start = await touch.start(grip);
  await touch.moveTo(start.x, start.y - 60);
  await expect(widget(page, 'tasks')).toHaveAttribute('data-live', 'move');
  await touch.moveTo(start.x, 40);
  await expect(page.locator('.bsp-ms-ghost')).toBeVisible();
  // Near the top edge the page moves along until the day is passed.
  await expect
    .poll(async () => (await widget(page, 'tasks').getAttribute('data-box')) ?? '')
    .toMatch(/^0,0,1,/);
  await touch.end();
  await expect(widget(page, 'tasks')).toHaveAttribute('data-box', /^0,0,1,/);
});

for (const locale of ['en', 'ar'] as const) {
  test(`${locale}: accessible, nothing past the edge, and every handle big enough`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const own = await ownWorkspace(`axe-${locale}-${randomUUID().slice(0, 4)}`);
    await enter(page, own.slug, locale);
    await open(page, locale);
    await addTask(page, 'A task to read', { time: '10:00' });
    const check = async (label: string) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
        label,
      ).toEqual([]);
    };
    await page.waitForTimeout(500);
    await check('the page');
    const overhang = await inlineEndOverhang(page);
    expect(overhang.px, overhang.offender).toBeLessThanOrEqual(1);
    const small = await page.getByTestId('my-space-grid').evaluate((grid) =>
      Array.from(grid.querySelectorAll('button, input, a, [data-corner]'))
        .map((el) => ({ el, box: el.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && (box.width < 24 || box.height < 24))
        .map(({ el, box }) => `${el.className} ${box.width}x${box.height}`),
    );
    expect(small.filter((name) => !name.startsWith('bsp-ms-tick'))).toEqual([]);
    await page.getByTestId('my-space-pick').click();
    await expect(page.getByTestId('my-space-picker')).toBeVisible();
    await page.waitForTimeout(400);
    await check('the day picker');
    await page.keyboard.press('Escape');
    await page.getByTestId('my-space-add').click();
    await expect(page.getByTestId('my-space-item-dialog')).toBeVisible();
    await page.waitForTimeout(400);
    await check('the dialog');
  });
}
