import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPACE_LAYOUT,
  SPACE_COLUMNS,
  SPACE_WIDTHS,
  parseSpaceLayout,
  type SpaceBox,
} from '../../packages/collaboration/src/space-layout';
import { checklist } from '../../apps/dashboard/src/app/[locale]/my-space/checklist';
import {
  clockText,
  minuteOf,
  monthCells,
  shiftDay,
  shiftMonth,
} from '../../apps/dashboard/src/app/[locale]/my-space/days';
import {
  moveTo,
  nudge,
  pack,
  resizeTo,
  widthFor,
} from '../../apps/dashboard/src/app/[locale]/my-space/grid';
import {
  busyDays,
  dayEntries,
  laneOf,
  snapMinute,
} from '../../apps/dashboard/src/app/[locale]/my-space/timeline';
import type { SpaceItem, SpacePost } from '../../apps/dashboard/src/app/[locale]/my-space/types';
import { formatLocalTime } from '../../packages/content/src/timezone';

/** MY SPACE (D-628) — the page's rules, as rules. */

const overlaps = (a: SpaceBox, b: SpaceBox) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const tidy = (boxes: readonly SpaceBox[]) =>
  boxes.every((a, i) => boxes.every((b, j) => i === j || !overlaps(a, b)));
const at = (boxes: readonly SpaceBox[], id: string) => boxes.find((box) => box.id === id)!;

describe('the layout', () => {
  it('the default is a valid layout, already packed at every width', () => {
    expect(parseSpaceLayout(DEFAULT_SPACE_LAYOUT)).toEqual(DEFAULT_SPACE_LAYOUT);
    for (const width of SPACE_WIDTHS) {
      expect(pack(DEFAULT_SPACE_LAYOUT[width], [], width)).toEqual(DEFAULT_SPACE_LAYOUT[width]);
    }
  });

  it('refuses anything that is not one, and carries over only what it knows', () => {
    const wide = DEFAULT_SPACE_LAYOUT.wide;
    const [first, ...rest] = wide;
    for (const bad of [
      null,
      [],
      'x',
      {},
      { ...DEFAULT_SPACE_LAYOUT, version: 2 },
      { ...DEFAULT_SPACE_LAYOUT, hidden: ['habits'] },
      { ...DEFAULT_SPACE_LAYOUT, hidden: ['day', 'day'] },
      { ...DEFAULT_SPACE_LAYOUT, wide: rest },
      { ...DEFAULT_SPACE_LAYOUT, wide: [first, first, first] },
      { ...DEFAULT_SPACE_LAYOUT, wide: [{ ...first, x: 1 }, ...rest] },
      { ...DEFAULT_SPACE_LAYOUT, wide: [{ ...first, h: 1 }, ...rest] },
      { ...DEFAULT_SPACE_LAYOUT, wide: [{ ...first, h: 2.5 }, ...rest] },
      { ...DEFAULT_SPACE_LAYOUT, wide: [{ ...first, y: 1e9 }, ...rest] },
    ]) {
      expect(parseSpaceLayout(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(
      parseSpaceLayout({
        ...DEFAULT_SPACE_LAYOUT,
        secret: 'text',
        wide: [{ ...first, note: 'text' }, ...rest],
      }),
    ).toEqual(DEFAULT_SPACE_LAYOUT);
  });

  it('one column on a phone, whatever room there is', () => {
    expect(widthFor(1100, 1440)).toBe('wide');
    expect(widthFor(700, 1000)).toBe('medium');
    expect(widthFor(500, 1000)).toBe('narrow');
    expect(widthFor(760, 767)).toBe('narrow');
  });
});

describe('the grid', () => {
  const { wide } = DEFAULT_SPACE_LAYOUT;

  it('never overlaps, leaves its bounds or makes a layout the server refuses, however it is moved', () => {
    for (const width of SPACE_WIDTHS) {
      const columns = SPACE_COLUMNS[width];
      let boxes: SpaceBox[] = [...DEFAULT_SPACE_LAYOUT[width]];
      for (let step = 0; step < 400; step += 1) {
        const id = (['day', 'tasks', 'notes'] as const)[step % 3]!;
        const a = (step * 7) % (columns + 3);
        const b = (step * 11) % 30;
        boxes =
          step % 2 === 0
            ? moveTo(boxes, [], width, id, { x: a, y: b })
            : resizeTo(boxes, [], width, id, { w: a, h: b });
        expect(tidy(boxes), `${width} ${step}`).toBe(true);
        expect(boxes.every((box) => box.x >= 0 && box.x + box.w <= columns)).toBe(true);
        expect(
          parseSpaceLayout({ ...DEFAULT_SPACE_LAYOUT, [width]: boxes }),
          `${width} ${step}`,
        ).not.toBeNull();
      }
    }
  });

  it('a widget dropped above another goes first; one moved by keys passes the next', () => {
    expect(at(moveTo(wide, [], 'wide', 'notes', { x: 5, y: 0 }), 'notes').y).toBe(0);
    const down = nudge(wide, [], 'wide', 'day', { x: 0, y: 1 });
    expect(at(down, 'day').y).toBeGreaterThan(0);
    expect(at(nudge(down, [], 'wide', 'day', { x: 0, y: -1 }), 'day').y).toBe(0);
    expect(nudge(wide, [], 'wide', 'day', { x: 0, y: -1 })).toEqual(wide);
  });

  it('hiding a widget closes its gap, and showing it brings it back as it was', () => {
    const hidden = pack(wide, ['day'], 'wide');
    expect(at(hidden, 'tasks').y).toBe(0);
    expect(at(hidden, 'day')).toEqual(at(wide, 'day'));
  });
});

describe('the timeline', () => {
  it('puts each item one row below the last, and starts again at the top when that is free', () => {
    const start = (start: number) => ({ start, size: 100 });
    expect(laneOf([start(0), start(20), start(40)], 3)).toEqual([0, 1, 2]);
    expect(laneOf([start(0), start(20), start(40), start(200)], 3)).toEqual([0, 1, 2, 0]);
    // No row that fits is free: another opens below.
    expect(laneOf([start(0), start(1), start(2)], 2)).toEqual([0, 1, 2]);
    expect(laneOf([], 0)).toEqual([]);
  });

  it('a drag lands on quarters of an hour, inside the day', () => {
    expect([snapMinute(-50), snapMinute(67), snapMinute(68), snapMinute(1439)]).toEqual([
      0, 60, 75, 1425,
    ]);
  });

  const item = (id: string, more: Partial<SpaceItem> = {}): SpaceItem => ({
    id,
    kind: 'TASK',
    title: id,
    date: '2027-01-10',
    startMinute: null,
    durationMinutes: null,
    important: false,
    doneAt: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    ...more,
  });
  const post = (at: string, workspaceTime: string): SpacePost => ({
    key: `slot-${at}`,
    title: 'Post',
    at,
    workspaceTime,
    state: 'scheduled',
    href: '#',
  });

  it('a post stands at the person’s own time, and says the workspace’s when they differ', () => {
    // 22:30 in Riyadh (UTC+3) is 14:30 the same day in New York, and 04:30 the next in Tokyo.
    const posts = [post('2027-01-10T19:30:00.000Z', '2027-01-10T22:30')];
    const on = (day: string, zone: string) =>
      dayEntries(day, { items: [], reminders: [], posts }, (when) =>
        formatLocalTime(new Date(when), zone),
      ).map((entry) => [entry.minute, entry.type === 'post' && entry.workspaceTime]);
    expect(on('2027-01-10', 'Asia/Riyadh')).toEqual([[1350, null]]);
    expect(on('2027-01-10', 'Asia/Kuwait')).toEqual([[1350, null]]);
    expect(on('2027-01-10', 'America/New_York')).toEqual([[870, '2027-01-10T22:30']]);
    expect(on('2027-01-10', 'Asia/Tokyo')).toEqual([]);
    expect(on('2027-01-11', 'Asia/Tokyo')).toEqual([[270, '2027-01-10T22:30']]);
  });

  it('the day in time order, with any-time items first, and the days that have something', () => {
    const data = {
      items: [
        item('late', { startMinute: 900 }),
        item('any'),
        item('early', { startMinute: 60 }),
        item('other', { date: '2027-01-11' }),
        item('none', { date: null }),
      ],
      reminders: [],
      posts: [],
    };
    const local = (when: string) => when.slice(0, 16);
    expect(dayEntries('2027-01-10', data, local).map((entry) => entry.title)).toEqual([
      'any',
      'early',
      'late',
    ]);
    expect([...busyDays(data, local)].sort()).toEqual(['2027-01-10', '2027-01-11']);
  });

  it('the checklist: today with what is late, later, and done', () => {
    const lists = checklist(
      [
        item('today'),
        item('ticked', { doneAt: '2027-01-10T08:00:00.000Z' }),
        item('starred', { important: true }),
        item('late', { date: '2027-01-08' }),
        item('late and done', { date: '2027-01-08', doneAt: '2027-01-09T08:00:00.000Z' }),
        item('no date', { date: null }),
        item('tomorrow', { date: '2027-01-11' }),
        item('event', { kind: 'EVENT' }),
      ],
      '2027-01-10',
    );
    expect(lists.today.map((task) => task.title)).toEqual(['starred', 'late', 'today', 'ticked']);
    expect(lists.later.map((task) => task.title)).toEqual(['tomorrow', 'no date']);
    expect(lists.done.map((task) => task.title)).toEqual(['ticked', 'late and done']);
  });
});

describe('days and clock times', () => {
  it('cross months, years and leap days', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2028-03-01', -1)).toBe('2028-02-29');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(monthCells('2027-01', 6)).toMatchObject({ lead: 6 });
    expect(monthCells('2027-02', 1).days).toHaveLength(28);
  });

  it('read and write 24-hour times', () => {
    expect([clockText(0), clockText(545), clockText(1440)]).toEqual(['00:00', '09:05', '00:00']);
    expect([minuteOf('09:05'), minuteOf(''), minuteOf('24:00')]).toEqual([545, null, null]);
  });
});
