import { describe, expect, it } from 'vitest';
import {
  lastRepeat,
  nextRepeat,
  repeatsAround,
  repeatsOn,
  type Repeat,
  type RepeatSeries,
} from '@brandspace/shared/repeat';
import { formatLocalTime } from '@brandspace/shared/timezone';

/** D-632 — when a repeating reminder comes. */
const series = (repeat: Repeat, date: string, clock = '09:00'): RepeatSeries => ({
  repeat,
  date,
  minute: Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)),
});

/** The first `count` times, as the person's clock says them. */
const first = (one: RepeatSeries, zone: string, count: number): string[] => {
  const times: string[] = [];
  let at = new Date(Date.parse(`${one.date}T00:00:00Z`) - 2 * 86_400_000);
  for (let i = 0; i < count; i += 1) {
    at = nextRepeat(one, zone, at);
    times.push(formatLocalTime(at, zone));
  }
  return times;
};

describe('month ends', () => {
  it('the 31st is the last day of a shorter month, and the 31st again after it', () => {
    expect(first(series('MONTHLY', '2027-01-31'), 'UTC', 5)).toEqual([
      '2027-01-31T09:00',
      '2027-02-28T09:00',
      '2027-03-31T09:00',
      '2027-04-30T09:00',
      '2027-05-31T09:00',
    ]);
  });

  it('is 29 February in a leap year', () => {
    expect(first(series('MONTHLY', '2027-12-31'), 'UTC', 3).at(-1)).toBe('2028-02-29T09:00');
  });

  it('one begun on 29 February stays on the 29th, and is the 28th the February after', () => {
    const days = first(series('MONTHLY', '2028-02-29'), 'UTC', 14).map((at) => at.slice(0, 10));
    expect([days[0], days[1], days[2], days[12], days[13]]).toEqual([
      '2028-02-29',
      '2028-03-29',
      '2028-04-29',
      '2029-02-28',
      '2029-03-29',
    ]);
  });

  it('daily and weekly go through 29 February', () => {
    expect(first(series('DAILY', '2028-02-28'), 'UTC', 3)).toEqual([
      '2028-02-28T09:00',
      '2028-02-29T09:00',
      '2028-03-01T09:00',
    ]);
    expect(first(series('WEEKLY', '2028-02-22'), 'UTC', 3).at(-1)).toBe('2028-03-07T09:00');
  });
});

describe('the clocks change', () => {
  // New York 2027: forward on 14 March at 02:00, back on 7 November at 02:00.
  const NY = 'America/New_York';

  it('nine o’clock stays nine o’clock across both', () => {
    for (const day of ['2027-03-13', '2027-11-06']) {
      const daily = series('DAILY', day);
      expect(first(daily, NY, 3).map((at) => at.slice(11))).toEqual(['09:00', '09:00', '09:00']);
    }
    const one = nextRepeat(series('DAILY', '2027-03-13'), NY, new Date('2027-03-13T00:00:00Z'));
    const two = nextRepeat(series('DAILY', '2027-03-13'), NY, one);
    expect(two.getTime() - one.getTime()).toBe(23 * 3_600_000);
  });

  it('a time the clock skips is an hour later that day, and itself again the next', () => {
    expect(first(series('DAILY', '2027-03-13', '02:30'), NY, 3)).toEqual([
      '2027-03-13T02:30',
      '2027-03-14T03:30',
      '2027-03-15T02:30',
    ]);
  });

  it('a time the clock says twice comes once, the first time', () => {
    const daily = series('DAILY', '2027-11-06', '01:30');
    const times: string[] = [];
    let at = new Date('2027-11-06T00:00:00Z');
    for (let i = 0; i < 3; i += 1) times.push((at = nextRepeat(daily, NY, at)).toISOString());
    expect(times).toEqual([
      '2027-11-06T05:30:00.000Z',
      '2027-11-07T05:30:00.000Z',
      '2027-11-08T06:30:00.000Z',
    ]);
    // Between the two 01:30s, the next is tomorrow's.
    const between = new Date('2027-11-07T06:00:00Z');
    expect(nextRepeat(daily, NY, between).toISOString()).toBe('2027-11-08T06:30:00.000Z');
    expect(lastRepeat(daily, NY, between)?.toISOString()).toBe('2027-11-07T05:30:00.000Z');
  });
});

describe('after days of silence', () => {
  it('the last time that has come, and one after now', () => {
    const daily = series('DAILY', '2027-01-01');
    const now = new Date('2027-01-20T12:00:00Z');
    expect(lastRepeat(daily, 'UTC', now)?.toISOString()).toBe('2027-01-20T09:00:00.000Z');
    expect(nextRepeat(daily, 'UTC', now).toISOString()).toBe('2027-01-21T09:00:00.000Z');
  });

  it('a time is its own last, never its own next; before the first there is none', () => {
    const weekly = series('WEEKLY', '2027-01-04');
    const at = new Date('2027-01-11T09:00:00Z');
    expect(lastRepeat(weekly, 'UTC', at)).toEqual(at);
    expect(nextRepeat(weekly, 'UTC', at).toISOString()).toBe('2027-01-18T09:00:00.000Z');
    expect(lastRepeat(weekly, 'UTC', new Date('2027-01-04T08:59:00Z'))).toBeNull();
  });

  it('in every zone and season, last ≤ now < next with nothing between them', () => {
    for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Africa/Cairo', 'UTC']) {
      for (const repeat of ['DAILY', 'WEEKLY', 'MONTHLY'] as const) {
        const one = series(repeat, '2026-12-31', '00:30');
        for (let hour = 0; hour < 24 * 420; hour += 29) {
          const now = new Date(Date.parse('2027-01-02T00:00:00Z') + hour * 3_600_000);
          const last = lastRepeat(one, zone, now);
          const next = nextRepeat(one, zone, now);
          expect(last && last <= now && now < next).toBe(true);
          expect(nextRepeat(one, zone, last!)).toEqual(next);
        }
      }
    }
  });
});

it('which days it falls on', () => {
  const monthly = series('MONTHLY', '2027-01-31');
  const days = ['2026-12-31', '2027-01-31', '2027-02-27', '2027-02-28', '2027-03-28', '2027-03-31'];
  expect(days.map((day) => repeatsOn(monthly, day))).toEqual([
    false,
    true,
    false,
    true,
    false,
    true,
  ]);
  expect(repeatsAround(monthly, 'UTC', '2027-03-01').map((at) => at.toISOString())).toEqual([
    '2027-02-28T09:00:00.000Z',
  ]);
});
