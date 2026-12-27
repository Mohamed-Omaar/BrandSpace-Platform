import { shiftDay } from './days';
import type { SpaceHabit } from './types';

/** MY SPACE (D-629) — A HABIT'S LAST SEVEN DAYS AND ITS STREAK. Pure. */

/** The days a person can mark: today and the six before it, today last. */
export const lastSevenDays = (today: string): readonly string[] =>
  Array.from({ length: 7 }, (_unused, index) => shiftDay(today, index - 6));

/**
 * How many days in a row the habit was done, ending today — or yesterday, while
 * today is not marked yet. `today` is the person's own.
 */
export function streakOf(habit: Pick<SpaceHabit, 'since' | 'days' | 'before'>, today: string) {
  const done = new Set(habit.days);
  let day = done.has(today) ? today : shiftDay(today, -1);
  let count = 0;
  while (done.has(day)) {
    count += 1;
    day = shiftDay(day, -1);
  }
  // Back to the first day this page has: the rest was counted by the server.
  return day < habit.since ? count + habit.before : count;
}
