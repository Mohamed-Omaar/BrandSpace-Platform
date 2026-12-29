import { formatLocalTime, instantForIntent } from './timezone';

/**
 * D-632 — WHEN A REPEATING REMINDER COMES. Pure, and used by the sweep that
 * sends them and by the page that shows them, so the two cannot disagree.
 *
 * EVERY TIME IS WORKED OUT FROM THE FIRST ONE AS IT WAS TYPED, never from the
 * one before it. So the 31st is the 28th in February and the 31st again in
 * March, and 09:00 stays 09:00 when the clocks change. A time the clock skips
 * is the hour after it, that day only; a time it says twice is the first.
 */

export const REPEATS = ['DAILY', 'WEEKLY', 'MONTHLY'] as const;
export type Repeat = (typeof REPEATS)[number];

export interface RepeatSeries {
  readonly repeat: Repeat;
  /** The first day, `YYYY-MM-DD`, with no zone. */
  readonly date: string;
  /** Minutes after midnight. */
  readonly minute: number;
}

const DAY_MS = 86_400_000;
const midnight = (day: string): number => Date.parse(`${day}T00:00:00.000Z`);
const dayText = (at: number): string => new Date(at).toISOString().slice(0, 10);
const two = (value: number): string => String(value).padStart(2, '0');

/** The series' day number `count`; the first is 0. */
function dayAt({ repeat, date }: RepeatSeries, count: number): string {
  if (repeat !== 'MONTHLY') {
    return dayText(midnight(date) + count * (repeat === 'DAILY' ? 1 : 7) * DAY_MS);
  }
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const last = new Date(Date.UTC(year, month + count, 0)).getUTCDate();
  return dayText(Date.UTC(year, month - 1 + count, Math.min(day, last)));
}

/** The number of the day in the series nearest `day`: exact, or one off either way. */
function countNear({ repeat, date }: RepeatSeries, day: string): number {
  if (repeat !== 'MONTHLY') {
    return Math.floor((midnight(day) - midnight(date)) / DAY_MS / (repeat === 'DAILY' ? 1 : 7));
  }
  const months = (text: string) => Number(text.slice(0, 4)) * 12 + Number(text.slice(5, 7));
  return months(day) - months(date);
}

function instantOn(series: RepeatSeries, day: string, timeZone: string): Date {
  const clock = `${two(Math.floor(series.minute / 60))}:${two(series.minute % 60)}`;
  const at = instantForIntent(`${day}T${clock}`, timeZone);
  if (!at) throw new Error('A repeating reminder has no such day, time or zone.');
  return at;
}

/** Is `day` one the series falls on? */
export function repeatsOn(series: RepeatSeries, day: string): boolean {
  if (day < series.date) return false;
  const near = countNear(series, day);
  return dayAt(series, near) === day;
}

/** The first time after `after`, and never `after` itself. */
export function nextRepeat(series: RepeatSeries, timeZone: string, after: Date): Date {
  const near = countNear(series, formatLocalTime(after, timeZone).slice(0, 10));
  for (let count = Math.max(0, near - 1); ; count += 1) {
    const at = instantOn(series, dayAt(series, count), timeZone);
    if (at.getTime() > after.getTime()) return at;
  }
}

/** The last time that has come by `now`, or null before the first. */
export function lastRepeat(series: RepeatSeries, timeZone: string, now: Date): Date | null {
  const near = countNear(series, formatLocalTime(now, timeZone).slice(0, 10));
  for (let count = near + 1; count >= 0; count -= 1) {
    const at = instantOn(series, dayAt(series, count), timeZone);
    if (at.getTime() <= now.getTime()) return at;
  }
  return null;
}

/** The times that may fall on `day` for a reader in any zone: that day's, and those beside it. */
export function repeatsAround(series: RepeatSeries, timeZone: string, day: string): Date[] {
  return [-1, 0, 1]
    .map((by) => dayText(midnight(day) + by * DAY_MS))
    .filter((near) => repeatsOn(series, near))
    .map((near) => instantOn(series, near, timeZone));
}
