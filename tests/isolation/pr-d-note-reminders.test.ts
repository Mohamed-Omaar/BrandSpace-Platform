import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EmailMessageInput } from '@brandspace/auth';
import { withWorkspace, withWorkspacePerson } from '@brandspace/database';
import { PersonalNotesService } from '@brandspace/collaboration';
import { setNoteReminderEmail } from '@brandspace/notifications';
import { sendDueNoteReminders } from '../../apps/api/src/note-reminders';
import {
  appRoleClient,
  createIsolationFixtures,
  platformRoleClient,
  type IsolationFixtures,
} from './fixtures';

/**
 * PR D (D-609), owner condition 1 — WHAT A DUE REMINDER SENDS, AND TO WHOM.
 *
 * The sweep (`sendDueNoteReminders`, run by the API's scheduler) finds due
 * `PersonalNoteReminder` rows with the platform role and:
 *
 *   - writes ONE in-app `note.reminder` notification, to the owner only, with
 *     no note text in the row — just the link to the note;
 *   - sends an email ONLY when the owner switched "Email me my note reminders"
 *     on, with generic text and a link: no title, no body;
 *   - claims each reminder once (PENDING → SENT), so a second pass sends
 *     nothing; a snoozed reminder notifies again at its new time.
 */

let app: PrismaClient;
let platform: PrismaClient;
let fixtures: IsolationFixtures;
let author: string;
let teammate: string;
const TITLE = 'Secret launch plan';
const BODY = 'The body must never leave the product.';

const clockAt = (date: Date) => ({ now: () => date });

class RecordingEmail {
  readonly sent: Array<{ message: EmailMessageInput; workspaceId: string }> = [];
  async send(message: EmailMessageInput, workspaceId: string): Promise<void> {
    this.sent.push({ message, workspaceId });
  }
}

async function person(roleKey: string): Promise<string> {
  const user = await platform.user.create({
    data: {
      email: `pr-d-rem-${roleKey}-${randomUUID()}@example.test`,
      name: `Reminder ${roleKey}`,
      status: 'ACTIVE',
      locale: 'AR',
      timezone: 'Asia/Riyadh',
    },
  });
  const role = await platform.role.findFirstOrThrow({
    where: { key: roleKey, realm: 'WORKSPACE', workspaceId: null },
  });
  await platform.membership.create({
    data: {
      workspaceId: fixtures.a.workspaceId,
      userId: user.id,
      roleId: role.id,
      status: 'ACTIVE',
      brandScope: [],
    },
  });
  return user.id;
}

/** A note with a reminder, then made due by moving its time into the past. */
async function dueNote(): Promise<{ noteId: string; due: Date }> {
  const noteId = await withWorkspacePerson(
    fixtures.a.workspaceId,
    author,
    async (db) => {
      const s = new PersonalNotesService({
        db,
        workspaceId: fixtures.a.workspaceId,
        ownerUserId: author,
      });
      const note = await s.create({ title: TITLE, body: BODY });
      await s.setReminder(note.id, {
        remindAt: new Date(Date.now() + 60_000),
        timeZone: 'Asia/Riyadh',
      });
      return note.id;
    },
    { prisma: app },
  );
  const due = new Date(Date.now() - 1_000);
  await platform.personalNoteReminder.updateMany({ where: { noteId }, data: { remindAt: due } });
  return { noteId, due };
}

const notificationsFor = (userId: string, noteId: string) =>
  withWorkspace(
    fixtures.a.workspaceId,
    (db) =>
      db.notification.findMany({
        where: { userId, templateKey: 'note.reminder', resourceId: noteId },
      }),
    { prisma: app },
  );

beforeAll(async () => {
  app = appRoleClient();
  platform = platformRoleClient();
  fixtures = await createIsolationFixtures(app);
  author = await person('copywriter');
  teammate = await person('workspace_admin');
}, 60_000);

afterAll(async () => {
  await app?.$disconnect();
  await platform?.$disconnect();
});

describe('PR D — a due note reminder', () => {
  it('notifies the owner only, in-app, with no note text; no email unless they opted in', async () => {
    const { noteId } = await dueNote();
    const email = new RecordingEmail();
    const sent = await sendDueNoteReminders(
      {
        platform: platform as never,
        tenant: app,
        clock: clockAt(new Date()),
        email,
        dashboardBaseUrl: 'https://dashboard.example.test',
      },
      50,
    );
    expect(sent).toBeGreaterThanOrEqual(1);

    const mine = await notificationsFor(author, noteId);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.linkPath).toBe(`/notes?note=${noteId}`);
    expect(mine[0]?.resourceType).toBe('PersonalNote');
    const stored = JSON.stringify(mine[0]);
    expect(stored).not.toContain(TITLE);
    expect(stored).not.toContain(BODY);
    expect(await notificationsFor(teammate, noteId)).toHaveLength(0);
    expect(await notificationsFor(fixtures.a.userId, noteId)).toHaveLength(0);

    // Not opted in: no email.
    expect(email.sent).toHaveLength(0);
    const reminder = await platform.personalNoteReminder.findFirstOrThrow({ where: { noteId } });
    expect(reminder.state).toBe('SENT');
    expect(reminder.emailSentAt).toBeNull();
  });

  it('a second pass sends nothing more', async () => {
    const { noteId } = await dueNote();
    const run = () =>
      sendDueNoteReminders(
        {
          platform: platform as never,
          tenant: app,
          clock: clockAt(new Date()),
          email: null,
          dashboardBaseUrl: undefined,
        },
        50,
      );
    await run();
    await run();
    expect(await notificationsFor(author, noteId)).toHaveLength(1);
  });

  it('with the email switched on: one generic email to the owner — no title, no body', async () => {
    await withWorkspace(
      fixtures.a.workspaceId,
      (db) => setNoteReminderEmail(db, fixtures.a.workspaceId, author, true),
      { prisma: app },
    );
    try {
      const { noteId } = await dueNote();
      const email = new RecordingEmail();
      await sendDueNoteReminders(
        {
          platform: platform as never,
          tenant: app,
          clock: clockAt(new Date()),
          email,
          dashboardBaseUrl: 'https://dashboard.example.test',
        },
        50,
      );
      const forThis = email.sent.filter((e) => e.message.link?.includes(noteId));
      expect(forThis).toHaveLength(1);
      const owner = await platform.user.findUniqueOrThrow({ where: { id: author } });
      expect(forThis[0]?.message).toEqual({
        to: owner.email,
        templateKey: 'note.reminder',
        locale: 'AR',
        link: `https://dashboard.example.test/ar/notes?note=${noteId}`,
      });
      const wire = JSON.stringify(forThis[0]);
      expect(wire).not.toContain(TITLE);
      expect(wire).not.toContain(BODY);
      const reminder = await platform.personalNoteReminder.findFirstOrThrow({ where: { noteId } });
      expect(reminder.emailSentAt).not.toBeNull();
    } finally {
      await withWorkspace(
        fixtures.a.workspaceId,
        (db) => setNoteReminderEmail(db, fixtures.a.workspaceId, author, false),
        { prisma: app },
      );
    }
  });

  it('a snoozed reminder notifies again at its new time', async () => {
    const { noteId } = await dueNote();
    const run = (at: Date) =>
      sendDueNoteReminders(
        {
          platform: platform as never,
          tenant: app,
          clock: clockAt(at),
          email: null,
          dashboardBaseUrl: undefined,
        },
        50,
      );
    await run(new Date());
    const later = new Date(Date.now() + 5_000);
    await withWorkspacePerson(
      fixtures.a.workspaceId,
      author,
      (db) =>
        new PersonalNotesService({
          db,
          workspaceId: fixtures.a.workspaceId,
          ownerUserId: author,
        }).snooze(noteId, later),
      { prisma: app },
    );
    await run(new Date(Date.now() + 10_000));
    expect(await notificationsFor(author, noteId)).toHaveLength(2);
  });

  it('a reminder marked done is never sent', async () => {
    const { noteId } = await dueNote();
    await platform.personalNoteReminder.updateMany({
      where: { noteId },
      data: { state: 'DONE', doneAt: new Date() },
    });
    await sendDueNoteReminders(
      {
        platform: platform as never,
        tenant: app,
        clock: clockAt(new Date()),
        email: null,
        dashboardBaseUrl: undefined,
      },
      50,
    );
    expect(await notificationsFor(author, noteId)).toHaveLength(0);
  });

  it('D-631 — undoing done never sends one that went out again, and sends one that had not', async () => {
    const mine = <T>(fn: (service: PersonalNotesService) => Promise<T>) =>
      withWorkspacePerson(
        fixtures.a.workspaceId,
        author,
        (db) =>
          fn(
            new PersonalNotesService({
              db,
              workspaceId: fixtures.a.workspaceId,
              ownerUserId: author,
            }),
          ),
        { prisma: app },
      );
    const run = () =>
      sendDueNoteReminders(
        {
          platform: platform as never,
          tenant: app,
          clock: clockAt(new Date()),
          email: null,
          dashboardBaseUrl: undefined,
        },
        50,
      );
    const state = async (noteId: string) =>
      (await platform.personalNoteReminder.findFirstOrThrow({ where: { noteId } })).state;

    const out = await dueNote();
    await run();
    await mine((s) => s.markDone(out.noteId));
    await mine((s) => s.undoDone(out.noteId, out.due));
    expect(await state(out.noteId)).toBe('SENT');

    const waiting = await dueNote();
    await mine((s) => s.markDone(waiting.noteId));
    await run();
    expect(await notificationsFor(author, waiting.noteId)).toHaveLength(0);
    await mine((s) => s.undoDone(waiting.noteId, waiting.due));
    expect(await state(waiting.noteId)).toBe('PENDING');
    await run();
    await run();
    expect(await notificationsFor(author, waiting.noteId)).toHaveLength(1);
    expect(await notificationsFor(author, out.noteId)).toHaveLength(1);
  });
});

/**
 * D-632 — ONE THAT REPEATS. A fixed clock far ahead, so each time is exact. The
 * pass is given that clock, and only this file's rows are due then.
 */
describe('D-632 — a reminder that repeats', () => {
  const ZONE = 'Asia/Riyadh'; // UTC+3, so nine o'clock there is 06:00Z.
  const nine = (day: string) => new Date(`${day}T06:00:00.000Z`);
  const at = <T>(now: Date, fn: (service: PersonalNotesService) => Promise<T>) =>
    withWorkspacePerson(
      fixtures.a.workspaceId,
      author,
      (db) =>
        fn(
          new PersonalNotesService({
            db,
            workspaceId: fixtures.a.workspaceId,
            ownerUserId: author,
            clock: clockAt(now),
          }),
        ),
      { prisma: app },
    );
  const sweep = (now: Date, email: RecordingEmail | null = null) =>
    sendDueNoteReminders(
      {
        platform: platform as never,
        tenant: app,
        clock: clockAt(now),
        email,
        dashboardBaseUrl: 'https://dashboard.example.test',
      },
      500,
    );
  const row = (noteId: string) =>
    platform.personalNoteReminder.findFirstOrThrow({ where: { noteId } });
  const sentTimes = async (noteId: string) => (await notificationsFor(author, noteId)).length;
  const before = new Date('2031-01-01T00:00:00.000Z');

  /** Every day at nine from 10 January 2031, unless told otherwise. */
  const repeating = (repeat: 'DAILY' | 'WEEKLY' | 'MONTHLY' = 'DAILY', day = '2031-01-10') =>
    at(before, async (s) => {
      const note = await s.create({ title: TITLE, body: BODY });
      await s.setReminder(note.id, { remindAt: nine(day), timeZone: ZONE, repeat });
      return note.id;
    });

  it('comes each time, and once each time', async () => {
    const id = await repeating();
    expect(await row(id)).toMatchObject({
      repeat: 'DAILY',
      repeatMinute: 540,
      remindAt: nine('2031-01-10'),
      nextAt: nine('2031-01-11'),
    });
    await sweep(nine('2031-01-10'));
    await sweep(nine('2031-01-10'));
    expect(await sentTimes(id)).toBe(1);
    expect(await row(id)).toMatchObject({ state: 'SENT', nextAt: nine('2031-01-11') });
    // Not ticked, and the next still comes.
    await sweep(nine('2031-01-11'));
    expect(await sentTimes(id)).toBe(2);
    expect(await row(id)).toMatchObject({
      state: 'SENT',
      remindAt: nine('2031-01-11'),
      nextAt: nine('2031-01-12'),
    });
  });

  it('two passes at the same moment send one', async () => {
    const id = await repeating();
    await Promise.all([1, 2, 3].map(() => sweep(nine('2031-01-10'))));
    expect(await sentTimes(id)).toBe(1);
    await Promise.all([1, 2, 3].map(() => sweep(nine('2031-01-11'))));
    expect(await sentTimes(id)).toBe(2);
  });

  it('after days of silence it is sent once, and the next is in the future', async () => {
    const never = await repeating();
    const once = await repeating();
    await platform.personalNoteReminder.updateMany({
      where: { noteId: never },
      data: { nextAt: nine('2031-01-11') },
    });
    const back = new Date('2031-01-20T12:00:00.000Z');
    await sweep(back);
    await sweep(back);
    await sweep(new Date(back.getTime() + 60_000));
    for (const id of [never, once]) {
      expect(await sentTimes(id)).toBe(1);
      expect(await row(id)).toMatchObject({
        remindAt: nine('2031-01-20'),
        nextAt: nine('2031-01-21'),
        state: 'SENT',
      });
    }
  });

  it('each time has its own email, when emails are on', async () => {
    const setEmail = (on: boolean) =>
      withWorkspace(
        fixtures.a.workspaceId,
        (db) => setNoteReminderEmail(db, fixtures.a.workspaceId, author, on),
        { prisma: app },
      );
    await setEmail(true);
    try {
      const id = await repeating();
      const email = new RecordingEmail();
      const mine = () => email.sent.filter((e) => e.message.link?.includes(id)).length;
      await sweep(nine('2031-01-10'), email);
      await sweep(nine('2031-01-10'), email);
      expect(mine()).toBe(1);
      await sweep(nine('2031-01-15'), email);
      expect(mine()).toBe(2);
    } finally {
      await setEmail(false);
    }
  });

  it('Done finishes this time only, and Undo never sends it again', async () => {
    const id = await repeating();
    await sweep(nine('2031-01-10'));
    const noon = new Date('2031-01-10T09:00:00.000Z');
    expect(await at(noon, (s) => s.markDone(id, nine('2031-01-10')))).toBe(true);
    expect(await row(id)).toMatchObject({ state: 'DONE', nextAt: nine('2031-01-11') });
    await at(noon, (s) => s.undoDone(id, nine('2031-01-10')));
    expect((await row(id)).state).toBe('SENT');
    await sweep(noon);
    expect(await sentTimes(id)).toBe(1);

    await at(noon, (s) => s.markDone(id, nine('2031-01-10')));
    await sweep(nine('2031-01-11'));
    expect(await sentTimes(id)).toBe(2);
    // A tick or an Undo from a page opened yesterday does not touch today's.
    expect(await at(noon, (s) => s.markDone(id, nine('2031-01-10')))).toBe(false);
    await expect(at(noon, (s) => s.undoDone(id, nine('2031-01-10')))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await row(id)).state).toBe('SENT');
  });

  it('ticked before it comes, it does not come; the one after does', async () => {
    const id = await repeating();
    await sweep(nine('2031-01-10'));
    const evening = new Date('2031-01-10T18:00:00.000Z');
    await at(evening, (s) => s.markDone(id, nine('2031-01-10')));
    // The next one is the one on show now.
    expect(await at(evening, (s) => s.markDone(id, nine('2031-01-11')))).toBe(true);
    await sweep(nine('2031-01-11'));
    expect(await sentTimes(id)).toBe(1);
    await sweep(nine('2031-01-12'));
    expect(await sentTimes(id)).toBe(2);

    // Undone in time, it comes, once.
    await at(evening, (s) => s.markDone(id, nine('2031-01-13')));
    await at(evening, (s) => s.undoDone(id, nine('2031-01-13')));
    await sweep(nine('2031-01-13'));
    await sweep(nine('2031-01-13'));
    expect(await sentTimes(id)).toBe(3);
    expect((await row(id)).nextAt).toEqual(nine('2031-01-14'));
  });

  it('snoozed past its next time, it comes then, once', async () => {
    const id = await repeating();
    await sweep(nine('2031-01-10'));
    const later = new Date('2031-01-11T07:00:00.000Z'); // an hour after the next
    await at(nine('2031-01-10'), (s) => s.snooze(id, later));
    expect(await row(id)).toMatchObject({ remindAt: later, nextAt: nine('2031-01-11') });
    await sweep(nine('2031-01-11'));
    await sweep(later);
    await sweep(new Date('2031-01-11T20:00:00.000Z'));
    expect(await sentTimes(id)).toBe(2);
    expect((await row(id)).snoozeCount).toBe(0);

    // Snoozed within its own day, that one and the next are two.
    const soon = new Date('2031-01-11T21:00:00.000Z');
    await at(later, (s) => s.snooze(id, soon));
    await sweep(soon);
    expect(await sentTimes(id)).toBe(3);
    await sweep(nine('2031-01-12'));
    expect(await sentTimes(id)).toBe(4);
  });

  it('both due at once, after silence, is one', async () => {
    const id = await repeating();
    await sweep(nine('2031-01-10'));
    await at(nine('2031-01-10'), (s) => s.snooze(id, new Date('2031-01-10T08:00:00.000Z')));
    await sweep(new Date('2031-01-14T12:00:00.000Z'));
    await sweep(new Date('2031-01-14T12:01:00.000Z'));
    expect(await sentTimes(id)).toBe(2);
    expect((await row(id)).nextAt).toEqual(nine('2031-01-15'));
  });

  it('a new day, time or zone works its next time out again', async () => {
    const id = await repeating('MONTHLY', '2031-01-31');
    expect((await row(id)).nextAt).toEqual(nine('2031-02-28'));
    const set = (remindAt: string, timeZone = ZONE, more = {}) =>
      at(before, (s) => s.setReminder(id, { remindAt: new Date(remindAt), timeZone, ...more }));

    // Another hour on February's last day: still the 31st of every month.
    await set('2031-02-28T12:00:00.000Z');
    expect(await row(id)).toMatchObject({
      repeat: 'MONTHLY',
      repeatDate: new Date('2031-01-31T00:00:00.000Z'),
      repeatMinute: 900,
      nextAt: new Date('2031-03-31T12:00:00.000Z'),
    });
    // Another day: it begins again there.
    await set('2031-02-15T12:00:00.000Z');
    expect((await row(id)).nextAt).toEqual(new Date('2031-03-15T12:00:00.000Z'));
    // Another zone: nine in New York is 14:00Z in winter and 13:00Z in summer.
    await set('2031-02-15T14:00:00.000Z', 'America/New_York');
    expect(await row(id)).toMatchObject({
      repeatMinute: 540,
      nextAt: new Date('2031-03-15T13:00:00.000Z'),
    });
    // Another kind.
    await set('2031-02-15T14:00:00.000Z', 'America/New_York', { repeat: 'WEEKLY' });
    expect((await row(id)).nextAt).toEqual(new Date('2031-02-22T14:00:00.000Z'));
  });

  it('a time the clock skips keeps the hour that was typed', async () => {
    const id = await repeating();
    // 02:30 on 9 March 2031 does not exist in New York: it is 03:30 that day.
    await at(before, (s) =>
      s.setReminder(id, {
        remindAt: new Date('2031-03-09T07:30:00.000Z'),
        timeZone: 'America/New_York',
        local: '2031-03-09T02:30',
        repeat: 'DAILY',
      }),
    );
    expect(await row(id)).toMatchObject({
      repeatMinute: 150,
      nextAt: new Date('2031-03-10T06:30:00.000Z'),
    });
  });

  it('turning repeat off clears all four, and nothing more comes', async () => {
    const id = await repeating();
    await at(before, (s) =>
      s.setReminder(id, { remindAt: nine('2031-01-10'), timeZone: ZONE, repeat: null }),
    );
    expect(await row(id)).toMatchObject({
      repeat: null,
      repeatDate: null,
      repeatMinute: null,
      nextAt: null,
    });
    await sweep(nine('2031-01-10'));
    await sweep(nine('2031-01-12'));
    expect(await sentTimes(id)).toBe(1);
  });

  it('a kind there is not is refused, and a done one is still among those to come', async () => {
    await expect(repeating('YEARLY' as never)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const id = await repeating();
    await at(before, (s) => s.markDone(id));
    const open = await at(before, (s) => s.openReminders());
    expect(open.find((one) => one.noteId === id)?.repeat).toEqual({
      repeat: 'DAILY',
      date: '2031-01-10',
      minute: 540,
      nextAt: nine('2031-01-11'),
    });
  });
});
