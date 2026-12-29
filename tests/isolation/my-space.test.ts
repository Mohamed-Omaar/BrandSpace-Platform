import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withWorkspace, withWorkspacePerson } from '@brandspace/database';
import {
  DEFAULT_SPACE_LAYOUT,
  PersonalNotesService,
  PersonalSpaceService,
} from '@brandspace/collaboration';
import { ContentCalendarService } from '@brandspace/content';
import {
  appRoleClient,
  createIsolationFixtures,
  platformRoleClient,
  type IsolationFixtures,
} from './fixtures';

/**
 * MY SPACE (D-628) — A PERSON'S TASKS, EVENTS AND LAYOUT ARE THEIRS ALONE.
 *
 * `PersonalItem` (`personal_item`) and `PersonalSpaceLayout`
 * (`personal_space_layout`), under D-609's rules, proven at the database and
 * not only through the service: nobody else in the workspace, no transaction
 * without a person, no other workspace and not the platform role can read,
 * count, write, change or delete them; and nothing about them is audited.
 */

let app: PrismaClient;
let platform: PrismaClient;
let fixtures: IsolationFixtures;
let author: string;
let teammate: string;
let admin: string;
let itemId: string;
let itemB: string;

type Db = Parameters<Parameters<typeof withWorkspacePerson>[2]>[0];

const as = <T>(userId: string, fn: (db: Db) => Promise<T>, workspaceId = fixtures.a.workspaceId) =>
  withWorkspacePerson(workspaceId, userId, fn, { prisma: app });

const space = <T>(
  ownerUserId: string,
  fn: (service: PersonalSpaceService) => Promise<T>,
  workspaceId = fixtures.a.workspaceId,
) =>
  as(
    ownerUserId,
    (db) => fn(new PersonalSpaceService({ db, workspaceId, ownerUserId })),
    workspaceId,
  );

async function join(workspaceId: string, userId: string, roleKey: string): Promise<void> {
  const role = await platform.role.findFirstOrThrow({
    where: { key: roleKey, realm: 'WORKSPACE', workspaceId: null },
  });
  await platform.membership.create({
    data: { workspaceId, userId, roleId: role.id, status: 'ACTIVE', brandScope: [] },
  });
}

async function person(roleKey: string): Promise<string> {
  const user = await platform.user.create({
    data: {
      email: `my-space-${roleKey}-${randomUUID()}@example.test`,
      name: `My Space ${roleKey}`,
      status: 'ACTIVE',
      locale: 'EN',
      timezone: 'UTC',
    },
  });
  await join(fixtures.a.workspaceId, user.id, roleKey);
  return user.id;
}

const task = (title: string, more: Record<string, unknown> = {}) => ({
  kind: 'TASK',
  title,
  ...more,
});

beforeAll(async () => {
  app = appRoleClient();
  platform = platformRoleClient();
  fixtures = await createIsolationFixtures(app);
  author = await person('client_viewer');
  teammate = await person('designer');
  admin = await person('workspace_admin');
  itemId = (await space(author, (s) => s.create(task('Private plan', { date: '2027-01-10' })))).id;
  await space(author, (s) => s.saveLayout(DEFAULT_SPACE_LAYOUT));
  await join(fixtures.b.workspaceId, author, 'copywriter');
  itemB = (await space(author, (s) => s.create(task('Plan in B')), fixtures.b.workspaceId)).id;
}, 60_000);

afterAll(async () => {
  await app?.$disconnect();
  await platform?.$disconnect();
});

describe.each([
  ['a teammate', () => teammate],
  ['the workspace admin', () => admin],
  ['the workspace owner', () => fixtures.a.userId],
])('My Space — %s cannot see or touch another person’s', (_label, who) => {
  it('cannot read, list or count them (service and raw SQL)', async () => {
    const seen = await as(who(), async (db) => ({
      byId: await db.personalItem.findUnique({ where: { id: itemId } }),
      items: await db.personalItem.count(),
      layouts: await db.personalSpaceLayout.count(),
      raw: await db.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM personal_item`,
      rawLayouts: await db.$queryRaw<
        Array<{ n: bigint }>
      >`SELECT count(*) AS n FROM personal_space_layout`,
    }));
    expect(seen).toMatchObject({ byId: null, items: 0, layouts: 0 });
    expect(Number(seen.raw[0]?.n)).toBe(0);
    expect(Number(seen.rawLayouts[0]?.n)).toBe(0);
    expect(await space(who(), (s) => s.exportItems())).toEqual([]);
    expect(await space(who(), (s) => s.layout())).toBeNull();
  });

  it('cannot change or delete them, and is told exactly what a real miss says', async () => {
    const changed = await as(who(), async (db) => ({
      update: (await db.personalItem.updateMany({ where: { id: itemId }, data: { title: 'x' } }))
        .count,
      remove: (await db.personalItem.deleteMany({ where: { id: itemId } })).count,
      layout: (await db.personalSpaceLayout.deleteMany({ where: { ownerUserId: author } })).count,
      raw: await db.$executeRaw`UPDATE personal_item SET title = 'x' WHERE id = ${itemId}::uuid`,
    }));
    expect(changed).toEqual({ update: 0, remove: 0, layout: 0, raw: 0 });

    const refusal = (id: string) =>
      space(who(), (s) => s.update(id, { title: 'x' })).then(
        () => null,
        (error: { code?: string; message?: string }) => [error.code, error.message],
      );
    const theirs = await refusal(itemId);
    expect(theirs?.[0]).toBe('NOT_FOUND');
    expect(theirs).toEqual(await refusal(randomUUID()));
    await expect(space(who(), (s) => s.remove(itemId))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await space(author, (s) => s.get(itemId))).title).toBe('Private plan');
  });

  it('cannot write one in the author’s name', async () => {
    await expect(
      as(who(), (db) =>
        db.personalItem.create({
          data: {
            workspaceId: fixtures.a.workspaceId,
            ownerUserId: author,
            kind: 'TASK',
            title: 'forged',
          },
        }),
      ),
    ).rejects.toThrow();
    await expect(
      as(who(), (db) =>
        db.personalSpaceLayout.create({
          data: { workspaceId: fixtures.a.workspaceId, ownerUserId: author, layout: {} },
        }),
      ),
    ).rejects.toThrow();
  });
});

describe('My Space — outside the person’s own context', () => {
  it('the platform role has no privilege on either table', async () => {
    const denied = /permission denied/i;
    await expect(platform.personalItem.findMany({})).rejects.toThrow(denied);
    await expect(platform.personalItem.count()).rejects.toThrow(denied);
    await expect(platform.personalItem.deleteMany({ where: { id: itemId } })).rejects.toThrow(
      denied,
    );
    await expect(platform.personalSpaceLayout.findMany({})).rejects.toThrow(denied);
    await expect(platform.$executeRaw`UPDATE personal_item SET title = 'x'`).rejects.toThrow(
      denied,
    );
  });

  it('a transaction that set only the workspace sees nothing', async () => {
    const seen = await withWorkspace(
      fixtures.a.workspaceId,
      async (db) => [await db.personalItem.count(), await db.personalSpaceLayout.count()],
      { prisma: app },
    );
    expect(seen).toEqual([0, 0]);
  });

  it('the same person in another workspace has a separate space, and cannot move an item over', async () => {
    const inA = await space(author, (s) => s.exportItems());
    expect(inA.map((item) => item.id)).toEqual([itemId]);
    await expect(space(author, (s) => s.get(itemB))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await space(author, (s) => s.layout(), fixtures.b.workspaceId)).toBeNull();
    await expect(
      as(
        author,
        (db) =>
          db.personalItem.update({
            where: { id: itemB },
            data: { workspaceId: fixtures.a.workspaceId },
          }),
        fixtures.b.workspaceId,
      ),
    ).rejects.toThrow();
  });
});

describe('My Space — what may be stored', () => {
  /** What the database itself says to a row the service never made. */
  const store = (data: Record<string, unknown>) =>
    as(author, (db) =>
      db.personalItem.create({
        data: {
          workspaceId: fixtures.a.workspaceId,
          ownerUserId: author,
          kind: 'TASK',
          title: 'ok',
          ...data,
        } as never,
      }),
    ).then(
      () => null,
      (error: Error) => error.message,
    );

  it('a title made only of spaces, tabs or line breaks is refused by the database and the service', async () => {
    for (const title of ['', ' ', '\t', '\n', '\r\n', ' \t\n\r ', '\n\n\n']) {
      expect(await store({ title }), JSON.stringify(title)).toContain('personal_item_title_length');
      await expect(
        space(author, (s) => s.create(task(title))),
        JSON.stringify(title),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    expect(await store({ title: 'x'.repeat(201) })).toContain('personal_item_title_length');
  });

  it('the database refuses a row whose shape makes no sense', async () => {
    const day = new Date('2027-01-10T00:00:00.000Z');
    for (const [data, rule] of [
      [{ kind: 'HABIT' }, 'personal_item_kind_known'],
      [{ startMinute: 60 }, 'personal_item_time_needs_date'],
      [{ localDate: day, startMinute: 1440 }, 'personal_item_start_range'],
      [{ kind: 'EVENT' }, 'personal_item_event_shape'],
      [{ kind: 'EVENT', localDate: day, startMinute: 60 }, 'personal_item_event_shape'],
      [{ kind: 'EVENT', localDate: day, important: true }, 'personal_item_event_shape'],
      [{ localDate: day, durationMinutes: 30 }, 'personal_item_task_shape'],
      [
        { kind: 'EVENT', localDate: day, startMinute: 0, durationMinutes: 1 },
        'personal_item_duration_range',
      ],
    ] as const) {
      expect(await store(data), JSON.stringify(data)).toContain(rule);
    }
  });

  it('the service refuses bad dates, times and layouts, and gives a timed event a length', async () => {
    for (const bad of [
      task('x', { date: '2027-02-30' }),
      task('x', { date: 'tomorrow' }),
      task('x', { startMinute: 60 }),
      task('x', { date: '2027-01-10', startMinute: 12.5 }),
      { kind: 'EVENT', title: 'x' },
      { kind: 'HABIT', title: 'x' },
    ]) {
      await expect(space(author, (s) => s.create(bad))).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
      });
    }
    await expect(
      space(author, (s) => s.saveLayout({ ...DEFAULT_SPACE_LAYOUT, wide: [] })),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const event = await space(author, (s) =>
      s.create({ kind: 'EVENT', title: 'Standup', date: '2027-01-10', startMinute: 540 }),
    );
    expect(event.durationMinutes).toBe(60);
    await expect(space(author, (s) => s.setDone(event.id, true))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await space(author, (s) => s.remove(event.id));
  });

  it('reads one window of days, every open task, and what was done', async () => {
    const made = await space(author, async (s) => ({
      later: await s.create(task('No date')),
      far: await s.create({ kind: 'EVENT', title: 'Far away', date: '2028-01-01' }),
      done: await s.setDone((await s.create(task('Done one'))).id, true),
    }));
    const ids = await space(author, async (s) =>
      (await s.items({ from: '2027-01-01', to: '2027-01-31' })).map((item) => item.id),
    );
    expect(ids).toEqual(expect.arrayContaining([itemId, made.later.id, made.done.id]));
    expect(ids).not.toContain(made.far.id);
    expect(new Set(ids).size).toBe(ids.length);
    await expect(
      space(author, (s) => s.items({ from: '2027-01-01', to: '2029-01-01' })),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    // A patch changes what it names and nothing else.
    const moved = await space(author, (s) => s.update(itemId, { startMinute: 600 }));
    expect(moved).toMatchObject({ title: 'Private plan', date: '2027-01-10', startMinute: 600 });
  });
});

describe('My Space — reminders in a range of time', () => {
  it('returns the author’s own reminders in it, named by their notes, and nobody else’s', async () => {
    const at = new Date(Date.now() + 5 * 86_400_000);
    const make = (owner: string, title: string) =>
      as(owner, async (db) => {
        const notes = new PersonalNotesService({
          db,
          workspaceId: fixtures.a.workspaceId,
          ownerUserId: owner,
        });
        const note = await notes.create({ title });
        await notes.setReminder(note.id, { remindAt: at, timeZone: 'Africa/Cairo' });
        return note.id;
      });
    const mine = await make(author, 'Mine');
    await make(teammate, 'Theirs');
    const between = (start: number, end: number) =>
      as(author, (db) =>
        new PersonalNotesService({
          db,
          workspaceId: fixtures.a.workspaceId,
          ownerUserId: author,
        }).remindersBetween(new Date(at.getTime() + start), new Date(at.getTime() + end)),
      );
    expect(await between(0, 1)).toEqual([
      {
        noteId: mine,
        title: 'Mine',
        remindAt: at,
        timeZone: 'Africa/Cairo',
        state: 'PENDING',
        repeat: null,
      },
    ]);
    expect(await between(1, 60_000)).toEqual([]);
    expect(await between(-60_000, 0)).toEqual([]);
  });
});

describe('My Space — the workspace’s proposed posts keep to the member’s brand scope', () => {
  it('lists a brand in scope, and nothing from a brand outside it or another workspace', async () => {
    const other = await platform.brand.create({
      data: {
        workspaceId: fixtures.a.workspaceId,
        name: 'Second brand',
        slug: `second-${randomUUID().slice(0, 8)}`,
      },
    });
    const propose = (workspaceId: string, brandId: string, userId: string, title: string) =>
      platform.contentItem.create({
        data: {
          workspaceId,
          brandId,
          title,
          contentType: 'POST',
          primaryLocale: 'EN',
          status: 'DRAFT',
          createdByUserId: userId,
          proposedLocalTime: '2027-01-10T09:30',
          publishChoice: 'PICK',
        } as never,
      });
    const { a, b } = fixtures;
    await propose(a.workspaceId, a.brandId, a.userId, 'In scope');
    await propose(a.workspaceId, other.id, a.userId, 'Out of scope');
    await propose(b.workspaceId, b.brandId, b.userId, 'Other workspace');
    const read = (brandScope: readonly string[]) =>
      withWorkspace(
        a.workspaceId,
        async (db) =>
          (
            await new ContentCalendarService({
              db,
              workspaceId: a.workspaceId,
              timezone: 'UTC',
            } as never).listProposed({
              from: '2027-01-10T00:00',
              to: '2027-01-10T23:59',
              brandScope,
            })
          )
            .map((item) => item.title)
            .sort(),
        { prisma: app },
      );
    expect(await read([a.brandId])).toEqual(['In scope']);
    expect(await read([])).toEqual(['In scope', 'Out of scope']);
  });
});

describe('My Space — no trace, and gone with the account', () => {
  it('writes no audit event for anything a person does there', async () => {
    const audited = () =>
      platform.auditEvent.count({ where: { workspaceId: fixtures.a.workspaceId } });
    const before = await audited();
    await space(author, async (s) => {
      const made = await s.create(task('Quiet'));
      await s.setDone(made.id, true);
      await s.update(made.id, { important: true });
      await s.saveLayout({ ...DEFAULT_SPACE_LAYOUT, hidden: ['notes'] });
      await s.remove(made.id);
    });
    expect(await audited()).toBe(before);
    expect(
      await platform.auditEvent.count({
        where: { workspaceId: fixtures.a.workspaceId, actorId: author },
      }),
    ).toBe(0);
  });

  it('deleting the person removes their items and layouts in every workspace', async () => {
    const count = async () => {
      const [inA, inB] = [
        await as(author, (db) => db.personalItem.count()),
        await as(author, (db) => db.personalItem.count(), fixtures.b.workspaceId),
      ];
      return [inA, inB, await as(author, (db) => db.personalSpaceLayout.count())];
    };
    expect((await count()).every((n) => n > 0)).toBe(true);
    await platform.membership.deleteMany({ where: { userId: author } });
    await platform.user.delete({ where: { id: author } });
    expect(await count()).toEqual([0, 0, 0]);
  });
});

describe('My Space — the reminders not done yet (D-631)', () => {
  const notesOf = <T>(owner: string, fn: (service: PersonalNotesService) => Promise<T>) =>
    as(owner, (db) =>
      fn(
        new PersonalNotesService({
          db,
          workspaceId: fixtures.a.workspaceId,
          ownerUserId: owner,
        }),
      ),
    );
  const remind = (owner: string, title: string, remindAt: Date) =>
    notesOf(owner, async (s) => {
      const note = await s.create({ title });
      await s.setReminder(note.id, { remindAt, timeZone: 'Asia/Riyadh' });
      return note.id;
    });

  it('are the person’s own, whatever their month, soonest first', async () => {
    const owner = await person('designer');
    const far = new Date(Date.now() + 200 * 86_400_000);
    const near = new Date(Date.now() + 86_400_000);
    const later = await remind(owner, 'Far', far);
    const sooner = await remind(owner, 'Near', near);
    const done = await remind(owner, 'Done', near);
    const theirs = await remind(teammate, 'Not theirs to see', near);
    await notesOf(owner, (s) => s.markDone(done));

    const open = await notesOf(owner, (s) => s.openReminders());
    expect(open.map((entry) => [entry.noteId, entry.title])).toEqual([
      [sooner, 'Near'],
      [later, 'Far'],
    ]);

    // Nobody else can undo it, and is told what a real miss says.
    for (const who of [teammate, admin, fixtures.a.userId]) {
      await expect(notesOf(who, (s) => s.undoDone(done, near))).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      expect((await notesOf(who, (s) => s.openReminders())).map((r) => r.noteId)).not.toContain(
        sooner,
      );
    }
    await expect(notesOf(owner, (s) => s.undoDone(theirs, near))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    // Undone once, at the time it had; not again, and not at another time.
    await expect(notesOf(owner, (s) => s.undoDone(done, far))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await notesOf(owner, (s) => s.undoDone(done, near));
    expect((await notesOf(owner, (s) => s.get(done))).reminder?.state).toBe('PENDING');
    await expect(notesOf(owner, (s) => s.undoDone(done, near))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
