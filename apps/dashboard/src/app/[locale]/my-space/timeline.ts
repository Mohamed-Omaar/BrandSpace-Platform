import { repeatsAround } from '@brandspace/shared/repeat';
import { splitLocal } from './days';
import type { SpaceItem, SpacePost, SpaceProject, SpaceReminder } from './types';

/**
 * MY SPACE (D-628) — ONE DAY OF THE TIMELINE, as data. Pure: the caller says
 * how an instant reads on the person's own clock (`localOf`).
 */

export const DAY_MINUTES = 1440;
/** A drag lands on a quarter of an hour, and never past 23:45. */
export const SNAP_MINUTES = 15;

export function snapMinute(minute: number): number {
  const snapped = Math.round(minute / SNAP_MINUTES) * SNAP_MINUTES;
  return Math.max(0, Math.min(DAY_MINUTES - SNAP_MINUTES, snapped));
}

export type DayEntry = {
  readonly key: string;
  readonly title: string;
  /** Null is any time that day. */
  readonly minute: number | null;
  /** How long it is drawn; a task, reminder or post is a moment. */
  readonly minutes: number;
} & (
  | { readonly type: 'item'; readonly item: SpaceItem }
  | {
      readonly type: 'reminder';
      readonly reminder: SpaceReminder;
      /** A later time of one that repeats (D-632): shown, and never dragged. */
      readonly coming: boolean;
    }
  /** The day a project is to be reached by (D-629): any time that day. */
  | { readonly type: 'project'; readonly project: SpaceProject }
  | {
      readonly type: 'post';
      readonly post: SpacePost;
      /** The post's workspace day and time, when the person's clock says otherwise. */
      readonly workspaceTime: string | null;
    }
);

/**
 * The reminder the person is waiting for (D-632): the next time of one that
 * repeats, once this one is done, or put off until after it.
 */
export function awaited<T extends Pick<SpaceReminder, 'at' | 'state' | 'repeat'>>(reminder: T): T {
  const next = reminder.repeat?.nextAt;
  if (!next) return reminder;
  const passed = reminder.state === 'PENDING' && reminder.at >= next;
  return reminder.state === 'DONE' || passed
    ? { ...reminder, at: next, state: 'PENDING' }
    : reminder;
}

/** The later time of a repeating reminder that falls on `day` on the person's clock, or null. */
function comingOn(
  { repeat, timeZone }: SpaceReminder,
  day: string,
  localOf: (at: string) => string,
): string | null {
  if (!repeat) return null;
  const times = repeatsAround(repeat, timeZone, day).map((at) => at.toISOString());
  return times.find((at) => at >= repeat.nextAt && localOf(at).startsWith(day)) ?? null;
}

/** Everything on `day`, in time order. */
export function dayEntries(
  day: string,
  data: {
    readonly items: readonly SpaceItem[];
    readonly reminders: readonly SpaceReminder[];
    readonly posts: readonly SpacePost[];
    readonly projects: readonly SpaceProject[];
  },
  localOf: (at: string) => string,
): DayEntry[] {
  const entries: DayEntry[] = [];
  for (const item of data.items) {
    if (item.date !== day) continue;
    entries.push({
      type: 'item',
      key: `item-${item.id}`,
      title: item.title,
      minute: item.startMinute,
      minutes: item.durationMinutes ?? 0,
      item,
    });
  }
  for (const reminder of data.reminders) {
    const later = comingOn(reminder, day, localOf);
    const put = (shown: SpaceReminder, coming: boolean) =>
      entries.push({
        type: 'reminder',
        key: `reminder-${reminder.noteId}${coming ? '-next' : ''}`,
        title: reminder.title,
        minute: splitLocal(localOf(shown.at)).minute,
        minutes: 0,
        reminder: shown,
        coming,
      });
    // Put off past its next time, it comes then and not twice.
    const superseded = reminder.state === 'PENDING' && awaited(reminder) !== reminder;
    if (!superseded && localOf(reminder.at).startsWith(day)) put(reminder, false);
    if (later) put({ ...reminder, at: later, state: 'PENDING' }, true);
  }
  for (const post of data.posts) {
    const text = localOf(post.at);
    const local = splitLocal(text);
    if (local.day !== day) continue;
    entries.push({
      type: 'post',
      key: post.key,
      title: post.title,
      minute: local.minute,
      minutes: 0,
      post,
      workspaceTime: text === post.workspaceTime ? null : post.workspaceTime,
    });
  }
  for (const project of data.projects) {
    if (project.goalDate !== day) continue;
    entries.push({
      type: 'project',
      key: `project-${project.id}`,
      title: project.name,
      minute: null,
      minutes: 0,
      project,
    });
  }
  return entries.sort(
    (a, b) =>
      (a.minute ?? -1) - (b.minute ?? -1) || b.minutes - a.minutes || a.key.localeCompare(b.key),
  );
}

export interface Lane {
  readonly start: number;
  readonly size: number;
}

/**
 * Each entry one row below the last. After the last row that fits it starts
 * again at the top, where the top is free by then; when no row that fits is
 * free it opens another below. Entries come in time order.
 */
export function laneOf(entries: readonly Lane[], fit: number, gap = 8): number[] {
  const rows = Math.max(1, fit);
  const ends: number[] = [];
  let last = -1;
  return entries.map(({ start, size }) => {
    const free = (row: number) => (ends[row] ?? -Infinity) <= start;
    let row = -1;
    for (let step = 1; step <= rows && row < 0; step += 1) {
      const candidate = (last + step) % rows;
      if (free(candidate)) row = candidate;
    }
    if (row < 0) {
      row = rows;
      while (!free(row)) row += 1;
    } else {
      last = row;
    }
    ends[row] = start + size + gap;
    return row;
  });
}

/** How long an entry is drawn, in hours' width: at least room for its words. */
/** The longest second line there is: both times, and the workspace's day. */
const POST_BOTH_TIMES_PX = 340;

export function entryWidth(entry: DayEntry, hourPx: number): number {
  // A post that also says the workspace's time has to have room to say it.
  if (entry.type === 'post' && entry.workspaceTime) return POST_BOTH_TIMES_PX;
  const words = Math.max(entry.title.length, 14) * 7 + 56;
  const time = (Math.min(entry.minutes, DAY_MINUTES - (entry.minute ?? 0)) / 60) * hourPx;
  return Math.round(Math.max(time, Math.min(236, Math.max(150, words))));
}

/** The days that have anything on them, for the day picker's dots. */
export function busyDays(
  data: Parameters<typeof dayEntries>[1],
  localOf: (at: string) => string,
): Pick<ReadonlySet<string>, 'has'> {
  const days = new Set([
    ...data.items.flatMap((item) => (item.date ? [item.date] : [])),
    ...data.reminders.map((reminder) => localOf(reminder.at).slice(0, 10)),
    ...data.posts.map((post) => localOf(post.at).slice(0, 10)),
    ...data.projects.flatMap((project) => (project.goalDate ? [project.goalDate] : [])),
  ]);
  const repeating = data.reminders.filter((reminder) => reminder.repeat !== null);
  return {
    has: (day) =>
      days.has(day) || repeating.some((reminder) => comingOn(reminder, day, localOf) !== null),
  };
}
