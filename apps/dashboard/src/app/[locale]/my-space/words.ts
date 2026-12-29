import type { SpaceFailure } from './types';

/** MY SPACE (D-628) — the page's words and dates, for the browser. */

export type Words = Readonly<Record<string, string>>;

/** A message with its `{names}` filled in. */
export function say(t: Words, key: string, values: Record<string, string | number> = {}): string {
  return Object.entries(values).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, () => String(value)),
    t[key] ?? '',
  );
}

export function failureText(t: Words, reason: SpaceFailure): string {
  return say(t, `mySpace.error.${reason}`);
}

/** A `YYYY-MM-DD` in the reader's language, with Western digits. */
export function dayText(
  locale: string,
  day: string,
  style: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' },
): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-u-nu-latn' : 'en-US', {
    ...style,
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00.000Z`));
}

export const SHORT_DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
