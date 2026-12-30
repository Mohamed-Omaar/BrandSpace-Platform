import type { TenantScopedClient } from '@brandspace/database';
import { AppError, systemClock, type Clock } from '@brandspace/shared';
import {
  REPEATS,
  nextRepeat,
  repeatsOn,
  type Repeat,
  type RepeatSeries,
} from '@brandspace/shared/repeat';
import { formatLocalTime, parseLocalTime } from '@brandspace/shared/timezone';
import { dayOf, dayText } from './personal-values';

/**
 * PR D (D-609) — A PERSON'S OWN NOTES, AND THEIR REMINDERS.
 *
 * PRIVATE TO THE PERSON WHO WROTE THEM, in one workspace. Two layers, as every
 * tenant read in this product has:
 *
 *   1. Every query here names BOTH the workspace and the owner in its WHERE.
 *   2. The database refuses the rest on its own: `personal_note` and
 *      `personal_note_reminder` are readable only when `app.workspace_id` AND
 *      `app.user_id` match the row (`withWorkspacePerson`), and the platform
 *      role holds no privilege on `personal_note` at all.
 *
 * The `db` handed in MUST come from `withWorkspacePerson(workspaceId,
 * ownerUserId, …)` with the same two ids, both from the signed-in session.
 *
 * NO AUDIT EVENT FOR A NOTE'S TEXT (owner decision, PR D): an audit row would
 * let a workspace admin see that, when and how often a person writes notes,
 * which is exactly what "private" rules out.
 */

export const PERSONAL_NOTE_TITLE_MAX = 200;
export const PERSONAL_NOTE_BODY_MAX = 20_000;
/** A list never returns more than this; search narrows it. */
export const PERSONAL_NOTE_LIST_MAX = 200;

export type ReminderState = 'PENDING' | 'SENT' | 'DONE';

/** A reminder that repeats (D-632): its series, and the next time after `remindAt`. */
export interface PersonalReminderRepeat extends RepeatSeries {
  readonly nextAt: Date;
}

export interface PersonalReminderInput {
  readonly remindAt: Date;
  readonly timeZone: string;
  /** `YYYY-MM-DDTHH:mm` as typed, when it was typed: a time the clock skips keeps its own hour. */
  readonly local?: string;
  /** Null turns repeating off; left out, it stays as it is. A whole series is for Undo. */
  readonly repeat?: Repeat | RepeatSeries | null;
}

export interface PersonalNoteReminderView {
  readonly id: string;
  readonly remindAt: Date;
  readonly timeZone: string;
  readonly state: ReminderState;
  readonly snoozeCount: number;
  readonly repeat: PersonalReminderRepeat | null;
}

export interface PersonalNoteView {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly pinnedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly reminder: PersonalNoteReminderView | null;
}

/** One reminder on My Space's day (D-628), named by its note. */
export interface PersonalReminderEntry {
  readonly noteId: string;
  readonly title: string;
  readonly remindAt: Date;
  readonly timeZone: string;
  readonly state: ReminderState;
  readonly repeat: PersonalReminderRepeat | null;
}

export interface PersonalNotesOptions {
  /** From `withWorkspacePerson(workspaceId, ownerUserId, …)`. */
  readonly db: TenantScopedClient;
  readonly workspaceId: string;
  /** The signed-in person — never a value from the request. */
  readonly ownerUserId: string;
  readonly clock?: Clock;
}

/** Is this a time zone the runtime knows (an IANA name)? */
export function isReminderTimeZone(zone: string): boolean {
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone) || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const invalid = (field: string) => new AppError('VALIDATION_FAILED', `Invalid ${field}.`);
const missing = () => new AppError('NOT_FOUND', 'Note not found.');

function cleanText(input: { title?: unknown; body?: unknown }): { title: string; body: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const body = typeof input.body === 'string' ? input.body.replace(/\s+$/u, '') : '';
  if (title.length > PERSONAL_NOTE_TITLE_MAX) throw invalid('title');
  if (body.length > PERSONAL_NOTE_BODY_MAX) throw invalid('body');
  if (title.length === 0 && body.trim().length === 0) throw invalid('note');
  return { title, body };
}

const REPEAT_SELECT = {
  repeat: true,
  repeatDate: true,
  repeatMinute: true,
  nextAt: true,
} as const;

interface RepeatRow {
  readonly repeat: string | null;
  readonly repeatDate: Date | null;
  readonly repeatMinute: number | null;
  readonly nextAt: Date | null;
}

/** The four columns are all set or all null (CHECK). */
export function reminderRepeatOf(row: RepeatRow): PersonalReminderRepeat | null {
  const { repeat, repeatDate, repeatMinute, nextAt } = row;
  if (repeat === null || !repeatDate || repeatMinute === null || !nextAt) return null;
  return { repeat: repeat as Repeat, date: dayText(repeatDate), minute: repeatMinute, nextAt };
}

const NO_REPEAT = { repeat: null, repeatDate: null, repeatMinute: null, nextAt: null } as const;

function repeatColumns(series: RepeatSeries, timeZone: string, after: Date) {
  const repeatDate = dayOf(series.date);
  const { repeat, minute } = series;
  if (!REPEATS.includes(repeat) || !repeatDate) throw invalid('repeat');
  if (!Number.isInteger(minute) || minute < 0 || minute > 1439) throw invalid('repeat');
  return {
    repeat,
    repeatDate,
    repeatMinute: minute,
    nextAt: nextRepeat(series, timeZone, after),
  };
}

const NOTE_SELECT = {
  id: true,
  title: true,
  body: true,
  pinnedAt: true,
  createdAt: true,
  updatedAt: true,
  reminders: {
    select: {
      id: true,
      remindAt: true,
      timeZone: true,
      state: true,
      snoozeCount: true,
      ...REPEAT_SELECT,
    },
    take: 1,
  },
} as const;

type NoteRow = {
  id: string;
  title: string;
  body: string;
  pinnedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  reminders: Array<
    RepeatRow & {
      id: string;
      remindAt: Date;
      timeZone: string;
      state: string;
      snoozeCount: number;
    }
  >;
};

function toView(row: NoteRow): PersonalNoteView {
  const r = row.reminders[0];
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    pinnedAt: row.pinnedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    reminder: r
      ? {
          id: r.id,
          remindAt: r.remindAt,
          timeZone: r.timeZone,
          state: r.state as ReminderState,
          snoozeCount: r.snoozeCount,
          repeat: reminderRepeatOf(r),
        }
      : null,
  };
}

export class PersonalNotesService {
  readonly #db: TenantScopedClient;
  readonly #workspaceId: string;
  readonly #ownerUserId: string;
  readonly #clock: Clock;

  constructor(options: PersonalNotesOptions) {
    this.#db = options.db;
    this.#workspaceId = options.workspaceId;
    this.#ownerUserId = options.ownerUserId;
    this.#clock = options.clock ?? systemClock;
  }

  /** The person's own notes in this workspace: pinned first, then the latest. */
  get #mine() {
    return { workspaceId: this.#workspaceId, ownerUserId: this.#ownerUserId };
  }

  async list(input: { search?: string } = {}): Promise<PersonalNoteView[]> {
    const q = input.search?.trim().slice(0, 200) ?? '';
    const rows = await this.#db.personalNote.findMany({
      where: {
        ...this.#mine,
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: 'insensitive' as const } },
                { body: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      orderBy: [{ pinnedAt: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }],
      take: PERSONAL_NOTE_LIST_MAX,
      select: NOTE_SELECT,
    });
    return rows.map(toView);
  }

  /** How many notes the person has here (the rail's count). */
  async count(): Promise<number> {
    return this.#db.personalNote.count({ where: this.#mine });
  }

  async get(noteId: string): Promise<PersonalNoteView> {
    const row = await this.#db.personalNote.findFirst({
      where: { id: noteId, ...this.#mine },
      select: NOTE_SELECT,
    });
    if (!row) throw missing();
    return toView(row);
  }

  async create(input: { title?: unknown; body?: unknown }): Promise<PersonalNoteView> {
    const text = cleanText(input);
    const row = await this.#db.personalNote.create({
      data: { ...this.#mine, ...text },
      select: NOTE_SELECT,
    });
    return toView(row);
  }

  async update(
    noteId: string,
    input: { title?: unknown; body?: unknown },
  ): Promise<PersonalNoteView> {
    const text = cleanText(input);
    const { count } = await this.#db.personalNote.updateMany({
      where: { id: noteId, ...this.#mine },
      data: { ...text, updatedAt: this.#clock.now() },
    });
    if (count === 0) throw missing();
    return this.get(noteId);
  }

  async remove(noteId: string): Promise<void> {
    // The reminder goes with the note (ON DELETE CASCADE).
    const { count } = await this.#db.personalNote.deleteMany({
      where: { id: noteId, ...this.#mine },
    });
    if (count === 0) throw missing();
  }

  async setPinned(noteId: string, pinned: boolean): Promise<void> {
    const { count } = await this.#db.personalNote.updateMany({
      where: { id: noteId, ...this.#mine },
      data: { pinnedAt: pinned ? this.#clock.now() : null },
    });
    if (count === 0) throw missing();
  }

  /**
   * Remind me at this instant. The caller resolves the local date and time the
   * person chose in their own zone (`timeZone`), and the zone is kept so the
   * note shows the time they typed. A time already past is refused.
   *
   * ONE THAT REPEATS (D-632) has its next time worked out again here, whatever
   * changed. It starts again from the time typed, unless that is still a day of
   * the series it has: moving February's 28th of a "31st of every month" to
   * another hour must not make it the 28th for good.
   */
  async setReminder(noteId: string, input: PersonalReminderInput): Promise<void> {
    if (!isReminderTimeZone(input.timeZone)) throw invalid('time zone');
    if (Number.isNaN(input.remindAt.getTime())) throw invalid('time');
    if (input.remindAt.getTime() <= this.#clock.now().getTime()) throw invalid('time');
    const { reminder } = await this.get(noteId); // the person's own, or not found
    const repeat = this.#repeatFor(input, reminder);
    await this.#db.personalNoteReminder.upsert({
      where: { noteId },
      create: {
        ...this.#mine,
        noteId,
        remindAt: input.remindAt,
        timeZone: input.timeZone,
        state: 'PENDING',
        ...repeat,
      },
      update: {
        remindAt: input.remindAt,
        timeZone: input.timeZone,
        state: 'PENDING',
        sentAt: null,
        emailSentAt: null,
        doneAt: null,
        snoozeCount: 0,
        ...repeat,
      },
    });
  }

  #repeatFor(input: PersonalReminderInput, was: PersonalNoteReminderView | null) {
    const { remindAt, timeZone } = input;
    const wanted = input.repeat === undefined ? (was?.repeat?.repeat ?? null) : input.repeat;
    if (wanted === null) return NO_REPEAT;
    if (typeof wanted === 'object') return repeatColumns(wanted, timeZone, remindAt);
    const local = input.local ?? formatLocalTime(remindAt, timeZone);
    const typed = parseLocalTime(local);
    if (!typed) throw invalid('time');
    const date = local.slice(0, 10);
    const minute = typed.hour * 60 + typed.minute;
    const keeps =
      was?.repeat?.repeat === wanted &&
      (repeatsOn(was.repeat, date) ||
        // A snoozed one still belongs to the series it was put off from.
        date === formatLocalTime(was.remindAt, was.timeZone).slice(0, 10));
    const from = keeps && was?.repeat ? was.repeat.date : date;
    return repeatColumns({ repeat: wanted, date: from, minute }, timeZone, remindAt);
  }

  async clearReminder(noteId: string): Promise<void> {
    await this.get(noteId);
    await this.#db.personalNoteReminder.deleteMany({ where: { noteId, ...this.#mine } });
  }

  /**
   * Remind me again later: back to waiting, at `until`. Only this time moves: a
   * repeating one keeps its `nextAt`, and if that comes first it is sent in this
   * one's place, once.
   */
  async snooze(noteId: string, until: Date): Promise<void> {
    if (until.getTime() <= this.#clock.now().getTime()) throw invalid('time');
    const reminder = await this.#db.personalNoteReminder.findFirst({
      where: { noteId, ...this.#mine },
      select: { id: true, snoozeCount: true },
    });
    if (!reminder) throw missing();
    await this.#db.personalNoteReminder.updateMany({
      where: { id: reminder.id, ...this.#mine },
      data: {
        remindAt: until,
        state: 'PENDING',
        sentAt: null,
        emailSentAt: null,
        doneAt: null,
        snoozeCount: Math.min(1000, reminder.snoozeCount + 1),
      },
    });
  }

  /**
   * Done: the reminder stays on the note, marked done, and is not sent again.
   *
   * ONE THAT REPEATS (D-632) is done for this time only; the next still comes.
   * `at` is the time the person was looking at, so a tick never finishes a later
   * one they have not seen: it answers false, and nothing changes. When `at` is
   * the next time, ticked early, that one is finished and the one after waits.
   */
  async markDone(noteId: string, at?: Date): Promise<boolean> {
    const row = await this.#db.personalNoteReminder.findFirst({
      where: { noteId, ...this.#mine },
      select: { id: true, remindAt: true, timeZone: true, ...REPEAT_SELECT },
    });
    if (!row) throw missing();
    const done = { state: 'DONE', doneAt: this.#clock.now() };
    const series = reminderRepeatOf(row);
    const looked = at?.getTime() ?? row.remindAt.getTime();
    const early = series !== null && looked === series.nextAt.getTime();
    if (!early && looked !== row.remindAt.getTime()) return false;
    const { count } = await this.#db.personalNoteReminder.updateMany({
      // Only while it is still where it was read: the sweep may have moved it on.
      where: { id: row.id, ...this.#mine, remindAt: row.remindAt, nextAt: row.nextAt },
      data: early
        ? {
            ...done,
            remindAt: series.nextAt,
            nextAt: nextRepeat(series, row.timeZone, series.nextAt),
            sentAt: null,
            emailSentAt: null,
            snoozeCount: 0,
          }
        : done,
    });
    return count > 0;
  }

  /**
   * Undo of done (D-631): only while the reminder is still done, and at the time
   * it had. One that had gone out stays gone out, so it is never sent twice; one
   * that had not is waiting again, and is sent if its time has come.
   */
  async undoDone(noteId: string, remindAt: Date): Promise<void> {
    if (Number.isNaN(remindAt.getTime())) throw invalid('time');
    const was = { noteId, ...this.#mine, state: 'DONE', remindAt };
    const back = async (state: 'SENT' | 'PENDING', sentAt: { not: null } | null) =>
      (
        await this.#db.personalNoteReminder.updateMany({
          where: { ...was, sentAt },
          data: { state, doneAt: null },
        })
      ).count;
    if ((await back('SENT', { not: null })) + (await back('PENDING', null)) === 0) throw missing();
  }

  /**
   * The titles of these notes, for the person's own notification feed: a
   * `note.reminder` row carries no note text, so the title is read here, in
   * the owner's own workspace-and-person context, when they open the feed.
   * A note that is gone (or not theirs) has no entry.
   */
  async titles(noteIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const ids = [...new Set(noteIds)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (ids.length === 0) return new Map();
    const rows = await this.#db.personalNote.findMany({
      where: { id: { in: ids }, ...this.#mine },
      select: { id: true, title: true, body: true },
    });
    // A note without a title is named by its first line, as the list names it.
    return new Map(
      rows.map((r) => [r.id, r.title || (r.body.split('\n')[0] ?? '').slice(0, 80)] as const),
    );
  }

  /**
   * My Space (D-628) — the reminders due from `start` until `end`, for the
   * day's timeline. A range, because `list()` stops at `PERSONAL_NOTE_LIST_MAX`
   * notes and a reminder on an older note must not vanish from its day.
   */
  async remindersBetween(start: Date, end: Date): Promise<PersonalReminderEntry[]> {
    return this.#entries({ remindAt: { gte: start, lt: end } });
  }

  /**
   * Every reminder still to come or not done yet, soonest first, whatever its
   * month (D-631). One that repeats is never finished with (D-632).
   */
  async openReminders(): Promise<PersonalReminderEntry[]> {
    return this.#entries({ OR: [{ state: { not: 'DONE' } }, { repeat: { not: null } }] });
  }

  async #entries(
    which:
      | { remindAt: { gte: Date; lt: Date } }
      | { OR: [{ state: { not: 'DONE' } }, { repeat: { not: null } }] },
  ): Promise<PersonalReminderEntry[]> {
    const rows = await this.#db.personalNoteReminder.findMany({
      where: { ...this.#mine, ...which },
      orderBy: [{ remindAt: 'asc' }, { id: 'asc' }],
      take: 1000,
      select: { noteId: true, remindAt: true, timeZone: true, state: true, ...REPEAT_SELECT },
    });
    const titles = await this.titles(rows.map((row) => row.noteId));
    return rows.map((row) => ({
      noteId: row.noteId,
      remindAt: row.remindAt,
      timeZone: row.timeZone,
      title: titles.get(row.noteId) ?? '',
      state: row.state as ReminderState,
      repeat: reminderRepeatOf(row),
    }));
  }

  /** Everything the person wrote here, for their own data export (PR D, condition 2). */
  async exportAll(): Promise<PersonalNoteView[]> {
    const rows = await this.#db.personalNote.findMany({
      where: this.#mine,
      orderBy: { createdAt: 'asc' },
      select: NOTE_SELECT,
    });
    return rows.map(toView);
  }
}
