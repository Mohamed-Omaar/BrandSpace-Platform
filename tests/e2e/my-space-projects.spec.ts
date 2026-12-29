import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { withWorkspacePerson } from '@brandspace/database';
import { DASHBOARD_BASE_URL } from './apps';
import { addTask, open, widget } from './my-space-page';
import { E2E_CREDENTIALS_FILE, type E2eAdminCredentials } from './env';
import { inlineEndOverhang } from './overflow';
import { enter, ownWorkspace, type OwnWorkspace } from './own-workspace';
import { withPlatformPrisma } from './platform-prisma';

/**
 * MY SPACE, STAGE 2 (D-629), in a browser: projects with their links and tasks,
 * habits and their streaks, and the focus timer.
 *
 * The person is in New York and the workspace in Riyadh: a habit's days are the
 * person's own.
 */
test.use({ timezoneId: 'America/New_York' });

const dayFromNow = (count: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(
    new Date(Date.now() + count * 86_400_000),
  );

async function start(page: Page, name: string, locale = 'en'): Promise<OwnWorkspace> {
  const own = await ownWorkspace(`${name}-${randomUUID().slice(0, 4)}`, {
    timezone: 'Asia/Riyadh',
  });
  await enter(page, own.slug, locale);
  await open(page, locale);
  return own;
}

/** A row as the release before this one left it: only the person's own role may write it. */
async function writeLayout(own: OwnWorkspace, layout: object): Promise<void> {
  const adapter = new PrismaPg({ connectionString: process.env['DATABASE_URL'] });
  const prisma = new PrismaClient({ adapter });
  const mine = { workspaceId: own.workspaceId, ownerUserId: own.ownerId };
  await withWorkspacePerson(
    own.workspaceId,
    own.ownerId,
    (db) => db.personalSpaceLayout.create({ data: { ...mine, layout } }),
    { prisma },
  );
  await prisma.$disconnect();
}

const dialog = (page: Page) => page.getByTestId('my-space-project-dialog');

async function addProject(
  page: Page,
  name: string,
  more: { goal?: string; date?: string; colour?: string } = {},
): Promise<void> {
  await page.getByTestId('my-space-add-project').click();
  await page.getByTestId('my-space-project-name').fill(name);
  if (more.goal) await page.getByTestId('my-space-project-goal-text').fill(more.goal);
  if (more.date) await page.getByTestId('my-space-project-date').fill(more.date);
  if (more.colour) await page.getByTestId(`my-space-colour-${more.colour}`).check();
  await page.getByTestId('my-space-project-save').click();
  await expect(page.getByTestId('my-space-project-edit')).toBeVisible();
}

async function addLink(page: Page, url: string, name = ''): Promise<void> {
  await page.getByTestId('my-space-add-link').click();
  await page.getByTestId('my-space-link-url').fill(url);
  await page.getByTestId('my-space-link-name').fill(name);
  await page.getByTestId('my-space-link-save').click();
  await expect(page.getByTestId('my-space-add-link')).toBeVisible();
}

for (const locale of ['en', 'ar'] as const) {
  test(`${locale}: a project, its goal date, its links and its tasks`, async ({ page }) => {
    test.setTimeout(120_000);
    await start(page, `folder-${locale}`, locale);
    const goalDay = dayFromNow(1);
    await addProject(page, 'Spring launch', {
      goal: 'Open the shop online',
      date: goalDay,
      colour: 'green',
    });
    await expect(page.getByTestId('my-space-project-goal')).toHaveText('Open the shop online');

    // A link is a web address and nothing else; a bare one is taken as https.
    await page.getByTestId('my-space-add-link').click();
    await page.getByTestId('my-space-link-url').fill('javascript:alert(1)');
    await page.getByTestId('my-space-link-save').click();
    await expect(page.locator('#my-space-link-bad')).toBeVisible();
    await expect(page.getByTestId('my-space-link-url')).toBeFocused();
    await page.getByTestId('my-space-link-url').fill('plan.example/brief');
    await page.getByTestId('my-space-link-name').fill('Brief');
    await page.getByTestId('my-space-link-save').click();
    const links = page.getByTestId('my-space-links');
    const brief = links.getByRole('link', { name: 'Brief' });
    await expect(brief).toHaveAttribute('href', 'https://plan.example/brief');
    await expect(brief).toHaveAttribute('rel', 'noopener noreferrer');
    await addLink(page, 'https://shop.example/');
    await addLink(page, 'https://third.example/', 'Third');
    const names = () => links.locator('.bsp-ms-row-t');
    await expect(names()).toHaveText(['Brief', 'shop.example', 'Third']);

    // Reordered with the keyboard, which keeps its place; twice in a row.
    const third = links.locator('li').filter({ hasText: 'Third' });
    await third.locator('[data-testid^="my-space-link-up-"]').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(names()).toHaveText(['Third', 'Brief', 'shop.example']);
    await expect(third.locator('[data-testid^="my-space-link-up-"]')).toBeFocused();

    // Renamed, deleted, and undone from inside the dialog with the keyboard.
    await third.locator('[data-testid^="my-space-link-edit-"]').click();
    await page.getByTestId('my-space-link-name').fill('First');
    await page.getByTestId('my-space-link-save').click();
    await expect(names()).toHaveText(['First', 'Brief', 'shop.example']);
    await links
      .locator('li')
      .filter({ hasText: 'Brief' })
      .locator('[data-testid^="my-space-link-delete-"]')
      .click();
    await expect(names()).toHaveText(['First', 'shop.example']);
    await expect(page.getByTestId('my-space-project-undo')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(names()).toHaveText(['First', 'Brief', 'shop.example']);

    // Its tasks: made in it, ticked in it.
    for (const title of ['Pick the photos', 'Write the page']) {
      await page.getByTestId('my-space-project-add-task').click();
      await expect(page.getByTestId('my-space-item-project')).not.toHaveValue('');
      await page.getByTestId('my-space-item-title').fill(title);
      await page.getByTestId('my-space-item-save').click();
      await expect(page.getByTestId('my-space-item-dialog')).toHaveCount(0);
    }
    const tasks = dialog(page).getByTestId('my-space-project-tasks');
    await expect(tasks.locator('li')).toHaveCount(2);
    await tasks.getByRole('checkbox').first().check();
    // One Escape closes the form on top; the next closes the project.
    await tasks.getByText('Write the page').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('my-space-item-dialog')).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);

    const folder = page.getByTestId('my-space-projects').getByRole('button');
    await expect(folder).toHaveAttribute('data-colour', 'green');
    await expect(folder).toContainText(
      locale === 'ar' ? 'المهام التي تمت: 1 من 2' : 'Tasks done: 1 of 2',
    );
    await expect(folder).toContainText(locale === 'ar' ? 'الروابط: 3' : 'Links: 3');

    // It is all there after a reload, and the goal date stands on its day.
    await open(page, locale);
    await page.getByTestId('my-space-next').click();
    const goal = page.getByTestId('my-space-any-time').locator('[data-kind="project"]');
    await expect(goal).toHaveText(
      locale === 'ar' ? 'هدف مشروع: Spring launch' : 'Project goal: Spring launch',
    );
    await goal.click();
    await expect(names()).toHaveText(['First', 'Brief', 'shop.example']);
  });
}

test('deleting a project keeps its tasks, and Undo puts everything back', async ({ page }) => {
  test.setTimeout(90_000);
  const own = await start(page, 'undo');
  await addProject(page, 'Moving house');
  await addLink(page, 'https://van.example/', 'Van');
  await page.keyboard.press('Escape');
  await addTask(page, 'Pack the books');
  const row = page.getByTestId('my-space-tasks').locator('li').filter({ hasText: 'Pack' });

  // Joined to the project from the checklist, by its form.
  await row.getByText('Pack the books').click();
  await page.getByTestId('my-space-item-project').selectOption({ label: 'Moving house' });
  await page.getByTestId('my-space-item-save').click();
  await expect(row).toContainText('Moving house');

  const folder = page.getByTestId('my-space-projects').getByRole('button');
  await folder.click();
  await page.getByTestId('my-space-project-delete').click();
  await expect(page.getByTestId('my-space-projects-empty')).toBeVisible();
  await expect(row).toBeVisible();
  await expect(row).not.toContainText('Moving house');
  await page.getByTestId('my-space-undo').click();
  await expect(row).toContainText('Moving house');
  await open(page);
  await expect(row).toContainText('Moving house');
  await expect(folder).toContainText('Links: 1');

  // A task deleted inside the open project is undone inside it, too.
  await folder.click();
  await dialog(page).getByText('Pack the books').click();
  await page.getByTestId('my-space-item-delete').click();
  await expect(dialog(page).getByTestId('my-space-project-tasks')).toHaveCount(0);
  await page.getByTestId('my-space-project-undo').click();
  await expect(dialog(page).getByTestId('my-space-project-tasks')).toContainText('Pack the books');

  // The download holds it all.
  await page.keyboard.press('Escape');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('my-space-download').click(),
  ]);
  const data = JSON.parse(await readFile(await file.path(), 'utf8')) as {
    version: number;
    projects: { id: string; name: string; links: unknown[] }[];
    items: { title: string; projectId: string | null }[];
    habits: unknown[];
  };
  expect(data.version).toBe(2);
  expect(data.projects).toMatchObject([
    { name: 'Moving house', links: [{ name: 'Van', url: 'https://van.example/' }] },
  ]);
  expect(data.items[0]?.projectId).toBe(data.projects[0]?.id);
  expect(data.habits).toEqual([]);
  expect(
    await withPlatformPrisma((prisma) =>
      prisma.auditEvent.count({
        where: { workspaceId: own.workspaceId, action: { contains: 'personal' } },
      }),
    ),
  ).toBe(0);
});

test('a project closed while it is being saved stays closed, and is there', async ({ page }) => {
  await start(page, 'close');
  await page.getByTestId('my-space-add-project').click();
  await page.getByTestId('my-space-project-name').fill('Quick one');
  await page.getByTestId('my-space-project-save').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('my-space-projects')).toContainText('Quick one');
  await expect(dialog(page)).toHaveCount(0);
});

test('a habit: the last seven days on the person’s own calendar, its streak, and Undo', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await start(page, 'habit');
  await page.getByTestId('my-space-add-habit').click();
  await page.getByTestId('my-space-habit-name').fill('Read ten pages');
  await page.keyboard.press('Enter');
  const habit = page.getByTestId('my-space-habits').locator('li');
  await expect(habit).toContainText('Read ten pages');
  const streak = habit.getByTestId('my-space-streak');
  const day = (ago: number) => habit.getByTestId(`my-space-mark-${dayFromNow(-ago)}`);
  await expect(habit.locator('[data-testid^="my-space-mark-"]')).toHaveCount(7);
  await expect(day(0)).toHaveAttribute('data-today', '');
  await expect(streak).toHaveText('Days in a row: 0');

  // Yesterday and the day before count while today is not marked yet.
  await day(2).click();
  await day(1).click();
  await expect(streak).toHaveText('Days in a row: 2');
  await day(0).focus();
  await page.keyboard.press('Space');
  await expect(streak).toHaveText('Days in a row: 3');
  await day(1).click();
  await expect(streak).toHaveText('Days in a row: 1');
  await day(1).click();
  await day(6).click();
  await expect(day(6)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('my-space-error')).toHaveCount(0);
  await page.waitForLoadState('networkidle');

  await open(page);
  await expect(streak).toHaveText('Days in a row: 3');
  await expect(day(6)).toHaveAttribute('aria-pressed', 'true');

  await habit.getByRole('button', { name: 'Read ten pages' }).click();
  await page.getByTestId('my-space-habit-name').fill('Read a chapter');
  await page.getByTestId('my-space-habit-save').click();
  await expect(habit).toContainText('Read a chapter');

  await habit.getByRole('button', { name: 'Read a chapter' }).click();
  await page.getByTestId('my-space-habit-delete').click();
  await expect(page.getByTestId('my-space-habits-empty')).toBeVisible();
  await page.getByTestId('my-space-undo').click();
  await expect(streak).toHaveText('Days in a row: 3');
  await expect(day(6)).toHaveAttribute('aria-pressed', 'true');
});

test('the focus timer: right after a reload, in the tab’s title, and one person’s only', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile === true, 'the desktop run covers it');
  test.setTimeout(120_000);
  await page.clock.install();
  await start(page, 'focus');
  const time = page.getByTestId('my-space-focus-time');
  const phase = page.getByTestId('my-space-focus-phase');
  const button = page.getByTestId('my-space-focus-start');
  const title = await page.title();
  await expect(time).toHaveText('25:00');

  await button.click();
  await page.clock.runFor(61_000);
  await expect(time).toHaveText(/^23:5\d$/);
  await expect(page).toHaveTitle(/^23:5\d · Focus$/);

  // Hiding the widget stops nothing.
  await page.getByTestId('my-space-options-focus').click();
  await page.getByTestId('my-space-focus-hide').click();
  await page.clock.runFor(60_000);
  await expect(page).toHaveTitle(/^22:5\d · Focus$/);
  await page.getByTestId('my-space-widgets').click();
  await page.getByTestId('my-space-show-focus').click();
  await page.clock.runFor(1_000);

  // A reload, and time that passed with no page there.
  await page.clock.fastForward(10 * 60_000);
  await open(page);
  await page.clock.runFor(1_000);
  await expect(time).toHaveText(/^12:\d\d$/);

  // Leaving the page gives the title back, and the timer goes on.
  await page.getByTestId('nav-notes').first().click();
  await expect(page).toHaveURL(/\/en\/notes/);
  await expect(page).toHaveTitle(title);
  await open(page);
  await page.clock.runFor(1_000);
  await expect(page).toHaveTitle(/ · Focus$/);

  // Paused: the title is back, and the time stands still.
  await button.click();
  await expect(page).toHaveTitle(title);
  const stopped = (await time.textContent()) ?? '';
  await page.clock.runFor(90_000);
  await expect(time).toHaveText(stopped);

  // It ends: the break is ready, says so on the page, and waits.
  await button.click();
  await page.clock.fastForward(13 * 60_000);
  await expect(page.getByTestId('my-space-focus-over')).toBeVisible();
  await expect(phase).toHaveText('Break');
  await expect(time).toHaveText('05:00');
  await expect(page).toHaveTitle(title);
  await page.clock.runFor(60_000);
  await expect(time).toHaveText('05:00');
  await button.click();
  await page.clock.runFor(2_000);
  await expect(page).toHaveTitle(/^04:5\d · Break$/);

  // Someone else signs in to the same browser: a timer of their own, at the start.
  const kept = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.includes('my-space-focus')),
  );
  expect(kept).toHaveLength(1);
  await page.context().clearCookies();
  const { customer } = JSON.parse(
    await readFile(E2E_CREDENTIALS_FILE, 'utf8'),
  ) as E2eAdminCredentials;
  await page.goto(`${DASHBOARD_BASE_URL}/en/sign-in`);
  await page.fill('#email', customer.viewerEmail);
  await page.fill('#password', customer.viewerPassword);
  await page.getByTestId('signin-submit').click();
  await page.getByTestId(`choose-workspace-${customer.workspaceSlug}`).click();
  await page.waitForURL(/\/en\/overview$/);
  await open(page);
  await page.clock.runFor(1_000);
  await expect(time).toHaveText('25:00');
  await expect(phase).toHaveText('Focus');
  await expect(page).toHaveTitle(title);

  await button.click();
  await page.clock.runFor(5_000);
  await page.getByTestId('my-space-focus-reset').click();
  await expect(time).toHaveText('25:00');
  await expect(page).toHaveTitle(title);
});

for (const locale of ['en', 'ar'] as const) {
  test(`${locale}: the new widgets are accessible, big enough and never past the edge`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await start(page, `axe2-${locale}`, locale);
    await addProject(page, 'A folder with quite a long name that goes on for a while', {
      goal: 'A goal',
      date: dayFromNow(0),
      colour: 'yellow',
    });
    await addLink(page, 'https://a-long-name-for-a-site.example/with/a/long/path', 'A link');
    const check = async (label: string) => {
      await page.waitForTimeout(400);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
        label,
      ).toEqual([]);
      const overhang = await inlineEndOverhang(page);
      expect(overhang.px, `${label}: ${overhang.offender}`).toBeLessThanOrEqual(1);
    };
    const small = (root: string) =>
      page.locator(root).evaluate((element) =>
        Array.from(element.querySelectorAll('button, a'))
          .map((el) => ({ el, box: el.getBoundingClientRect() }))
          .filter(({ box }) => box.width > 0 && (box.width < 24 || box.height < 24))
          .map(({ el, box }) => `${el.className} ${box.width}x${box.height}`),
      );
    await check('an open project');
    expect(await small('[data-testid="my-space-project-dialog"]')).toEqual([]);
    await page.getByTestId('my-space-project-edit').click();
    await check('its form');
    await page.keyboard.press('Escape');
    for (const colour of ['purple', 'blue', 'red', 'grey', 'green']) {
      await addProject(page, colour, { goal: 'A goal', date: dayFromNow(3), colour });
      await page.keyboard.press('Escape');
    }
    await page.getByTestId('my-space-add-habit').click();
    await page.getByTestId('my-space-habit-name').fill('Walk');
    await check('a new habit');
    await page.getByTestId('my-space-habit-save').click();
    await page.getByTestId(`my-space-mark-${dayFromNow(-1)}`).click();
    await check('the page');
    expect(await small('[data-testid="my-space-grid"]')).toEqual([]);

    if ((page.viewportSize()?.width ?? 0) < 768) {
      // One column: every widget at the start edge, one above another.
      const boxes = await page
        .locator('[data-widget]')
        .evaluateAll((all) => all.map((el) => el.getAttribute('data-box') ?? ''));
      expect(boxes).toHaveLength(8);
      expect(boxes.every((box) => /^0,\d+,1,\d+$/.test(box))).toBe(true);
    }
  });
}

test('a layout saved by stage 1 keeps its places, and the new widgets stand below', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile === true, 'the desktop run covers it');
  const own = await start(page, 'upgrade');
  const box = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });
  const stack = [box('day', 0, 0, 1, 9), box('tasks', 0, 9, 1, 9), box('notes', 0, 18, 1, 9)];
  await writeLayout(own, {
    version: 1,
    hidden: ['notes'],
    narrow: stack,
    wide: [box('day', 0, 9, 12, 8), box('tasks', 7, 0, 5, 9), box('notes', 0, 17, 7, 9)],
    medium: [box('day', 0, 0, 6, 8), box('tasks', 0, 8, 3, 9), box('notes', 3, 8, 3, 9)],
  });
  await open(page);
  await expect(widget(page, 'tasks')).toHaveAttribute('data-box', '7,0,5,9');
  await expect(widget(page, 'day')).toHaveAttribute('data-box', '0,9,12,8');
  await expect(widget(page, 'notes')).toHaveCount(0);
  for (const id of ['today', 'reminders', 'projects', 'habits', 'focus']) {
    const at = (await widget(page, id).getAttribute('data-box')) ?? '';
    expect(Number(at.split(',')[1]), id).toBeGreaterThanOrEqual(17);
  }
});
