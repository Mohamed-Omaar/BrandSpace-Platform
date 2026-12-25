/**
 * DAYS AND CLOCK TIMES, as text (D-628). A day is `YYYY-MM-DD` and a time is
 * minutes after midnight; neither has a zone. Pure, and used on both sides.
 */

/** The day `count` days after (or before) `day`. */
export function shiftDay(day: string, count: number): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + count)).toISOString().slice(0, 10);
}

export function shiftMonth(month: string, count: number): string {
  const [year = 0, number = 1] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

/** 0 is Sunday. */
export function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00.000Z`).getUTCDay();
}

/** The month's own days, after `lead` blanks for the days before it in its first week. */
export function monthCells(
  month: string,
  weekStartsOn: number,
): { readonly lead: number; readonly days: readonly string[] } {
  const first = `${month}-01`;
  const next = `${shiftMonth(month, 1)}-01`;
  const days: string[] = [];
  for (let day = first; day < next; day = shiftDay(day, 1)) days.push(day);
  return { lead: (weekdayOf(first) - weekStartsOn + 7) % 7, days };
}

const two = (value: number): string => String(value).padStart(2, '0');

/** 545 → `09:05`. 1440 is the end of the day, `00:00`. */
export function clockText(minute: number): string {
  return `${two(Math.floor(minute / 60) % 24)}:${two(minute % 60)}`;
}

/** `09:05` → 545, or null for an empty or unreadable time. */
export function minuteOf(clock: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(clock);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** `YYYY-MM-DDTHH:mm` → its day and minute. */
export function splitLocal(local: string): { readonly day: string; readonly minute: number } {
  return { day: local.slice(0, 10), minute: minuteOf(local.slice(11, 16)) ?? 0 };
}
