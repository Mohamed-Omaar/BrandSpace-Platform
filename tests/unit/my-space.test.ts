import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPACE_LAYOUT,
  SPACE_COLUMNS,
  SPACE_WIDTHS,
  SPACE_WIDGETS,
  parseSpaceLayout,
  storedSpaceLayout,
  type SpaceBox,
  type SpaceLayout,
  type SpaceWidgetId,
} from '../../packages/collaboration/src/space-layout';
import { webAddress } from '../../packages/collaboration/src/web-address';
import {
  PERSONAL_UNDO_MS,
  openPersonalUndo,
  signPersonalUndo,
} from '../../packages/collaboration/src/personal-undo';
import { parseSpaceLayout as parseAsStage1 } from './fixtures/space-layout-stage-1';
import {
  DEFAULT_SPACE_LAYOUT as STAGE_2_DEFAULT,
  parseSpaceLayout as parseAsStage2,
  storedSpaceLayout as storedByStage2,
} from './fixtures/space-layout-stage-2';
import { checklist } from '../../apps/dashboard/src/app/[locale]/my-space/checklist';
import {
  clockText,
  minuteOf,
  monthCells,
  shiftDay,
  shiftMonth,
} from '../../apps/dashboard/src/app/[locale]/my-space/days';
import {
  FOCUS_START,
  PHASE_MS,
  focusClock,
  leftOf,
  parseFocus,
  paused,
  settled,
  started,
} from '../../apps/dashboard/src/app/[locale]/my-space/focus';
import { lastSevenDays, streakOf } from '../../apps/dashboard/src/app/[locale]/my-space/streak';
import {
  moveTo,
  nudge,
  pack,
  resizeTo,
  widthFor,
} from '../../apps/dashboard/src/app/[locale]/my-space/grid';
import {
  awaited,
  busyDays,
  dayEntries,
  laneOf,
  snapMinute,
} from '../../apps/dashboard/src/app/[locale]/my-space/timeline';
import type {
  SpaceItem,
  SpacePost,
  SpaceProject,
  SpaceReminder,
} from '../../apps/dashboard/src/app/[locale]/my-space/types';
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
      { ...DEFAULT_SPACE_LAYOUT, version: 4 },
      { ...DEFAULT_SPACE_LAYOUT, version: 2 },
      { ...DEFAULT_SPACE_LAYOUT, version: 1 },
      { ...DEFAULT_SPACE_LAYOUT, hidden: ['weather'] },
      { ...DEFAULT_SPACE_LAYOUT, hidden: ['day', 'day'] },
      { ...DEFAULT_SPACE_LAYOUT, wide: rest },
      { ...DEFAULT_SPACE_LAYOUT, wide: [first, first, first] },
      { ...DEFAULT_SPACE_LAYOUT, wide: [{ ...first, x: 5 }, ...rest] },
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

/** A row as stage 1 saved it on staging: moved, resized, and with the notes hidden. */
const SAVED_BY_STAGE_1 = {
  version: 1,
  hidden: ['notes'],
  wide: [
    { id: 'day', x: 0, y: 10, w: 12, h: 11 },
    { id: 'tasks', x: 7, y: 0, w: 5, h: 10 },
    { id: 'notes', x: 5, y: 8, w: 7, h: 9 },
  ],
  medium: [
    { id: 'day', x: 0, y: 0, w: 6, h: 8 },
    { id: 'tasks', x: 0, y: 8, w: 3, h: 9 },
    { id: 'notes', x: 3, y: 8, w: 3, h: 9 },
  ],
  narrow: [
    { id: 'day', x: 0, y: 9, w: 1, h: 9 },
    { id: 'tasks', x: 0, y: 0, w: 1, h: 9 },
    { id: 'notes', x: 0, y: 18, w: 1, h: 9 },
  ],
} as const;
const FIRST = ['day', 'tasks', 'notes'];
const NEWER = SPACE_WIDGETS.filter((id) => !FIRST.includes(id));

describe('a layout saved by stage 1', () => {
  it('is one stage 1 reads, and keeps every place, size and hidden widget', () => {
    expect(parseAsStage1(SAVED_BY_STAGE_1)).toEqual(SAVED_BY_STAGE_1);
    const layout = parseSpaceLayout(SAVED_BY_STAGE_1)!;
    expect(layout.version).toBe(3);
    expect(layout.hidden).toEqual(['notes']);
    for (const width of SPACE_WIDTHS) {
      const old = layout[width].filter((box) => FIRST.includes(box.id));
      expect(old).toEqual(SAVED_BY_STAGE_1[width]);
      const bottom = Math.max(...old.map((box) => box.y + box.h));
      const added = layout[width].filter((box) => !FIRST.includes(box.id));
      expect(added.map((box) => box.id).sort()).toEqual([...NEWER].sort());
      expect(added.every((box) => box.y >= bottom)).toBe(true);
      expect(tidy(added)).toBe(true);
    }
    expect(parseSpaceLayout(layout)).toEqual(layout);
  });

  it('the lowest one there can be still upgrades to one that can be saved', () => {
    const low = (box: { readonly id: string }) => ({ ...box, y: 72, h: 24 });
    const layout = parseSpaceLayout({
      ...SAVED_BY_STAGE_1,
      wide: SAVED_BY_STAGE_1.wide.map(low),
      medium: SAVED_BY_STAGE_1.medium.map(low),
      narrow: SAVED_BY_STAGE_1.narrow.map(low),
    })!;
    expect(parseSpaceLayout(layout)).toEqual(layout);
    expect(parseSpaceLayout(storedSpaceLayout(layout))).toEqual(layout);
  });

  it('sent by a page still open from stage 1, leaves the newer widgets as they were', () => {
    const last = { ...DEFAULT_SPACE_LAYOUT, hidden: ['focus', 'day'] } as SpaceLayout;
    const layout = parseSpaceLayout(SAVED_BY_STAGE_1, last)!;
    expect(layout.hidden).toEqual(['notes', 'focus']);
  });
});

const SECOND = STAGE_2_DEFAULT.wide.map((box) => box.id as string);

describe('a layout saved by stage 2', () => {
  // Moved, resized and with two hidden, as a person may have left it on staging.
  const mine = {
    ...STAGE_2_DEFAULT,
    hidden: ['notes', 'habits'] as const,
    wide: STAGE_2_DEFAULT.wide.map((box) =>
      box.id === 'focus' ? { ...box, x: 0, y: 30, w: 6, h: 12 } : box,
    ),
  };
  const row: unknown = JSON.parse(JSON.stringify(storedByStage2(mine)));

  it('keeps every place, size and hidden widget, with the new ones below, shown', () => {
    expect(parseAsStage2(row)).toEqual(mine);
    const layout = parseSpaceLayout(row)!;
    expect(layout.version).toBe(3);
    expect(layout.hidden).toEqual(mine.hidden);
    for (const width of SPACE_WIDTHS) {
      const old = layout[width].filter((box) => SECOND.includes(box.id));
      expect(old).toEqual(mine[width]);
      const bottom = Math.max(...old.map((box) => box.y + box.h));
      const added = layout[width].filter((box) => !SECOND.includes(box.id));
      expect(added.map((box) => box.id).sort()).toEqual(['reminders', 'today']);
      expect(added.every((box) => box.y >= bottom)).toBe(true);
      expect(tidy(added)).toBe(true);
    }
    expect(parseSpaceLayout(storedSpaceLayout(layout))).toEqual(layout);
  });

  it('sent by a page still open from stage 2, leaves the newer widgets as they were', () => {
    const last = { ...DEFAULT_SPACE_LAYOUT, hidden: ['today', 'day'] } as SpaceLayout;
    expect(parseSpaceLayout(mine, last)!.hidden).toEqual(['notes', 'habits', 'today']);
  });

  it('the lowest one there can be still upgrades to one that can be saved', () => {
    const low = (box: SpaceBox) => ({ ...box, y: 144, h: 24 });
    const layout = parseSpaceLayout({
      ...STAGE_2_DEFAULT,
      wide: STAGE_2_DEFAULT.wide.map(low),
      medium: STAGE_2_DEFAULT.medium.map(low),
      narrow: STAGE_2_DEFAULT.narrow.map(low),
    })!;
    expect(parseSpaceLayout(storedSpaceLayout(layout))).toEqual(layout);
  });
});

describe('a layout saved by this release', () => {
  const same = { ...DEFAULT_SPACE_LAYOUT };
  const upsideDown = {
    ...DEFAULT_SPACE_LAYOUT,
    narrow: SPACE_WIDGETS.map((id, index) => ({
      id,
      x: 0,
      y: (SPACE_WIDGETS.length - 1 - index) * 24,
      w: 1,
      h: 24,
    })),
  };
  const hide = (...hidden: SpaceWidgetId[]) => ({ ...DEFAULT_SPACE_LAYOUT, hidden });
  it.each<[string, SpaceLayout]>([
    ['as it comes', same],
    ['with a new widget hidden', hide('habits')],
    ['with every new widget hidden', hide('today', 'reminders', 'projects', 'habits', 'focus')],
    ['with an old and a new one hidden', hide('notes', 'focus')],
    ['with all of them hidden', hide(...SPACE_WIDGETS)],
    ['with everything tall and the old ones last', upsideDown],
    ['with the old ones last and hidden', { ...upsideDown, hidden: ['day', 'tasks', 'focus'] }],
  ])('%s: comes back whole, and stage 1 still reads it', (_name, layout) => {
    // Through JSON, as the column does.
    const row: unknown = JSON.parse(JSON.stringify(storedSpaceLayout(layout)));
    expect(parseSpaceLayout(row)).toEqual(layout);
    const before = parseAsStage1(row);
    expect(before).not.toBeNull();
    expect(before!.hidden).toEqual(layout.hidden.filter((id) => FIRST.includes(id)));
    for (const width of SPACE_WIDTHS) {
      const sizes = (boxes: readonly { id: string; w: number; h: number }[]) =>
        Object.fromEntries(
          boxes.filter((box) => FIRST.includes(box.id)).map(({ id, w, h }) => [id, [w, h]]),
        );
      expect(sizes(before![width])).toEqual(sizes(layout[width]));
    }
    // And what stage 1 then saves over it is read here again.
    expect(parseSpaceLayout(before)).not.toBeNull();

    // Stage 2 reads its six in full, not only the first three.
    const second = parseAsStage2(row)!;
    expect(second.hidden).toEqual(layout.hidden.filter((id) => SECOND.includes(id)));
    for (const width of SPACE_WIDTHS) {
      const known = layout[width].filter((box) => SECOND.includes(box.id));
      expect(second[width]).toEqual(pack(known, [], width));
    }
    const again = parseSpaceLayout(JSON.parse(JSON.stringify(storedByStage2(second))))!;
    for (const width of SPACE_WIDTHS) {
      expect(again[width].filter((box) => SECOND.includes(box.id))).toEqual(second[width]);
    }
  });

  it('however it was moved, the earlier releases read it', () => {
    for (const width of SPACE_WIDTHS) {
      let boxes: SpaceBox[] = [...DEFAULT_SPACE_LAYOUT[width]];
      for (let step = 0; step < 300; step += 1) {
        const id = SPACE_WIDGETS[(step * 5) % SPACE_WIDGETS.length]!;
        const hidden = SPACE_WIDGETS.filter((_id, index) => (step >> index) % 2 === 1);
        const to = { x: (step * 7) % 13, y: (step * 11) % 90 };
        boxes =
          step % 3 === 0
            ? resizeTo(boxes, hidden, width, id, { w: to.x, h: to.y % 25 })
            : moveTo(boxes, hidden, width, id, to);
        const layout: SpaceLayout = { ...DEFAULT_SPACE_LAYOUT, hidden, [width]: boxes };
        expect(parseSpaceLayout(layout), `${width} ${step}`).not.toBeNull();
        const row = storedSpaceLayout(layout);
        expect(parseAsStage1(row), `${width} ${step}`).not.toBeNull();
        expect(parseAsStage2(row['v2']), `${width} ${step}`).not.toBeNull();
      }
    }
  });
});

describe('the grid', () => {
  const { wide } = DEFAULT_SPACE_LAYOUT;

  it('never overlaps, leaves its bounds or makes a layout the server refuses, however it is moved', () => {
    for (const width of SPACE_WIDTHS) {
      const columns = SPACE_COLUMNS[width];
      let boxes: SpaceBox[] = [...DEFAULT_SPACE_LAYOUT[width]];
      for (let step = 0; step < 400; step += 1) {
        const id = SPACE_WIDGETS[step % SPACE_WIDGETS.length]!;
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
    const down = nudge(wide, [], 'wide', 'today', { x: 0, y: 1 });
    expect(at(down, 'today').y).toBeGreaterThan(0);
    expect(at(nudge(down, [], 'wide', 'today', { x: 0, y: -1 }), 'today').y).toBe(0);
    expect(nudge(wide, [], 'wide', 'today', { x: 0, y: -1 })).toEqual(wide);
  });

  it('hiding a widget closes its gap, and showing it brings it back as it was', () => {
    const hidden = pack(wide, ['today'], 'wide');
    expect(at(hidden, 'tasks').y).toBe(0);
    expect(at(hidden, 'today')).toEqual(at(wide, 'today'));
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
    projectId: null,
    doneAt: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    ...more,
  });
  const project = (name: string, goalDate: string | null): SpaceProject => ({
    id: name,
    name,
    goal: '',
    goalDate,
    colour: 'purple',
    links: [],
    pictures: [],
    createdAt: '2027-01-01T00:00:00.000Z',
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
      dayEntries(day, { items: [], reminders: [], posts, projects: [] }, (when) =>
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
      projects: [project('goal', '2027-01-10'), project('no date', null)],
    };
    const local = (when: string) => when.slice(0, 16);
    expect(dayEntries('2027-01-10', data, local).map((entry) => entry.title)).toEqual([
      'any',
      'goal',
      'early',
      'late',
    ]);
    const busy = busyDays(data, local);
    expect(
      ['2027-01-09', '2027-01-10', '2027-01-11', '2027-01-12'].map((d) => busy.has(d)),
    ).toEqual([false, true, true, false]);
  });

  it('a project’s goal date is a day in the picker, whatever else is on it', () => {
    const data = {
      items: [],
      reminders: [],
      posts: [],
      projects: [project('goal', '2027-02-03')],
    };
    const busy = busyDays(data, (when) => when);
    expect([busy.has('2027-02-03'), busy.has('2027-02-04')]).toEqual([true, false]);
    expect(dayEntries('2027-02-04', data, (when) => when)).toEqual([]);
  });

  describe('a reminder that repeats (D-632)', () => {
    const daily = (more: Partial<SpaceReminder> = {}): SpaceReminder => ({
      noteId: 'n',
      title: 'Post',
      at: '2027-01-10T09:00:00.000Z',
      timeZone: 'UTC',
      state: 'PENDING',
      repeat: {
        repeat: 'DAILY',
        date: '2027-01-10',
        minute: 540,
        nextAt: '2027-01-11T09:00:00.000Z',
      },
      ...more,
    });
    const local = (when: string) => when.slice(0, 16);
    const on = (day: string, reminder: SpaceReminder, clock = local) =>
      dayEntries(day, { items: [], reminders: [reminder], posts: [], projects: [] }, clock).map(
        (entry) => entry.type === 'reminder' && [entry.minute, entry.reminder.state, entry.coming],
      );

    it('stands on every day it will come, and its later times are not dragged', () => {
      expect(on('2027-01-09', daily())).toEqual([]);
      expect(on('2027-01-10', daily())).toEqual([[540, 'PENDING', false]]);
      expect(on('2027-01-11', daily())).toEqual([[540, 'PENDING', true]]);
      expect(on('2027-05-20', daily())).toEqual([[540, 'PENDING', true]]);
      const data = { items: [], reminders: [daily()], posts: [], projects: [] };
      expect(busyDays(data, local).has('2027-05-20')).toBe(true);
      expect(busyDays(data, local).has('2027-01-09')).toBe(false);
    });

    it('done is this time only: the next is the one waited for', () => {
      const done = daily({ state: 'DONE' });
      expect(on('2027-01-10', done)).toEqual([[540, 'DONE', false]]);
      expect(awaited(done)).toMatchObject({ at: '2027-01-11T09:00:00.000Z', state: 'PENDING' });
      expect(awaited(daily())).toEqual(daily());
      expect(awaited(daily({ state: 'SENT' })).state).toBe('SENT');
      expect(awaited(daily({ state: 'DONE', repeat: null })).state).toBe('DONE');
    });

    it('put off past its next time, it is there once', () => {
      const late = daily({ at: '2027-01-11T10:00:00.000Z' });
      expect(on('2027-01-11', late)).toEqual([[540, 'PENDING', true]]);
      expect(awaited(late).at).toBe('2027-01-11T09:00:00.000Z');
      // Put off within its own day it is both: today's, later, and tomorrow's.
      const within = daily({ at: '2027-01-10T15:00:00.000Z' });
      expect(on('2027-01-10', within)).toEqual([[900, 'PENDING', false]]);
      expect(on('2027-01-11', within)).toEqual([[540, 'PENDING', true]]);
    });

    it('for someone far from its zone it stands on their own day', () => {
      const tokyo = (when: string) => formatLocalTime(new Date(when), 'Asia/Tokyo');
      const evening = daily({
        at: '2027-01-10T20:00:00.000Z',
        repeat: {
          repeat: 'WEEKLY',
          date: '2027-01-10',
          minute: 1200,
          nextAt: '2027-01-17T20:00:00.000Z',
        },
      });
      expect(on('2027-01-18', evening, tokyo)).toEqual([[300, 'PENDING', true]]);
      expect(on('2027-01-17', evening, tokyo)).toEqual([]);
    });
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

describe('a habit’s streak', () => {
  const today = '2027-03-02';
  const habit = (days: string[], before = 0) => ({ since: '2027-02-23', days, before });

  it('ends today, or yesterday while today is not marked yet', () => {
    expect(streakOf(habit([]), today)).toBe(0);
    expect(streakOf(habit(['2027-03-02']), today)).toBe(1);
    expect(streakOf(habit(['2027-02-28', '2027-03-01']), today)).toBe(2);
    expect(streakOf(habit(['2027-02-28', '2027-03-01', '2027-03-02']), today)).toBe(3);
    // A day missed ends it.
    expect(streakOf(habit(['2027-02-27', '2027-02-28']), today)).toBe(0);
    expect(streakOf(habit(['2027-02-27', '2027-02-28', '2027-03-02']), today)).toBe(1);
  });

  it('goes on into the days before the page’s only when it reaches them', () => {
    const all = Array.from({ length: 8 }, (_unused, index) => shiftDay('2027-02-23', index));
    expect(streakOf(habit(all, 30), today)).toBe(38);
    expect(streakOf(habit(all.slice(0, -1), 30), today)).toBe(37);
    expect(streakOf(habit(all.slice(1), 30), today)).toBe(7);
  });

  it('the seven days are today and the six before it', () => {
    const days = lastSevenDays(today);
    expect([days.length, days[0], days[6]]).toEqual([7, '2027-02-24', today]);
  });
});

describe('the focus timer', () => {
  const now = 1_800_000_000_000;

  it('counts by its end time, so a slow tab or a reload changes nothing', () => {
    const running = started(FOCUS_START, now);
    expect(leftOf(running, now + 60_000)).toBe(24 * 60_000);
    const reloaded = parseFocus(JSON.stringify(running));
    expect(leftOf(reloaded, now + 20 * 60_000)).toBe(5 * 60_000);
    // Started twice is started once.
    expect(started(running, now + 5_000)).toBe(running);
  });

  it('pauses and goes on from where it was', () => {
    const held = paused(started(FOCUS_START, now), now + 61_000);
    expect(held).toEqual({ phase: 'focus', endsAt: null, leftMs: 24 * 60_000 - 1_000 });
    expect(leftOf(held, now + 9e9)).toBe(held.leftMs);
    expect(leftOf(started(held, now + 1e6), now + 1e6)).toBe(held.leftMs);
  });

  it('when one period ends the next is ready, and waits', () => {
    const running = started(FOCUS_START, now);
    expect(settled(running, now + PHASE_MS.focus - 1)).toBe(running);
    const rest = settled(running, now + 9e9);
    expect(rest).toEqual({ phase: 'break', endsAt: null, leftMs: 5 * 60_000 });
    expect(settled(started(rest, now), now + PHASE_MS.break)).toEqual(FOCUS_START);
  });

  it('a clock set back never shows more than a whole period, and anything unreadable starts again', () => {
    expect(leftOf(started(FOCUS_START, now), now - 9e9)).toBe(PHASE_MS.focus);
    for (const text of [
      null,
      '',
      '{',
      '[]',
      '{"phase":"nap","leftMs":1}',
      '{"phase":"focus"}',
      '{"phase":"focus","leftMs":0}',
      '{"phase":"break","leftMs":600000}',
      '{"phase":"focus","leftMs":1000,"endsAt":"soon"}',
    ]) {
      expect(parseFocus(text), String(text)).toEqual(FOCUS_START);
    }
  });

  it('reads as minutes and seconds', () => {
    expect([1_500_000, 1_499_999, 59_001, 1, 0].map(focusClock)).toEqual([
      '25:00',
      '25:00',
      '01:00',
      '00:01',
      '00:00',
    ]);
  });
});

describe('a project’s link', () => {
  it('is a web address and nothing else', () => {
    expect(webAddress(' https://example.com/a b?c=1#d ')).toBe('https://example.com/a%20b?c=1#d');
    expect(webAddress('HTTP://Example.com')).toBe('http://example.com/');
    expect(webAddress('example.com/plan')).toBe('https://example.com/plan');
    expect(webAddress('مثال.com')).toMatch(/^https:\/\/xn--/);
    for (const bad of [
      '',
      'plan',
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)//a.b',
      ' data:text/html,x.y',
      'mailto:a@example.com',
      'ftp://example.com',
      'file:///etc/hosts',
      '//example.com',
      'https://',
      'https://name:word@example.com',
      `https://example.com/${'a'.repeat(2048)}`,
      null,
      { href: 'https://example.com' },
    ]) {
      expect(webAddress(bad), String(bad)).toBeNull();
    }
  });
});

describe('what Undo gives back', () => {
  const key = 'k'.repeat(40);
  const id = '11111111-1111-4111-8111-111111111111';
  const scope = { workspaceId: 'w', ownerUserId: 'me' };
  const now = new Date('2027-01-10T10:00:00.000Z');
  const habit = { id, name: 'Read', createdAt: now.toISOString(), days: ['2020-01-01'] };
  const receipt = signPersonalUndo(key, scope, now, 'habit', habit);

  it('is what was signed, for the same person, workspace and kind, for a short time', () => {
    expect(openPersonalUndo(key, scope, now, 'habit', receipt)).toEqual(habit);
    const later = new Date(now.getTime() + PERSONAL_UNDO_MS);
    expect(openPersonalUndo(key, scope, later, 'habit', receipt)).toBeNull();
    expect(openPersonalUndo(key, scope, now, 'link', receipt)).toBeNull();
    for (const other of [
      { ...scope, workspaceId: 'v' },
      { ...scope, ownerUserId: 'you' },
    ]) {
      expect(openPersonalUndo(key, other, now, 'habit', receipt)).toBeNull();
    }
  });

  it('with a day added, or signed by anything else, is nothing', () => {
    const [body = '', mark = ''] = receipt.split('.');
    const read = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as unknown[];
    (read[4] as { days: string[] }).days.push('2020-01-02');
    const changed = Buffer.from(JSON.stringify(read)).toString('base64url');
    const forged = signPersonalUndo('x'.repeat(40), scope, now, 'habit', habit);
    for (const bad of [`${changed}.${mark}`, forged, body, `${body}.`, `${receipt}.x`, '', null]) {
      expect(openPersonalUndo(key, scope, now, 'habit', bad), String(bad)).toBeNull();
    }
  });
});
