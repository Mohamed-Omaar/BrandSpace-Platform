import type { TenantScopedClient } from '@brandspace/database';
import { systemClock, type Clock } from '@brandspace/shared';
import {
  dayOf,
  dayText,
  invalid,
  isId,
  missing,
  nameOf,
  none,
  type PersonalSpaceOptions,
} from './personal-values';
import { parseSpaceLayout, storedSpaceLayout, type SpaceLayout } from './space-layout';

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
const PROJECT_TASKS_MAX = 2000;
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
  /** The person's project this task belongs to (D-629). Never set on an event. */
  readonly projectId: string | null;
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
  readonly projectId?: unknown;
}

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
  const title = nameOf(input.title, PERSONAL_ITEM_TITLE_MAX, 'title');
  const localDate = none(input.date) ? null : dayOf(input.date);
  if (!none(input.date) && !localDate) throw invalid('date');
  const startMinute = minutes(input.startMinute, 0, 1439, 'time');
  if (startMinute !== null && !localDate) throw invalid('date');
  if (kind === 'TASK') {
    const important = input.important === true;
    const projectId = none(input.projectId) ? null : input.projectId;
    if (projectId !== null && !isId(projectId)) throw invalid('project');
    return { kind, title, localDate, startMinute, durationMinutes: null, important, projectId };
  }
  if (!localDate) throw invalid('date');
  const length = minutes(input.durationMinutes, 5, 1440, 'length');
  const durationMinutes = startMinute === null ? null : (length ?? PERSONAL_EVENT_DEFAULT_MINUTES);
  return {
    kind,
    title,
    localDate,
    startMinute,
    durationMinutes,
    important: false,
    projectId: null,
  };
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
  projectId: true,
  createdAt: true,
  updatedAt: true,
} as const;

type ItemRow = Omit<PersonalItemView, 'kind' | 'date'> & { kind: string; localDate: Date | null };

const toView = ({ kind, localDate, ...row }: ItemRow): PersonalItemView => ({
  ...row,
  kind: kind as PersonalItemKind,
  date: localDate ? dayText(localDate) : null,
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
   * dated in them, every task not done yet, the tasks done most recently, and
   * every task of a project, done or not, so its progress is a true count.
   */
  async items(input: { from: string; to: string }): Promise<PersonalItemView[]> {
    const from = dayOf(input.from);
    const to = dayOf(input.to);
    if (!from || !to || to < from) throw invalid('date');
    if ((to.getTime() - from.getTime()) / 86_400_000 > WINDOW_DAYS_MAX) throw invalid('date');
    const [dated, open, done, ofProjects] = [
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
      await this.#db.personalItem.findMany({
        where: { ...this.#mine, projectId: { not: null } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: PROJECT_TASKS_MAX,
        select: ITEM_SELECT,
      }),
    ];
    const byId = new Map(
      [...dated, ...open, ...done, ...ofProjects].map((row) => [row.id, toView(row)]),
    );
    return [...byId.values()];
  }

  async get(itemId: string): Promise<PersonalItemView> {
    const row = isId(itemId)
      ? await this.#db.personalItem.findFirst({
          where: { id: itemId, ...this.#mine },
          select: ITEM_SELECT,
        })
      : null;
    if (!row) throw missing();
    return toView(row);
  }

  async create(input: PersonalItemInput): Promise<PersonalItemView> {
    const data = cleanItem(input);
    await this.#ownProject(data.projectId);
    const row = await this.#db.personalItem.create({
      data: { ...this.#mine, ...data },
      select: ITEM_SELECT,
    });
    return toView(row);
  }

  /**
   * Undo of a delete: the same item again, finished if it was. A project that
   * has gone since is left out, so the task itself always comes back.
   */
  async restore(input: PersonalItemInput, done: boolean): Promise<PersonalItemView> {
    const { projectId } = cleanItem(input);
    const there =
      projectId !== null &&
      (await this.#db.personalProject.count({ where: { id: projectId, ...this.#mine } })) > 0;
    const back = await this.create({ ...input, projectId: there ? projectId : null });
    return done ? this.setDone(back.id, true) : back;
  }

  /** Change some of an item; what is not named stays as it is. Its kind never changes. */
  async update(itemId: string, patch: Omit<PersonalItemInput, 'kind'>): Promise<PersonalItemView> {
    const current = await this.get(itemId);
    const { kind, ...data } = cleanItem({ ...current, ...patch, kind: current.kind });
    if (data.projectId !== current.projectId) await this.#ownProject(data.projectId);
    const { count } = await this.#db.personalItem.updateMany({
      where: { id: itemId, kind, ...this.#mine },
      data: { ...data, updatedAt: this.#clock.now() },
    });
    if (count === 0) throw missing();
    return this.get(itemId);
  }

  /**
   * A project that is not theirs answers like one that does not exist. The
   * database refuses it as well (`personal_item_project_fkey`).
   */
  async #ownProject(projectId: string | null): Promise<void> {
    if (projectId === null) return;
    const own = await this.#db.personalProject.findFirst({
      where: { id: projectId, ...this.#mine },
      select: { id: true },
    });
    if (!own) throw missing();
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
    const { count } = isId(itemId)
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

  /**
   * A page opened before the last release still sends an earlier form, with
   * fewer widgets: the others then stay as they were saved.
   */
  async saveLayout(value: unknown): Promise<SpaceLayout> {
    const layout = parseSpaceLayout(value, await this.layout());
    if (!layout) throw invalid('layout');
    // The stored form is plain JSON; the copy drops its `readonly` for the column's type.
    const json = structuredClone(storedSpaceLayout(layout)) as unknown as Record<string, never>;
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
