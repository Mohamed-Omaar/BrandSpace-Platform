import type { TenantScopedClient } from '@brandspace/database';
import { systemClock, type Clock } from '@brandspace/shared';
import { PERSONAL_NAME_MAX } from './personal-projects';
import type { PersonalUndoPayloads } from './personal-undo';
import {
  dayOf,
  dayText,
  invalid,
  isId,
  missing,
  nameOf,
  type PersonalSpaceOptions,
} from './personal-values';

/**
 * MY SPACE (D-629) — A PERSON'S OWN HABITS, AND THE DAYS THEY WERE DONE.
 *
 * Private exactly as `PersonalSpaceService` (D-628). A day is one row; not done
 * is no row.
 *
 * ONLY THE LAST SEVEN DAYS CAN BE MARKED, today included, on the person's own
 * calendar. The database takes any date, so the rule is here (`mark`), counted
 * from the server's clock in the zone the person's browser is in. The one
 * exception is `restore`, and only with days the deleted habit had.
 */

export const PERSONAL_HABIT_DAYS = 7;
const HABITS_MAX = 100;
const DAY_MS = 86_400_000;
/** From UTC's today: one more than the six before it, for a person behind UTC. */
const WINDOW_BEFORE = PERSONAL_HABIT_DAYS;

export interface PersonalHabitView {
  readonly id: string;
  readonly name: string;
  readonly createdAt: Date;
  /** The first day `days` covers. */
  readonly since: string;
  /** The days marked from `since` on, in order. */
  readonly days: readonly string[];
  /** How many days in a row end on the day before `since`: a long streak's older part. */
  readonly before: number;
}

/** Today on the calendar of a zone, or null when there is no such zone. */
function todayIn(timeZone: unknown, now: Date): string | null {
  if (typeof timeZone !== 'string' || timeZone === '') return null;
  try {
    // "en-CA" writes a day as YYYY-MM-DD.
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  } catch {
    return null;
  }
}

const HABIT_SELECT = { id: true, name: true, createdAt: true } as const;

export class PersonalHabitsService {
  readonly #db: TenantScopedClient;
  readonly #mine: { readonly workspaceId: string; readonly ownerUserId: string };
  readonly #clock: Clock;

  constructor(options: PersonalSpaceOptions) {
    this.#db = options.db;
    this.#mine = { workspaceId: options.workspaceId, ownerUserId: options.ownerUserId };
    this.#clock = options.clock ?? systemClock;
  }

  async #views(
    rows: readonly { readonly id: string; readonly name: string; readonly createdAt: Date }[],
  ): Promise<PersonalHabitView[]> {
    const today = new Date(`${dayText(this.#clock.now())}T00:00:00.000Z`);
    const since = new Date(today.getTime() - WINDOW_BEFORE * DAY_MS);
    const ids = rows.map((row) => row.id);
    const recent = await this.#db.personalHabitDay.findMany({
      where: { ...this.#mine, habitId: { in: ids }, localDate: { gte: since } },
      orderBy: { localDate: 'asc' },
      select: { habitId: true, localDate: true },
    });
    const { workspaceId, ownerUserId } = this.#mine;
    // Numbered back from `since`, a day still in the run is exactly its number
    // of days before it; the first gap breaks that for every older day.
    const runs = await this.#db.$queryRaw<{ habitId: string; days: number }[]>`
      SELECT "habitId"::text AS "habitId", count(*)::int AS "days"
        FROM (SELECT "habitId", "localDate",
                     row_number() OVER (PARTITION BY "habitId" ORDER BY "localDate" DESC)::int AS n
                FROM "personal_habit_day"
               WHERE "workspaceId" = ${workspaceId}::uuid
                 AND "ownerUserId" = ${ownerUserId}::uuid
                 AND "localDate" < ${dayText(since)}::date) older
       WHERE "localDate" = ${dayText(since)}::date - n
       GROUP BY "habitId"`;
    const before = new Map(runs.map((run) => [run.habitId, run.days]));
    return rows.map((row) => ({
      ...row,
      since: dayText(since),
      days: recent.filter((day) => day.habitId === row.id).map((day) => dayText(day.localDate)),
      before: before.get(row.id) ?? 0,
    }));
  }

  /** Every habit the person has here, oldest first. */
  async list(): Promise<PersonalHabitView[]> {
    return this.#views(
      await this.#db.personalHabit.findMany({
        where: this.#mine,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: HABIT_SELECT,
      }),
    );
  }

  async #row(habitId: string) {
    const row = isId(habitId)
      ? await this.#db.personalHabit.findFirst({
          where: { id: habitId, ...this.#mine },
          select: HABIT_SELECT,
        })
      : null;
    if (!row) throw missing();
    return row;
  }

  async get(habitId: string): Promise<PersonalHabitView> {
    const [view] = await this.#views([await this.#row(habitId)]);
    return view!;
  }

  async create(input: { readonly name?: unknown }): Promise<PersonalHabitView> {
    const name = nameOf(input.name, PERSONAL_NAME_MAX, 'name');
    if ((await this.#db.personalHabit.count({ where: this.#mine })) >= HABITS_MAX) {
      throw invalid('count');
    }
    const { id } = await this.#db.personalHabit.create({
      data: { ...this.#mine, name },
      select: { id: true },
    });
    return this.get(id);
  }

  async rename(habitId: string, name: unknown): Promise<PersonalHabitView> {
    const { id } = await this.#row(habitId);
    await this.#db.personalHabit.updateMany({
      where: { id, ...this.#mine },
      data: { name: nameOf(name, PERSONAL_NAME_MAX, 'name'), updatedAt: this.#clock.now() },
    });
    return this.get(id);
  }

  /** Mark or unmark one of the last seven days on the person's own calendar. */
  async mark(
    habitId: string,
    input: { readonly date: unknown; readonly done: boolean; readonly timeZone: unknown },
  ): Promise<PersonalHabitView> {
    const day = dayOf(input.date);
    const today = dayOf(todayIn(input.timeZone, this.#clock.now()));
    if (!day || !today) throw invalid('date');
    const ago = (today.getTime() - day.getTime()) / DAY_MS;
    if (ago < 0 || ago >= PERSONAL_HABIT_DAYS) throw invalid('date');
    const { id } = await this.#row(habitId);
    const key = { ...this.#mine, habitId: id, localDate: day };
    if (input.done) {
      await this.#db.personalHabitDay.createMany({ data: [key], skipDuplicates: true });
    } else {
      await this.#db.personalHabitDay.deleteMany({ where: key });
    }
    return this.get(id);
  }

  async #allDays(habitIds: readonly string[]) {
    return this.#db.personalHabitDay.findMany({
      where: { ...this.#mine, habitId: { in: [...habitIds] } },
      orderBy: { localDate: 'asc' },
      select: { habitId: true, localDate: true },
    });
  }

  /** Delete it with its days. Answers with its WHOLE history, for `restore`. */
  async remove(habitId: string): Promise<PersonalUndoPayloads['habit']> {
    const { id, name, createdAt } = await this.#row(habitId);
    const days = (await this.#allDays([id])).map((day) => dayText(day.localDate));
    const { count } = await this.#db.personalHabit.deleteMany({ where: { id, ...this.#mine } });
    if (count === 0) throw missing();
    return { id, name, createdAt: createdAt.toISOString(), days };
  }

  /** `was` MUST come from `openPersonalUndo`: that is the proof it had these days. */
  async restore(was: PersonalUndoPayloads['habit']): Promise<PersonalHabitView> {
    const { id, name, createdAt, days } = was;
    if ((await this.#db.personalHabit.count({ where: { id, ...this.#mine } })) === 0) {
      await this.#db.personalHabit.create({
        data: { id, ...this.#mine, name, createdAt: new Date(createdAt) },
      });
      await this.#db.personalHabitDay.createMany({
        data: days.map((day) => ({
          ...this.#mine,
          habitId: id,
          localDate: new Date(`${day}T00:00:00.000Z`),
        })),
      });
    }
    return this.get(id);
  }

  /** Every habit with every day it was done, for the person's own data export. */
  async exportAll(): Promise<
    { readonly name: string; readonly createdAt: Date; readonly days: readonly string[] }[]
  > {
    const rows = await this.#db.personalHabit.findMany({
      where: this.#mine,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: HABIT_SELECT,
    });
    const days = await this.#allDays(rows.map((row) => row.id));
    return rows.map(({ id, name, createdAt }) => ({
      name,
      createdAt,
      days: days.filter((day) => day.habitId === id).map((day) => dayText(day.localDate)),
    }));
  }
}
