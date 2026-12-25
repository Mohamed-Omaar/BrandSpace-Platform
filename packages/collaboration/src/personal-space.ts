import type { TenantScopedClient } from '@brandspace/database';
import { AppError, systemClock, type Clock } from '@brandspace/shared';
import { parseSpaceLayout, type SpaceLayout } from './space-layout';

/**
 * MY SPACE (D-628) — A PERSON'S OWN TASKS AND EVENTS, AND THEIR PAGE LAYOUT.
 *
 * PRIVATE TO ONE PERSON IN ONE WORKSPACE, under D-609's rules, exactly as
 * `PersonalNotesService`: every query names BOTH the workspace and the owner;
 * the database refuses the rest on its own (`personal_owner`, workspace AND
 * user); the platform role has no privilege on either table; and the `db`
 * handed in MUST come from `withWorkspacePerson` with the same two ids, both
 * from the signed-in session.
 *
 * NO AUDIT EVENT (D-628): an audit row would show a workspace admin that, when
 * and how often a person uses their private page.
 *
 * DATES HAVE NO ZONE. `date` and `startMinute` are what the person typed: 09:00
 * stays 09:00 wherever they are.
 */

export const PERSONAL_ITEM_TITLE_MAX = 200;
/** An event that is given a time and no length is an hour long. */
export const PERSONAL_EVENT_DEFAULT_MINUTES = 60;
/** One read never returns more than this many of each kind of row. */
const OPEN_TASKS_MAX = 1000;
const DONE_TASKS_MAX = 100;
const DATED_ITEMS_MAX = 2000;
/** A calendar page, with the days either side of its month. */
const WINDOW_DAYS_MAX = 62;

export type PersonalItemKind = 'TASK' | 'EVENT';

export interface PersonalItemView {
  readonly id: string;
  readonly kind: PersonalItemKind;
  readonly title: string;
  /** `YYYY-MM-DD`, or null for a task with no date. */
  readonly date: string | null;
  /** Minutes after midnight, or null for any time that day. */
  readonly startMinute: number | null;
  readonly durationMinutes: number | null;
  readonly important: boolean;
  readonly doneAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** What a person may say about an item. Every field is checked again here. */
export interface PersonalItemInput {
  readonly kind?: unknown;
  readonly title?: unknown;
  readonly date?: unknown;
  readonly startMinute?: unknown;
  readonly durationMinutes?: unknown;
  readonly important?: unknown;
}

export interface PersonalSpaceOptions {
  /** From `withWorkspacePerson(workspaceId, ownerUserId, …)`. */
  readonly db: TenantScopedClient;
  readonly workspaceId: string;
  /** The signed-in person — never a value from the request. */
  readonly ownerUserId: string;
  readonly clock?: Clock;
}

const invalid = (field: string) => new AppError('VALIDATION_FAILED', `Invalid ${field}.`);
const missing = () => new AppError('NOT_FOUND', 'Item not found.');

const ITEM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `YYYY-MM-DD` as the UTC midnight a DATE column holds, or null if no such day. */
function dayOf(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(value)) return null;
  const day = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value ? null : day;
}

const none = (value: unknown): boolean => value === null || value === undefined || value === '';

function minutes(value: unknown, min: number, max: number, field: string): number | null {
  if (none(value)) return null;
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw invalid(field);
  }
  return value as number;
}

/** The whole item as it will be stored, or a refusal that names the field. */
function cleanItem(input: PersonalItemInput) {
  const kind = input.kind;
  if (kind !== 'TASK' && kind !== 'EVENT') throw invalid('kind');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!/\S/.test(title) || title.length > PERSONAL_ITEM_TITLE_MAX) throw invalid('title');
  const localDate = none(input.date) ? null : dayOf(input.date);
  if (!none(input.date) && !localDate) throw invalid('date');
  const startMinute = minutes(input.startMinute, 0, 1439, 'time');
  if (startMinute !== null && !localDate) throw invalid('date');
  if (kind === 'TASK') {
    const important = input.important === true;
    return { kind, title, localDate, startMinute, durationMinutes: null, important };
  }
  if (!localDate) throw invalid('date');
  const length = minutes(input.durationMinutes, 5, 1440, 'length');
  const durationMinutes = startMinute === null ? null : (length ?? PERSONAL_EVENT_DEFAULT_MINUTES);
  return { kind, title, localDate, startMinute, durationMinutes, important: false };
}

const ITEM_SELECT = {
  id: true,
  kind: true,
  title: true,
  localDate: true,
  startMinute: true,
  durationMinutes: true,
  important: true,
  doneAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type ItemRow = Omit<PersonalItemView, 'kind' | 'date'> & { kind: string; localDate: Date | null };

const toView = ({ kind, localDate, ...row }: ItemRow): PersonalItemView => ({
  ...row,
  kind: kind as PersonalItemKind,
  date: localDate ? localDate.toISOString().slice(0, 10) : null,
});

export class PersonalSpaceService {
  readonly #db: TenantScopedClient;
  readonly #mine: { readonly workspaceId: string; readonly ownerUserId: string };
  readonly #clock: Clock;

  constructor(options: PersonalSpaceOptions) {
    this.#db = options.db;
    this.#mine = { workspaceId: options.workspaceId, ownerUserId: options.ownerUserId };
    this.#clock = options.clock ?? systemClock;
  }

  /**
   * What the page needs for the days `from` to `to` (inclusive): everything
   * dated in them, every task not done yet, and the tasks done most recently.
   */
  async items(input: { from: string; to: string }): Promise<PersonalItemView[]> {
    const from = dayOf(input.from);
    const to = dayOf(input.to);
    if (!from || !to || to < from) throw invalid('date');
    if ((to.getTime() - from.getTime()) / 86_400_000 > WINDOW_DAYS_MAX) throw invalid('date');
    const [dated, open, done] = [
      await this.#db.personalItem.findMany({
        where: { ...this.#mine, localDate: { gte: from, lte: to } },
        orderBy: [{ localDate: 'asc' }, { startMinute: 'asc' }, { id: 'asc' }],
        take: DATED_ITEMS_MAX,
        select: ITEM_SELECT,
      }),
      await this.#db.personalItem.findMany({
        where: { ...this.#mine, kind: 'TASK', doneAt: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: OPEN_TASKS_MAX,
        select: ITEM_SELECT,
      }),
      await this.#db.personalItem.findMany({
        where: { ...this.#mine, kind: 'TASK', doneAt: { not: null } },
        orderBy: [{ doneAt: 'desc' }, { id: 'asc' }],
        take: DONE_TASKS_MAX,
        select: ITEM_SELECT,
      }),
    ];
    const byId = new Map([...dated, ...open, ...done].map((row) => [row.id, toView(row)]));
    return [...byId.values()];
  }

  async get(itemId: string): Promise<PersonalItemView> {
    const row = ITEM_ID.test(itemId)
      ? await this.#db.personalItem.findFirst({
          where: { id: itemId, ...this.#mine },
          select: ITEM_SELECT,
        })
      : null;
    if (!row) throw missing();
    return toView(row);
  }

  async create(input: PersonalItemInput): Promise<PersonalItemView> {
    const row = await this.#db.personalItem.create({
      data: { ...this.#mine, ...cleanItem(input) },
      select: ITEM_SELECT,
    });
    return toView(row);
  }

  /** Change some of an item; what is not named stays as it is. Its kind never changes. */
  async update(itemId: string, patch: Omit<PersonalItemInput, 'kind'>): Promise<PersonalItemView> {
    const current = await this.get(itemId);
    const { kind, ...data } = cleanItem({ ...current, ...patch, kind: current.kind });
    const { count } = await this.#db.personalItem.updateMany({
      where: { id: itemId, kind, ...this.#mine },
      data: { ...data, updatedAt: this.#clock.now() },
    });
    if (count === 0) throw missing();
    return this.get(itemId);
  }

  /** Tick or untick a task. An event is never done, so it is "not found" here. */
  async setDone(itemId: string, done: boolean): Promise<PersonalItemView> {
    const now = this.#clock.now();
    const { count } = await this.#db.personalItem.updateMany({
      where: { id: (await this.get(itemId)).id, kind: 'TASK', ...this.#mine },
      data: { doneAt: done ? now : null, updatedAt: now },
    });
    if (count === 0) throw missing();
    return this.get(itemId);
  }

  async remove(itemId: string): Promise<void> {
    const { count } = ITEM_ID.test(itemId)
      ? await this.#db.personalItem.deleteMany({ where: { id: itemId, ...this.#mine } })
      : { count: 0 };
    if (count === 0) throw missing();
  }

  /** The saved layout, or null when there is none (or it can no longer be read). */
  async layout(): Promise<SpaceLayout | null> {
    const row = await this.#db.personalSpaceLayout.findFirst({
      where: this.#mine,
      select: { layout: true },
    });
    return row ? parseSpaceLayout(row.layout) : null;
  }

  async saveLayout(value: unknown): Promise<SpaceLayout> {
    const layout = parseSpaceLayout(value);
    if (!layout) throw invalid('layout');
    // The parsed layout is plain JSON; the copy drops its `readonly` for the column's type.
    const json = structuredClone(layout) as unknown as Record<string, never>;
    await this.#db.personalSpaceLayout.upsert({
      where: { workspaceId_ownerUserId: this.#mine },
      create: { ...this.#mine, layout: json },
      update: { layout: json, updatedAt: this.#clock.now() },
    });
    return layout;
  }

  /** Every task and event the person has here, for their own data export. */
  async exportItems(): Promise<PersonalItemView[]> {
    const rows = await this.#db.personalItem.findMany({
      where: this.#mine,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: ITEM_SELECT,
    });
    return rows.map(toView);
  }
}
