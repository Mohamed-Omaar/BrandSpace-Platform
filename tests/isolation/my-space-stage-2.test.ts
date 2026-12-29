import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withWorkspace, withWorkspacePerson } from '@brandspace/database';
import {
  DEFAULT_SPACE_LAYOUT,
  PersonalHabitsService,
  PersonalProjectsService,
  PersonalSpaceService,
  openPersonalUndo,
  signPersonalUndo,
} from '@brandspace/collaboration';
import {
  appRoleClient,
  createIsolationFixtures,
  platformRoleClient,
  type IsolationFixtures,
} from './fixtures';

/**
 * MY SPACE, STAGE 2 (D-629) — PROJECTS, LINKS AND HABITS ARE THEIR OWNER'S ALONE.
 *
 * `PersonalProject` (`personal_project`), `PersonalProjectLink`
 * (`personal_project_link`), `PersonalHabit` (`personal_habit`) and
 * `PersonalHabitDay` (`personal_habit_day`), under D-628's rules and proven at
 * the database: nobody else in the workspace, no transaction without a person,
 * no other workspace and not the platform role can reach them; a task or a link
 * cannot point at a project that is not the same person's in the same
 * workspace; and nothing about them is audited.
 */

let app: PrismaClient;
let platform: PrismaClient;
let fixtures: IsolationFixtures;
let author: string;
let teammate: string;
let projectId: string;
let linkId: string;
let habitId: string;
let taskId: string;
let projectB: string;

type Db = Parameters<Parameters<typeof withWorkspacePerson>[2]>[0];
interface Services {
  readonly db: Db;
  readonly space: PersonalSpaceService;
  readonly projects: PersonalProjectsService;
  readonly habits: PersonalHabitsService;
}

/** Everything a person's page is given, as that person, at a time. */
const as = <T>(
  ownerUserId: string,
  fn: (own: Services) => Promise<T>,
  { workspaceId = fixtures.a.workspaceId, now }: { workspaceId?: string; now?: string } = {},
) =>
  withWorkspacePerson(
    workspaceId,
    ownerUserId,
    (db) => {
      const clock = now ? { clock: { now: () => new Date(now) } } : {};
      const options = { db, workspaceId, ownerUserId, ...clock };
      return fn({
        db,
        space: new PersonalSpaceService(options),
        projects: new PersonalProjectsService(options),
        habits: new PersonalHabitsService(options),
      });
    },
    { prisma: app },
  );
const inB = () => ({ workspaceId: fixtures.b.workspaceId });

async function person(roleKey: string, workspaceIds: readonly string[]): Promise<string> {
  const user = await platform.user.create({
    data: {
      email: `my-space-2-${roleKey}-${randomUUID()}@example.test`,
      name: `My Space ${roleKey}`,
      status: 'ACTIVE',
      locale: 'EN',
      timezone: 'UTC',
    },
  });
  const role = await platform.role.findFirstOrThrow({
    where: { key: roleKey, realm: 'WORKSPACE', workspaceId: null },
  });
  for (const workspaceId of workspaceIds) {
    await platform.membership.create({
      data: { workspaceId, userId: user.id, roleId: role.id, status: 'ACTIVE', brandScope: [] },
    });
  }
  return user.id;
}

const codeOf = (run: Promise<unknown>) =>
  run.then(
    () => null,
    (error: { code?: string; message?: string }) => [error.code, error.message],
  );
const INVALID = { code: 'VALIDATION_FAILED' };
const MISSING = { code: 'NOT_FOUND' };

beforeAll(async () => {
  app = appRoleClient();
  platform = platformRoleClient();
  fixtures = await createIsolationFixtures(app);
  const { a, b } = fixtures;
  author = await person('client_viewer', [a.workspaceId, b.workspaceId]);
  teammate = await person('designer', [a.workspaceId]);
  const made = await as(author, async ({ space, projects, habits }) => {
    const project = await projects.create({ name: 'Launch', goal: 'Ship it' });
    const linked = await projects.addLink(project.id, { name: 'Plan', url: 'example.com/plan' });
    const task = await space.create({ kind: 'TASK', title: 'Write it', projectId: project.id });
    const habit = await habits.create({ name: 'Read' });
    const today = new Date().toISOString().slice(0, 10);
    await habits.mark(habit.id, { date: today, done: true, timeZone: 'UTC' });
    return { project, link: linked.links[0]!, task, habit };
  });
  projectId = made.project.id;
  linkId = made.link.id;
  taskId = made.task.id;
  habitId = made.habit.id;
  projectB = (await as(author, ({ projects }) => projects.create({ name: 'In B' }), inB())).id;
  await as(author, ({ habits }) => habits.create({ name: 'In B' }), inB());
}, 60_000);

afterAll(async () => {
  await app?.$disconnect();
  await platform?.$disconnect();
});

const counts = async (db: Db) => [
  await db.personalProject.count(),
  await db.personalProjectLink.count(),
  await db.personalHabit.count(),
  await db.personalHabitDay.count(),
];

describe.each([
  ['a teammate', () => teammate],
  ['the workspace owner', () => fixtures.a.userId],
])('projects and habits — %s cannot see or touch another person’s', (_label, who) => {
  it('cannot read, list or count them (service and raw SQL)', async () => {
    const seen = await as(who(), async ({ db, projects, habits }) => ({
      counts: await counts(db),
      raw: await db.$queryRaw<Array<{ n: number }>>`
        SELECT ((SELECT count(*) FROM personal_project)
              + (SELECT count(*) FROM personal_project_link)
              + (SELECT count(*) FROM personal_habit)
              + (SELECT count(*) FROM personal_habit_day))::int AS n`,
      projects: await projects.list(),
      habits: await habits.list(),
      exported: await habits.exportAll(),
    }));
    expect(seen).toEqual({
      counts: [0, 0, 0, 0],
      raw: [{ n: 0 }],
      projects: [],
      habits: [],
      exported: [],
    });
  });

  it('cannot change or delete them', async () => {
    const changed = await as(who(), async ({ db }) => [
      (await db.personalProject.updateMany({ where: { id: projectId }, data: { name: 'x' } }))
        .count,
      (await db.personalProject.deleteMany({ where: { id: projectId } })).count,
      (await db.personalProjectLink.deleteMany({ where: { id: linkId } })).count,
      (await db.personalHabit.deleteMany({ where: { id: habitId } })).count,
      (await db.personalHabitDay.deleteMany({ where: { habitId } })).count,
      await db.$executeRaw`UPDATE personal_project SET name = 'x' WHERE id = ${projectId}::uuid`,
    ]);
    expect(changed).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('is told exactly what a real miss says, whatever it asks for', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const mark = { date: today, done: true, timeZone: 'UTC' };
    const link = { name: '', url: 'https://example.com' };
    const asks: readonly ((own: Services, id: string) => Promise<unknown>)[] = [
      ({ projects }, id) => projects.get(id),
      ({ projects }, id) => projects.update(id, { name: 'x' }),
      ({ projects }, id) => projects.remove(id),
      ({ projects }, id) => projects.addLink(id, link),
      ({ projects }, id) => projects.orderLinks(id, []),
      ({ projects }, id) => projects.updateLink(id, link),
      ({ projects }, id) => projects.removeLink(id),
      ({ habits }, id) => habits.get(id),
      ({ habits }, id) => habits.rename(id, 'x'),
      ({ habits }, id) => habits.mark(id, mark),
      ({ habits }, id) => habits.remove(id),
      ({ space }, id) => space.create({ kind: 'TASK', title: 'x', projectId: id }),
    ];
    for (const [index, ask] of asks.entries()) {
      const target = index < 5 || index === 11 ? projectId : index < 7 ? linkId : habitId;
      const theirs = await codeOf(as(who(), (own) => ask(own, target)));
      expect(theirs?.[0], `ask ${index}`).toBe('NOT_FOUND');
      expect(theirs).toEqual(await codeOf(as(who(), (own) => ask(own, randomUUID()))));
    }
    const kept = await as(author, ({ projects }) => projects.get(projectId));
    expect([kept.name, kept.links.length]).toEqual(['Launch', 1]);
  });

  it('cannot write one in the author’s name', async () => {
    const mine = { workspaceId: fixtures.a.workspaceId, ownerUserId: author };
    const localDate = new Date('2027-01-10T00:00:00.000Z');
    for (const write of [
      ({ db }: Services) => db.personalProject.create({ data: { ...mine, name: 'forged' } }),
      ({ db }: Services) =>
        db.personalProjectLink.create({
          data: { ...mine, projectId, url: 'https://example.com', position: 0 },
        }),
      ({ db }: Services) => db.personalHabit.create({ data: { ...mine, name: 'forged' } }),
      ({ db }: Services) => db.personalHabitDay.create({ data: { ...mine, habitId, localDate } }),
    ]) {
      await expect(as(who(), write as (own: Services) => Promise<unknown>)).rejects.toThrow(
        /row-level security/i,
      );
    }
  });
});

describe('projects and habits — outside the person’s own context', () => {
  it('the platform role has no privilege on any of the four tables', async () => {
    const denied = /permission denied/i;
    await expect(platform.personalProject.findMany({})).rejects.toThrow(denied);
    await expect(platform.personalProjectLink.count()).rejects.toThrow(denied);
    await expect(platform.personalHabit.findMany({})).rejects.toThrow(denied);
    await expect(platform.personalHabitDay.deleteMany({ where: { habitId } })).rejects.toThrow(
      denied,
    );
  });

  it('a transaction that set only the workspace sees nothing', async () => {
    expect(
      await withWorkspace(fixtures.a.workspaceId, (db) => counts(db as Db), { prisma: app }),
    ).toEqual([0, 0, 0, 0]);
  });

  it('the same person has separate ones in another workspace', async () => {
    expect((await as(author, ({ projects }) => projects.list(), inB())).map((p) => p.name)).toEqual(
      ['In B'],
    );
    await expect(as(author, ({ projects }) => projects.get(projectB))).rejects.toMatchObject(
      MISSING,
    );
  });
});

describe('the database refuses a task or a link that points at a project that is not its own', () => {
  /** The table's own answer, to a row no service made. */
  const write = (who: string, id: string, table: 'task' | 'link') =>
    as(who, async ({ db }) => {
      const mine = { workspaceId: fixtures.a.workspaceId, ownerUserId: who, projectId: id };
      if (table === 'task') {
        await db.personalItem.create({ data: { ...mine, kind: 'TASK', title: 'x' } });
      } else {
        await db.personalProjectLink.create({
          data: { ...mine, url: 'https://example.com', position: 9 },
        });
      }
    }).then(
      () => null,
      (error: Error) => error.message,
    );

  it('another person’s, and the same person’s in another workspace', async () => {
    for (const [table, rule] of [
      ['task', 'personal_item_project_fkey'],
      ['link', 'personal_project_link_project_fkey'],
    ] as const) {
      expect(await write(teammate, projectId, table)).toContain(rule);
      expect(await write(author, projectB, table)).toContain(rule);
    }
  });

  it('and an existing task cannot be moved into one', async () => {
    const own = await as(teammate, ({ space }) => space.create({ kind: 'TASK', title: 'Mine' }));
    await expect(
      as(teammate, ({ db }) =>
        db.personalItem.update({ where: { id: own.id }, data: { projectId } }),
      ),
    ).rejects.toThrow('personal_item_project_fkey');
    await expect(
      as(teammate, ({ space }) => space.update(own.id, { projectId })),
    ).rejects.toMatchObject(MISSING);
  });

  it('an event never has a project', async () => {
    const localDate = new Date('2027-01-10T00:00:00.000Z');
    await expect(
      as(author, ({ db }) =>
        db.personalItem.create({
          data: {
            workspaceId: fixtures.a.workspaceId,
            ownerUserId: author,
            kind: 'EVENT',
            title: 'x',
            localDate,
            projectId,
          },
        }),
      ),
    ).rejects.toThrow('personal_item_project_task_only');
  });

  it('only http and https links, and only known colours and real names', async () => {
    const mine = { workspaceId: fixtures.a.workspaceId, ownerUserId: author };
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'https://', 'https:// x', '']) {
      await expect(
        as(author, ({ db }) =>
          db.personalProjectLink.create({ data: { ...mine, projectId, url, position: 0 } }),
        ),
        url,
      ).rejects.toThrow('personal_project_link_url_web');
      await expect(
        as(author, ({ projects }) => projects.addLink(projectId, { url })),
        url,
      ).rejects.toMatchObject(INVALID);
    }
    for (const [data, rule] of [
      [{ name: ' \n' }, 'personal_project_name_length'],
      [{ name: 'x', colour: '#7935fe' }, 'personal_project_colour_known'],
      [{ name: 'x', goal: 'x'.repeat(501) }, 'personal_project_goal_length'],
    ] as const) {
      await expect(
        as(author, ({ db }) => db.personalProject.create({ data: { ...mine, ...data } })),
      ).rejects.toThrow(rule);
      await expect(as(author, ({ projects }) => projects.create(data))).rejects.toMatchObject(
        INVALID,
      );
    }
    await expect(
      as(author, ({ projects }) => projects.create({ name: 'x', goalDate: '2027-02-30' })),
    ).rejects.toMatchObject(INVALID);
  });
});

describe('a project', () => {
  it('its links are kept in the person’s own order', async () => {
    const names = await as(author, async ({ projects }) => {
      const { id } = await projects.create({ name: 'Ordered' });
      for (const name of ['a', 'b', 'c']) {
        await projects.addLink(id, { name, url: `https://${name}.example` });
      }
      const { links } = await projects.get(id);
      const [a, b, c] = links.map((link) => link.id);
      // One not named goes last; one that is not there is ignored.
      const ordered = await projects.orderLinks(id, [c, randomUUID(), a]);
      const back = await projects.removeLink(a!);
      const without = await projects.get(id);
      const restored = await projects.restoreLink(back);
      const again = await projects.restoreLink(back);
      expect(b).toBeTruthy();
      return [ordered, without, restored, again].map((p) => p.links.map((link) => link.name));
    });
    expect(names).toEqual([
      ['c', 'a', 'b'],
      ['c', 'b'],
      ['c', 'a', 'b'],
      ['c', 'a', 'b'],
    ]);
  });

  it('deleting it keeps its tasks and clears only their project; Undo brings it back whole', async () => {
    const { a } = fixtures;
    const made = await as(author, async ({ projects, space }) => {
      const project = await projects.create({
        name: 'Undo me',
        goal: 'g',
        goalDate: '2027-05-01',
        colour: 'green',
      });
      await projects.addLink(project.id, { name: 'One', url: 'https://one.example' });
      await projects.addLink(project.id, { name: 'Two', url: 'https://two.example' });
      const task = (title: string) => space.create({ kind: 'TASK', title, projectId: project.id });
      return {
        project: await projects.get(project.id),
        stays: await task('Stays'),
        moves: await task('Moves on'),
        goes: await task('Goes'),
      };
    });
    const was = await as(author, ({ projects }) => projects.remove(made.project.id));

    const after = await as(author, ({ db }) =>
      db.personalItem.findUniqueOrThrow({ where: { id: made.stays.id } }),
    );
    expect(after).toMatchObject({
      projectId: null,
      workspaceId: a.workspaceId,
      ownerUserId: author,
      title: 'Stays',
    });

    // Since then one task joined another project, and one was deleted.
    await as(author, async ({ space }) => {
      await space.update(made.moves.id, { projectId });
      await space.remove(made.goes.id);
    });
    const back = await as(author, ({ projects }) => projects.restore(was));
    expect(back.project).toEqual(made.project);
    expect(back.taskIds).toEqual([made.stays.id]);
    expect((await as(author, ({ space }) => space.get(made.moves.id))).projectId).toBe(projectId);
    // Undone twice is undone once.
    expect(await as(author, ({ projects }) => projects.restore(was))).toEqual(back);
  });

  it('a deleted task comes back in its project, or in none if that has gone', async () => {
    const task = { kind: 'TASK', title: 'Back again', projectId };
    const back = await as(author, ({ space }) => space.restore(task, true));
    expect([back.projectId, back.doneAt !== null]).toEqual([projectId, true]);
    const alone = await as(author, ({ space }) =>
      space.restore({ ...task, projectId: randomUUID() }, false),
    );
    expect([alone.projectId, alone.doneAt]).toEqual([null, null]);
  });

  it('every one of its tasks is read, however old, so its progress is a true count', async () => {
    const read = await as(author, async ({ space }) => {
      const old = await space.create({
        kind: 'TASK',
        title: 'Long done',
        date: '2020-01-01',
        projectId,
      });
      await space.setDone(old.id, true);
      const items = await space.items({ from: '2027-01-01', to: '2027-01-31' });
      return { old: old.id, items };
    });
    const mine = read.items.filter((item) => item.projectId === projectId).map((item) => item.id);
    expect(mine).toEqual(expect.arrayContaining([read.old, taskId]));
    expect(new Set(mine).size).toBe(mine.length);
  });
});

describe('a habit is marked only on the last seven days of the person’s own calendar', () => {
  // 2027-03-10 02:30 in UTC: the 9th in New York, the 10th in Cairo.
  const now = '2027-03-10T02:30:00.000Z';
  const mark = (date: unknown, timeZone: unknown, at = now) =>
    as(author, ({ habits }) => habits.mark(habitId, { date, timeZone, done: true }), { now: at });

  it.each([
    ['Africa/Cairo', '2027-03-10', '2027-03-04', '2027-03-11', '2027-03-03'],
    ['America/New_York', '2027-03-09', '2027-03-03', '2027-03-10', '2027-03-02'],
    ['UTC', '2027-03-10', '2027-03-04', '2027-03-11', '2027-03-03'],
  ])('%s: today and six days back, not tomorrow and not a seventh', async (...row) => {
    const [zone, today, oldest, tomorrow, tooOld] = row;
    expect((await mark(today, zone)).days).toContain(today);
    expect((await mark(oldest, zone)).days).toContain(oldest);
    await expect(mark(tomorrow, zone)).rejects.toMatchObject(INVALID);
    await expect(mark(tooOld, zone)).rejects.toMatchObject(INVALID);
  });

  it('at the two ends of the world, where it is another day', async () => {
    // 11:30 in UTC: 01:30 on the 11th in Kiritimati (+14), 23:30 on the 9th on Baker Island (-12).
    const noon = '2027-03-10T11:30:00.000Z';
    await expect(mark('2027-03-11', 'Pacific/Kiritimati', noon)).resolves.toBeTruthy();
    await expect(mark('2027-03-12', 'Pacific/Kiritimati', noon)).rejects.toMatchObject(INVALID);
    await expect(mark('2027-03-04', 'Pacific/Kiritimati', noon)).rejects.toMatchObject(INVALID);
    const behind = await mark('2027-03-03', 'Etc/GMT+12', noon);
    expect(behind.days).toContain('2027-03-03');
    await expect(mark('2027-03-10', 'Etc/GMT+12', noon)).rejects.toMatchObject(INVALID);
  });

  it('nor on a day far away, one that does not exist, or in no zone', async () => {
    for (const date of ['1999-01-01', '2100-01-01', '2027-02-30', 'today', '', null]) {
      await expect(mark(date, 'UTC'), String(date)).rejects.toMatchObject(INVALID);
    }
    for (const zone of ['Mars/Olympus', '', null, undefined]) {
      await expect(mark('2027-03-10', zone), String(zone)).rejects.toMatchObject(INVALID);
    }
  });

  it('unmarking keeps to the same days, and marking twice is marking once', async () => {
    await mark('2027-03-10', 'UTC');
    await mark('2027-03-10', 'UTC');
    const undone = (date: string) =>
      as(author, ({ habits }) => habits.mark(habitId, { date, timeZone: 'UTC', done: false }), {
        now,
      });
    expect((await undone('2027-03-10')).days).not.toContain('2027-03-10');
    await expect(undone('2027-03-03')).rejects.toMatchObject(INVALID);
  });
});

describe('a habit’s history', () => {
  const now = '2027-03-10T12:00:00.000Z';
  const day = (ago: number) =>
    new Date(Date.parse(now) - ago * 86_400_000).toISOString().slice(0, 10);

  it('counts the days in a row before the ones the page is given', async () => {
    const view = await as(
      author,
      async ({ db, habits }) => {
        const { id } = await habits.create({ name: 'Long' });
        // 40 days in a row up to today, a gap, and an older run.
        const agos = [...Array(40).keys(), 41, 42, 43];
        await db.personalHabitDay.createMany({
          data: agos.map((ago) => ({
            workspaceId: fixtures.a.workspaceId,
            ownerUserId: author,
            habitId: id,
            localDate: new Date(`${day(ago)}T00:00:00.000Z`),
          })),
        });
        return habits.get(id);
      },
      { now },
    );
    expect([view.since, view.days.length, view.before]).toEqual([day(7), 8, 32]);
  });

  it('Undo of a delete brings back every day it had, and only those', async () => {
    const key = 'k'.repeat(40);
    const scope = { workspaceId: fixtures.a.workspaceId, ownerUserId: author };
    const old = ['2024-02-29', '2025-01-01', day(1)];
    const made = await as(author, async ({ db, habits }) => {
      const habit = await habits.create({ name: 'Swim' });
      await db.personalHabitDay.createMany({
        data: old.map((date) => ({
          ...scope,
          habitId: habit.id,
          localDate: new Date(`${date}T00:00:00.000Z`),
        })),
      });
      return habit;
    });
    const was = await as(author, ({ habits }) => habits.remove(made.id));
    expect(was.days).toEqual(old);
    expect(
      await as(author, ({ db }) => db.personalHabitDay.count({ where: { habitId: made.id } })),
    ).toBe(0);

    const receipt = signPersonalUndo(key, scope, new Date(now), 'habit', was);
    const signed = openPersonalUndo(key, scope, new Date(now), 'habit', receipt)!;
    await as(author, ({ habits }) => habits.restore(signed));
    await as(author, ({ habits }) => habits.restore(signed));
    const back = (await as(author, ({ habits }) => habits.exportAll())).filter(
      (habit) => habit.name === 'Swim',
    );
    expect(back.map((habit) => habit.days)).toEqual([old]);
    expect(back[0]?.createdAt).toEqual(made.createdAt);
    // The same receipt in anyone else's hands is nothing.
    const theirs = { ...scope, ownerUserId: teammate };
    expect(openPersonalUndo(key, theirs, new Date(now), 'habit', receipt)).toBeNull();
  });
});

describe('the saved layout', () => {
  it('keeps the first form beside the new one, and upgrades a row stage 1 wrote', async () => {
    const hidden = { ...DEFAULT_SPACE_LAYOUT, hidden: ['focus', 'notes'] };
    await as(author, ({ space }) => space.saveLayout(hidden));
    const row = await as(author, ({ db }) => db.personalSpaceLayout.findFirstOrThrow({}));
    const stored = row.layout as Record<string, unknown>;
    expect([stored['version'], stored['hidden'], (stored['wide'] as unknown[]).length]).toEqual([
      1,
      ['notes'],
      3,
    ]);
    expect(await as(author, ({ space }) => space.layout())).toEqual(hidden);

    // Stage 1 saves over it, as during a deploy: its three are kept, with ours below.
    const { v2: _v2, v3: _v3, ...first } = stored;
    await as(author, ({ db }) =>
      db.personalSpaceLayout.updateMany({ data: { layout: first as never } }),
    );
    const read = await as(author, ({ space }) => space.layout());
    expect(read).toMatchObject({ version: 3, hidden: ['notes'] });
    expect(read!.wide).toHaveLength(8);

    // Stage 2 saves over it (D-631): its six as it left them, Today and Reminders below.
    const { v3: _whole, ...second } = stored;
    await as(author, ({ db }) =>
      db.personalSpaceLayout.updateMany({ data: { layout: second as never } }),
    );
    const upgraded = await as(author, ({ space }) => space.layout());
    expect(upgraded!.hidden).toEqual(hidden.hidden);
    expect(upgraded!.wide).toHaveLength(8);

    // A page still open from stage 1 saves its form: the newer ones stay as they were.
    await as(author, ({ space }) => space.saveLayout(hidden));
    await as(author, ({ space }) => space.saveLayout({ ...first, hidden: [] }));
    expect((await as(author, ({ space }) => space.layout()))!.hidden).toEqual(['focus']);
  });
});

describe('projects and habits — no trace, and gone with the account', () => {
  it('writes no audit event for anything a person does there', async () => {
    const audited = () =>
      platform.auditEvent.count({ where: { workspaceId: fixtures.a.workspaceId } });
    const before = await audited();
    await as(author, async ({ projects, habits }) => {
      const project = await projects.create({ name: 'Quiet' });
      const { links } = await projects.addLink(project.id, { url: 'https://quiet.example' });
      await projects.restoreLink(await projects.removeLink(links[0]!.id));
      await projects.update(project.id, { colour: 'red' });
      await projects.restore(await projects.remove(project.id));
      const habit = await habits.create({ name: 'Quiet' });
      await habits.rename(habit.id, 'Quieter');
      await habits.restore(await habits.remove(habit.id));
    });
    expect(await audited()).toBe(before);
  });

  it('deleting the person removes them in every workspace', async () => {
    const left = async () => [
      ...(await as(author, ({ db }) => counts(db))),
      ...(await as(author, ({ db }) => counts(db), inB())),
    ];
    const before = await left();
    expect(before.slice(0, 4).every((n) => n > 0) && before[4]! > 0 && before[6]! > 0).toBe(true);
    await platform.membership.deleteMany({ where: { userId: author } });
    await platform.user.delete({ where: { id: author } });
    expect(await left()).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
