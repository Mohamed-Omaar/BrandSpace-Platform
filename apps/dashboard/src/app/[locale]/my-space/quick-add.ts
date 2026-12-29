import type { Repeat } from '@brandspace/shared/repeat';
import { shiftDay, weekdayOf } from './days';

/**
 * MY SPACE (D-631) — A LINE OF PLAIN TEXT BECOMES A TASK, AN EVENT OR A REMINDER.
 * Pure rules, in Arabic and English, with no AI and no credits: a day and a time
 * are taken out of the line, and what is left is the title. What was understood
 * is shown before anything is saved, so a line read wrongly is seen, not found
 * out later.
 *
 * REPEATING (D-632): every day, every week and every month are understood, with
 * the weekday or the day of the month they name. Any other "every …" is said to
 * be unavailable, and its words stay in the title.
 */

export type QuickKind = 'TASK' | 'EVENT' | 'REMINDER';

export interface QuickRead {
  readonly title: string;
  readonly date: string | null;
  readonly startMinute: number | null;
  /** How many days on to go when the time said has passed; 0 when the day was named outright. */
  readonly roll: 0 | 1 | 7;
  /** How often it says to repeat, when that is one of the three there are. */
  readonly repeat: Repeat | null;
  /** The title with the words that say so, for a kind that cannot repeat. */
  readonly onceTitle: string;
  /** It says "every …" some other way, so its words stay in the title. */
  readonly otherRepeat: boolean;
}

export interface QuickItem extends Pick<QuickRead, 'title' | 'date' | 'startMinute' | 'repeat'> {
  /** It says to repeat and will not: this kind cannot, or not that way. */
  readonly once: 'kind' | 'other' | null;
  /** A reminder at a time that has gone: it cannot be set. */
  readonly past: boolean;
}

/** 0 is Sunday. The Arabic names without «ال» are read only after «كل». */
const WEEKDAYS: readonly (readonly string[])[] = [
  ['الأحد', 'sunday', 'sun', 'أحد'],
  ['الاثنين', 'monday', 'mon', 'اثنين'],
  ['الثلاثاء', 'tuesday', 'tue', 'ثلاثاء'],
  ['الأربعاء', 'wednesday', 'wed', 'أربعاء'],
  ['الخميس', 'thursday', 'thu', 'خميس'],
  ['الجمعة', 'friday', 'fri', 'جمعة'],
  ['السبت', 'saturday', 'sat', 'سبت'],
];
const LONG_DAYS = WEEKDAYS.flatMap((names) => names.slice(0, 2)).join('|');
/** "sun" and "sat" are words too: these need "on" before them, or the line's end after. */
const SHORT_DAYS = WEEKDAYS.map((names) => names[2]).join('|');
const ANY_DAY = WEEKDAYS.flat().join('|');

const MONTHS: readonly (readonly string[])[] = [
  ['يناير', 'january', 'jan'],
  ['فبراير', 'february', 'feb'],
  ['مارس', 'march', 'mar'],
  ['أبريل', 'april', 'apr'],
  ['مايو', 'may'],
  ['يونيو', 'june', 'jun'],
  ['يوليو', 'july', 'jul'],
  ['أغسطس', 'august', 'aug'],
  ['سبتمبر', 'september', 'sept', 'sep'],
  ['أكتوبر', 'october', 'oct'],
  ['نوفمبر', 'november', 'nov'],
  ['ديسمبر', 'december', 'dec'],
];
const ANY_MONTH = MONTHS.flat().join('|');

/** The hours as Arabic says them, one to twelve. */
const HOURS = [
  'الواحدة',
  'الثانية',
  'الثالثة',
  'الرابعة',
  'الخامسة',
  'السادسة',
  'السابعة',
  'الثامنة',
  'التاسعة',
  'العاشرة',
  'الحادية عشرة',
  'الثانية عشرة',
];
// The longer names first: «الثانية» begins «الثانية عشرة».
const ANY_HOUR = [...HOURS].reverse().join('|');

/** Arabic letters people write either way, and the marks they leave out. */
const SAME: Readonly<Record<string, string>> = { ة: '[ةه]', ي: '[يى]', ى: '[يى]' };
const loose = (pattern: string): string =>
  pattern.replace(
    /[\u0621-\u064a]/g,
    (letter) =>
      `(?:${/[اأإآ]/.test(letter) ? '[اأإآ]' : (SAME[letter] ?? letter)}[\u064b-\u0652]*)`,
  );
/** Whole words only. */
const words = (pattern: string): RegExp =>
  new RegExp(`(?<=\\s)(?:${loose(pattern)})(?=[\\s.,،؛;:!?؟)])`, 'giu');

/** After "every …" only a stretch of time: «كل المنشورات» is "all the posts". */
const LONG_COUNT = 'two|three|four|five|six|seven|eight|nine|ten|twelve';
const REPEATS = words(
  [
    `every (?:single |other |few |(?:${LONG_COUNT}) |second |third |fourth |\\d+ )?(?:business |working )?(?:day|week|month|year|hour|minute|morning|evening|night|weekday|weekend|quarter|${ANY_DAY})s?`,
    `كل (?:(?:\\d+|بضعة|ثلاثة|أربعة|خمسة|ستة|سبعة|ثمانية|تسعة|عشرة|ثلاث|أربع|خمس|ست|سبع|ثماني|تسع|عشر) )?(?:يوم|يومين|أيام|أسبوع|أسبوعين|أسابيع|شهر|شهرين|أشهر|سنة|سنتين|سنوات|عام|عامين|ساعة|ساعات|صباح|مساء|ليلة|${ANY_DAY})`,
    'يوميا|أسبوعيا|شهريا|سنويا',
  ].join('|'),
);
/** "The weekly report" is a name; "report weekly" repeats. */
const REPEATS_AT_THE_END = /\s(?:daily|weekly|monthly|yearly|annually)[\s.!]*$/iu;
/** One weekday: "every Monday and Thursday" is two series, which there is no way to keep. */
const EVERY_DAY_OF = words(
  `(?:every|كل)(?: يوم)? (?<day>${ANY_DAY})(?! ?(?:and|&|,|،|و) ?(?:${ANY_DAY}))`,
);
const EVERY: readonly (readonly [RegExp, Repeat])[] = [
  [words('every (?:single )?day|كل يوم(?! و)|يوميا'), 'DAILY'],
  [words('every week|كل أسبوع|أسبوعيا'), 'WEEKLY'],
  [words('every month|كل شهر|شهريا'), 'MONTHLY'],
];
const AT_THE_END: readonly (readonly [RegExp, Repeat])[] = [
  [/(?<=\s)daily(?=[\s.!]*$)/giu, 'DAILY'],
  [/(?<=\s)weekly(?=[\s.!]*$)/giu, 'WEEKLY'],
  [/(?<=\s)monthly(?=[\s.!]*$)/giu, 'MONTHLY'],
];
/** An end, which a series does not have, or "every day except Friday". */
const NOT_FOR_EVER = words(
  'until|till|except|حتى|ما عدا|عدا|إلا|لمدة|for (?:\\d+|a|one|two|three) (?:days?|weeks?|months?)',
);
/** "The 5th of every month", «يوم 5 من كل شهر». The day alone means nothing without the month. */
const DAY_OF_MONTH = words(
  '(?:on )?(?:the )?(?<date>\\d{1,2})(?:st|nd|rd|th)(?: of)?|(?:في )?يوم (?<day>\\d{1,2})(?: من)?',
);

/** Minutes from now. The longer first. */
const FROM_NOW: readonly (readonly [RegExp, number])[] = [
  [words('بعد ساعة ونصف|in an hour and a half'), 90],
  [words('بعد نصف ساعة|in half an hour'), 30],
  [words('بعد ساعتين'), 120],
  [words('(?:in|بعد) (?<n>\\d{1,3}) ?(?:minutes?|mins?|دقيقة|دقائق)'), 1],
  [words('(?:in|بعد) (?<n>\\d{1,2}) ?(?:hours?|hrs?|ساعة|ساعات)'), 60],
  [words('بعد ساعة|in an hour'), 60],
];

const AT = '(?:في )?(?:تمام )?الساعة |at ';
const TIME = words(
  `(?<at>${AT})?(?:(?<h>\\d{1,2})|(?<word>${ANY_HOUR}))(?::(?<m>[0-5]\\d)| (?<part>والنصف|والربع))?(?: ?(?:(?<am>am|a\\.m\\.|ص|صباحا|فجرا)|(?<pm>pm|p\\.m\\.|م|مساء|عصرا|ظهرا)))?`,
);
const NOON = words('at noon|at midday');

/** Days from today. «اليوم الوطني» and «اليوم العالمي» are names of days, not today. */
const DAYS_ON: readonly (readonly [RegExp, number])[] = [
  [words('بعد غد|بعد بكرة|(?:the )?day after tomorrow'), 2],
  [words('اليوم(?! (?:الوطني|العالمي|التالي))|الليلة|النهارده|today|tonight'), 0],
  [words('(?:يوم )?غدا?|بكرة|بكرا|tomorrow'), 1],
  [words('بعد يومين'), 2],
  [words('بعد أسبوعين'), 14],
  [words('(?:in|بعد) (?<n>\\d{1,3}) (?:days?|أيام|يوما|يوم)'), 1],
  [words('(?:in|بعد) (?<n>\\d{1,2}) (?:weeks?|أسابيع|أسبوعا|أسبوع)'), 7],
  [words('بعد أسبوع|in a week|next week|الأسبوع (?:القادم|المقبل)'), 7],
];

const BEFORE_DATE = `(?:(?:on|by|في|يوم) )*(?:(?:${LONG_DAYS}|${SHORT_DAYS}),? )?`;
const YEAR = '(?:,? (?<year>20\\d\\d))?';
const DATES = [
  words(`${BEFORE_DATE}(?<iso>20\\d\\d-\\d\\d-\\d\\d)`),
  words(`${BEFORE_DATE}(?<date>\\d{1,2})(?:st|nd|rd|th)?(?: of)? (?<month>${ANY_MONTH})${YEAR}`),
  words(`${BEFORE_DATE}(?<month>${ANY_MONTH}) (?<date>\\d{1,2})(?:st|nd|rd|th)?${YEAR}`),
];
/** Black Friday and «الجمعة البيضاء» are offers, not days. */
const LONG_DAY = words(
  `(?:(?:on|by|this|في|يوم) )*(?<next>next )?(?<!black |white )(?<day>${LONG_DAYS})(?! (?:البيضاء|السوداء))(?: (?<coming>القادمة?|المقبلة?))?`,
);
const SHORT_DAY = words(`(?:(?:on|by|this) |(?<next>next ))(?<day>${SHORT_DAYS})`);
const SHORT_DAY_LAST = words(`(?<day>${SHORT_DAYS})(?=[\\s.!]*$)`);

type Groups = Readonly<Record<string, string | undefined>>;

const western = (text: string): string =>
  text.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15));
const plain = (word: string): string =>
  word
    .toLowerCase()
    .replace(/[\u064b-\u0652]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ه$/, 'ة');
const placeIn = (lists: readonly (readonly string[])[], word: string): number =>
  lists.findIndex((names) => names.some((name) => plain(name) === plain(word)));

/** A real day, or null. With no year it is the next one there is. */
function dateOf(groups: Groups, today: string): string | null {
  const real = (day: string) => {
    const at = new Date(`${day}T00:00:00.000Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day ? day : null;
  };
  if (groups['iso']) return real(groups['iso']);
  const month = String(placeIn(MONTHS, groups['month'] ?? '') + 1).padStart(2, '0');
  const rest = `${month}-${(groups['date'] ?? '').padStart(2, '0')}`;
  if (groups['year']) return real(`${groups['year']}-${rest}`);
  const year = Number(today.slice(0, 4));
  const here = `${year}-${rest}`;
  return real(here < today ? `${year + 1}-${rest}` : here);
}

/** The minute of the day a time means, or null when it is only a number. */
function minuteFrom(groups: Groups): number | null {
  const { at, h, word, m, part, am, pm } = groups;
  if (!am && !pm && !m && !at) return null;
  if (word && !at) return null;
  const hour = word ? HOURS.findIndex((name) => plain(name) === plain(word)) + 1 : Number(h);
  const minutes = m ? Number(m) : part ? (plain(part) === 'والنصف' ? 30 : 15) : 0;
  if (am || pm) {
    return hour >= 1 && hour <= 12 ? ((hour % 12) + (pm ? 12 : 0)) * 60 + minutes : null;
  }
  if (hour > 23) return null;
  // "at 5" and "5:30" are the working day's; "05:30" is the morning's.
  const afternoon = hour >= 1 && hour <= 6 && (word !== undefined || h?.length === 1);
  return (hour + (afternoon ? 12 : 0)) * 60 + minutes;
}

/** The next day there is with this number, from today, or from tomorrow when today's has gone. */
function nextDayOfMonth(number: number, today: string, gone: boolean): string | null {
  if (number < 1 || number > 31) return null;
  let day = gone ? shiftDay(today, 1) : today;
  while (Number(day.slice(8)) !== number) day = shiftDay(day, 1);
  return day;
}

/** Nine in the morning, for a reminder with no time of its own. */
const REMINDER_MINUTE = 540;

const titleFrom = (text: string): string =>
  text
    .replace(/\s+([،,.؛;:!?؟)])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s،,.؛;:]+|[\s،,؛;:]+$/g, '');

export function readQuick(line: string, today: string, nowMinute: number): QuickRead {
  let text = ` ${line.replace(/\s+/g, ' ').trim()} `;
  /** Take the first match that `use` accepts out of the line. */
  const cut = (pattern: RegExp, use: (groups: Groups) => boolean): boolean => {
    for (const match of western(text).matchAll(pattern)) {
      if (!use(match.groups ?? {})) continue;
      text = `${text.slice(0, match.index)}${text.slice(match.index + match[0].length)}`;
      return true;
    }
    return false;
  };
  const nextDay = (name: string): string =>
    shiftDay(today, (placeIn(WEEKDAYS, name) - weekdayOf(today) + 7) % 7);

  let date: string | null = null;
  let startMinute: number | null = null;
  let roll: QuickRead['roll'] = 1;

  for (const [pattern, unit] of FROM_NOW) {
    if (startMinute !== null) break;
    cut(pattern, ({ n }) => {
      const minute = nowMinute + unit * Number(n ?? 1);
      date = shiftDay(today, Math.floor(minute / 1440));
      startMinute = minute % 1440;
      roll = 0;
      return true;
    });
  }
  if (startMinute === null) cut(TIME, (groups) => (startMinute = minuteFrom(groups)) !== null);
  if (startMinute === null && cut(NOON, () => true)) startMinute = 720;

  const says = (pattern: RegExp) => [...western(text).matchAll(pattern)].length > 0;
  let repeat: Repeat | null = null;
  let everyDayOf: string | undefined;
  let repeatWords = '';
  if (!says(NOT_FOR_EVER)) {
    const before = text;
    if (cut(EVERY_DAY_OF, ({ day }) => (everyDayOf = day) !== undefined)) repeat = 'WEEKLY';
    for (const [pattern, value] of [...EVERY, ...AT_THE_END]) {
      if (repeat === null && cut(pattern, () => true)) repeat = value;
    }
    // Something else is still said about repeating: it is not one of the three.
    if (repeat !== null && (says(REPEATS) || REPEATS_AT_THE_END.test(text))) {
      repeat = null;
      text = before;
    }
    if (repeat !== null) repeatWords = before;
  }
  const otherRepeat = repeat === null && (says(REPEATS) || REPEATS_AT_THE_END.test(text));
  everyDayOf ??= [...text.matchAll(EVERY_DAY_OF)][0]?.groups?.['day'];
  if (date === null && everyDayOf) {
    date = nextDay(everyDayOf);
    roll = 7;
  }
  if (date === null && repeat === 'MONTHLY') {
    cut(DAY_OF_MONTH, (groups) => {
      const day = Number(groups['date'] ?? groups['day']);
      date = nextDayOfMonth(day, today, (startMinute ?? REMINDER_MINUTE) <= nowMinute);
      roll = 0;
      return date !== null;
    });
  }
  for (const pattern of DATES) {
    if (date === null) cut(pattern, (groups) => (date = dateOf(groups, today)) !== null);
    if (date !== null && !everyDayOf) roll = 0;
  }
  for (const [pattern, unit] of DAYS_ON) {
    if (date !== null) break;
    cut(pattern, ({ n }) => {
      date = shiftDay(today, unit * Number(n ?? 1));
      roll = 0;
      return true;
    });
  }
  for (const pattern of [LONG_DAY, SHORT_DAY, SHORT_DAY_LAST]) {
    if (date !== null) break;
    cut(pattern, ({ day = '', next, coming }) => {
      const found = nextDay(day);
      date = (next || coming) && found === today ? shiftDay(today, 7) : found;
      roll = 7;
      return true;
    });
  }
  return {
    title: titleFrom(text),
    onceTitle: titleFrom(repeatWords || text),
    date,
    startMinute,
    roll,
    repeat,
    otherRepeat,
  };
}

/** What will be saved: a time that has passed is the next time the clock says it. */
export function settleQuick(
  read: QuickRead,
  kind: QuickKind,
  today: string,
  nowMinute: number,
): QuickItem {
  const { roll } = read;
  const repeat = kind === 'REMINDER' ? read.repeat : null;
  const once = read.otherRepeat ? 'other' : read.repeat !== null && repeat === null ? 'kind' : null;
  const startMinute = read.startMinute ?? (kind === 'REMINDER' ? REMINDER_MINUTE : null);
  const needsDay = kind !== 'TASK' || startMinute !== null;
  let date = read.date ?? (needsDay ? today : null);
  const gone = () =>
    date !== null &&
    startMinute !== null &&
    (date < today || (date === today && startMinute <= nowMinute));
  if (roll > 0 && date === today && gone()) date = shiftDay(today, roll);
  const title = once === 'kind' ? read.onceTitle : read.title;
  return { title, date, startMinute, repeat, once, past: kind === 'REMINDER' && gone() };
}
