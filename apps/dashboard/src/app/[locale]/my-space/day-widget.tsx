'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarIcon,
  ChevronEndIcon,
  ChevronStartIcon,
  PrototypeIcon,
  useDismissOnOutsidePointer,
  useMeasuredStyle,
  useOverlayBehaviour,
  usePressDrag,
} from '@brandspace/ui';
import { clockText, monthCells, shiftDay, shiftMonth, splitLocal } from './days';
import { DAY_MINUTES, entryWidth, laneOf, snapMinute, type DayEntry } from './timeline';
import type { SpaceItem, SpaceReminder } from './types';
import { SHORT_DAY, dayText, say, type Words } from './words';

/**
 * MY SPACE (D-628) — THE DAY: hours across, and each thing one row below the
 * last, in time order. A line stands at the current time. An item's own time
 * changes by dragging it (`usePressDrag`), or in its form, which needs no drag.
 * The workspace's posts stand among them, read only.
 */

/** An hour's width, and the space before midnight and after it. */
const HOUR_PX = 84;
const HOUR_PX_NARROW = 70;
const PAD_PX = 30;
const HEAD_PX = 34;
const LANE_PX = 54;

export function DayActions({
  day,
  today,
  busy,
  weekStartsOn,
  locale,
  t,
  onDay,
  onMonth,
  onAdd,
}: {
  readonly day: string;
  readonly today: string;
  readonly busy: Pick<ReadonlySet<string>, 'has'>;
  readonly weekStartsOn: number;
  readonly locale: string;
  readonly t: Words;
  readonly onDay: (day: string) => void;
  /** The picker shows this month: load it, for its dots. */
  readonly onMonth: (month: string) => void;
  readonly onAdd: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(day.slice(0, 7));
  const wrap = useRef<HTMLDivElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const close = () => setOpen(false);
  const entry = useOverlayBehaviour({ open, onClose: close, containerRef: panel, trap: false });
  useDismissOnOutsidePointer(wrap, open, close, entry);
  const show = (next: string) => {
    setMonth(next);
    onMonth(next);
  };
  const { lead, days } = monthCells(month, weekStartsOn);

  return (
    <>
      {day === today ? null : (
        <button
          type="button"
          className="bsp-btn bsp-sm bsp-sec"
          onClick={() => onDay(today)}
          data-testid="my-space-today"
        >
          {t['mySpace.day.today']}
        </button>
      )}
      <button
        type="button"
        className="bsp-ms-ib"
        aria-label={t['mySpace.day.previous']}
        onClick={() => onDay(shiftDay(day, -1))}
        data-testid="my-space-previous"
      >
        <ChevronStartIcon size={16} />
      </button>
      <button
        type="button"
        className="bsp-ms-ib"
        aria-label={t['mySpace.day.next']}
        onClick={() => onDay(shiftDay(day, 1))}
        data-testid="my-space-next"
      >
        <ChevronEndIcon size={16} />
      </button>
      <div ref={wrap} className="bsp-ms-pick">
        <button
          type="button"
          className="bsp-ms-ib"
          aria-label={t['mySpace.day.pick']}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            if (!open) show(day.slice(0, 7));
            setOpen(!open);
          }}
          data-testid="my-space-pick"
        >
          <CalendarIcon size={16} />
        </button>
        {open ? (
          <div
            ref={panel}
            role="dialog"
            aria-label={t['mySpace.day.pick']}
            className="bsp-menu bsp-ms-month"
            data-testid="my-space-picker"
          >
            <div className="bsp-ms-month-head">
              <button
                type="button"
                className="bsp-ms-ib"
                aria-label={t['mySpace.day.previousMonth']}
                onClick={() => show(shiftMonth(month, -1))}
                data-testid="my-space-previous-month"
              >
                <ChevronStartIcon size={16} />
              </button>
              <strong aria-live="polite">
                {dayText(locale, `${month}-01`, { month: 'long', year: 'numeric' })}
              </strong>
              <button
                type="button"
                className="bsp-ms-ib"
                aria-label={t['mySpace.day.nextMonth']}
                onClick={() => show(shiftMonth(month, 1))}
                data-testid="my-space-next-month"
              >
                <ChevronEndIcon size={16} />
              </button>
            </div>
            <div className="bsp-ms-month-grid">
              {Array.from({ length: 7 }, (_unused, index) => (
                <span key={index} className="bsp-ms-wd" aria-hidden="true">
                  {t[`calendar.wd.${(weekStartsOn + index) % 7}`]}
                </span>
              ))}
              {Array.from({ length: lead }, (_unused, index) => (
                <span key={`blank-${index}`} />
              ))}
              {days.map((date) => (
                <button
                  key={date}
                  type="button"
                  className="bsp-ms-date"
                  aria-pressed={date === day}
                  aria-current={date === today ? 'date' : undefined}
                  aria-label={`${dayText(locale, date)}${
                    busy.has(date) ? ` · ${t['mySpace.day.hasItems']}` : ''
                  }`}
                  data-busy={busy.has(date) ? '' : undefined}
                  onClick={() => {
                    onDay(date);
                    close();
                  }}
                  data-testid={`my-space-date-${date}`}
                >
                  {Number(date.slice(8))}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="bsp-ms-ib"
        aria-label={t['mySpace.day.add']}
        onClick={onAdd}
        data-testid="my-space-add"
      >
        <PrototypeIcon glyph="plus" size={16} />
      </button>
    </>
  );
}

export function DayTimeline({
  day,
  nowMinute,
  entries,
  narrow,
  locale,
  zone,
  zoneDiffers,
  t,
  onAddAt,
  onEdit,
  onToggle,
  onNote,
  onProject,
  onMove,
}: {
  readonly day: string;
  /** Minutes after midnight, when `day` is today. */
  readonly nowMinute: number | null;
  readonly entries: readonly DayEntry[];
  readonly narrow: boolean;
  readonly locale: string;
  readonly zone: string;
  readonly zoneDiffers: boolean;
  readonly t: Words;
  readonly onAddAt: (minute: number) => void;
  readonly onEdit: (item: SpaceItem) => void;
  readonly onToggle: (item: SpaceItem) => void;
  readonly onNote: (noteId: string) => void;
  readonly onProject: (projectId: string) => void;
  readonly onMove: (entry: DayEntry, minute: number) => void;
}) {
  const hour = narrow ? HOUR_PX_NARROW : HOUR_PX;
  const scroller = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = useState(0);
  const [held, setHeld] = useState<{ readonly key: string; readonly minute: number } | null>(null);
  const grab = useRef<{ readonly entry: DayEntry; offset: number | null } | null>(null);
  const panFrom = useRef(0);
  const xOf = (minute: number) => PAD_PX + (minute / 60) * hour;

  const timed = useMemo(() => entries.filter((entry) => entry.minute !== null), [entries]);
  const anyTime = entries.filter((entry) => entry.minute === null);
  const widths = timed.map((entry) => entryWidth(entry, hour));
  const fit = Math.floor((height - HEAD_PX) / LANE_PX);
  const lanes = laneOf(
    timed.map((entry, index) => ({ start: xOf(entry.minute ?? 0), size: widths[index] ?? 0 })),
    fit,
  );

  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => setHeight(element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Open on now, on the first thing of another day, or on the morning.
  const first = timed[0]?.minute ?? null;
  const opened = useRef('');
  useEffect(() => {
    const element = scroller.current;
    if (!element || opened.current === `${day} ${zone}`) return;
    opened.current = `${day} ${zone}`;
    const at = nowMinute ?? (first === null ? 9 * 60 : first);
    const rtl = getComputedStyle(element).direction === 'rtl';
    const start = Math.max(0, xOf(at) - element.clientWidth * (nowMinute === null ? 0.12 : 0.4));
    element.scrollLeft = rtl ? -start : start;
  });

  /** The minute under a place on the canvas, from its start edge in either direction. */
  const minuteAt = (clientX: number): number => {
    const element = canvas.current;
    if (!element) return 0;
    const rect = element.getBoundingClientRect();
    const rtl = getComputedStyle(element).direction === 'rtl';
    return (((rtl ? rect.right - clientX : clientX - rect.left) - PAD_PX) / hour) * 60;
  };

  usePressDrag(canvas, {
    selector: '[data-move]',
    ignore: 'input',
    touch: 'hold',
    onStart: (source) => {
      const entry = timed.find((candidate) => candidate.key === source.dataset['move']);
      if (!entry) return false;
      grab.current = { entry, offset: null };
      setHeld({ key: entry.key, minute: entry.minute ?? 0 });
      return true;
    },
    onMove: ({ dx, x }) => {
      const held = grab.current;
      const element = scroller.current;
      if (!held || !element) return;
      // Where in the item it was taken, so it does not jump under the pointer.
      held.offset ??= minuteAt(x - dx) - (held.entry.minute ?? 0);
      const minute = snapMinute(minuteAt(x) - held.offset);
      setHeld({ key: held.entry.key, minute });
      // Near an edge the day moves along; its scroll event asks this again.
      const rect = element.getBoundingClientRect();
      if (x < rect.left + 36) element.scrollBy({ left: -12 });
      else if (x > rect.right - 36) element.scrollBy({ left: 12 });
    },
    onEnd: (commit) => {
      const entry = grab.current?.entry;
      grab.current = null;
      setHeld(null);
      if (commit && entry && held && held.minute !== entry.minute) onMove(entry, held.minute);
    },
  });

  // With a mouse, empty space drags the day along; a finger scrolls it anyway.
  usePressDrag(scroller, {
    selector: '[data-pan]',
    ignore: '[data-move], a, button, input',
    touch: 'never',
    onStart: () => {
      panFrom.current = scroller.current?.scrollLeft ?? 0;
      return true;
    },
    onMove: ({ dx }) => {
      if (scroller.current) scroller.current.scrollLeft = panFrom.current - dx;
    },
    onEnd: () => undefined,
  });

  const lanesDrawn = lanes.length === 0 ? 0 : Math.max(...lanes) + 1;
  const reach = Math.max(
    xOf(DAY_MINUTES) + PAD_PX,
    ...timed.map((entry, index) => xOf(entry.minute ?? 0) + (widths[index] ?? 0) + PAD_PX / 2),
  );
  useMeasuredStyle(canvas, {
    '--ms-canvas-w': `${reach}px`,
    '--ms-canvas-h': `${Math.max(height, HEAD_PX + lanesDrawn * LANE_PX)}px`,
    '--ms-now': `${xOf(nowMinute ?? 0)}px`,
  });

  return (
    <div className="bsp-ms-day" data-testid="my-space-day" data-day={day}>
      {anyTime.length > 0 ? (
        <div className="bsp-ms-any" data-testid="my-space-any-time">
          <span className="bsp-ms-any-l">{t['mySpace.day.anyTime']}</span>
          {anyTime.map((entry) =>
            entry.type === 'item' ? (
              <button
                key={entry.key}
                type="button"
                dir="auto"
                className="bsp-ms-any-i"
                data-kind={entry.item.kind.toLowerCase()}
                data-done={entry.item.doneAt ? '' : undefined}
                onClick={() => onEdit(entry.item)}
              >
                {entry.title}
              </button>
            ) : entry.type === 'project' ? (
              <button
                key={entry.key}
                type="button"
                dir="auto"
                className="bsp-ms-any-i"
                data-kind="project"
                onClick={() => onProject(entry.project.id)}
              >
                {say(t, 'mySpace.kind.project', { name: entry.title })}
              </button>
            ) : null,
          )}
        </div>
      ) : null}
      <div
        ref={scroller}
        className="bsp-ms-scroll"
        role="region"
        tabIndex={0}
        aria-label={say(t, 'mySpace.day.region', { day: dayText(locale, day) })}
        data-testid="my-space-scroll"
      >
        <div
          ref={canvas}
          className="bsp-ms-canvas"
          data-pan=""
          onClick={(event) => {
            // An empty place on the day adds something there; "Add" does the same.
            if ((event.target as Element).closest('[data-entry]')) return;
            onAddAt(
              Math.max(
                0,
                Math.min(DAY_MINUTES - 30, Math.floor(minuteAt(event.clientX) / 30) * 30),
              ),
            );
          }}
          data-testid="my-space-canvas"
        >
          {Array.from({ length: 25 }, (_unused, index) => (
            <Hour
              key={index}
              x={xOf(index * 60)}
              text={clockText(index * 60)}
              quiet={nowMinute !== null && Math.abs(index * 60 - nowMinute) < 28}
            />
          ))}
          {nowMinute !== null ? (
            <>
              <span className="bsp-ms-now-t" data-testid="my-space-now">
                <span className="bsp-ms-sr">{t['mySpace.day.now']} </span>
                <span className="bsp-ltr">{clockText(nowMinute)}</span>
              </span>
              <span className="bsp-ms-now" aria-hidden="true" />
            </>
          ) : null}
          <ul className="bsp-ms-evs">
            {timed.map((entry, index) => (
              <Entry
                key={entry.key}
                day={day}
                entry={entry}
                minute={held?.key === entry.key ? held.minute : (entry.minute ?? 0)}
                live={held?.key === entry.key}
                x={xOf(held?.key === entry.key ? held.minute : (entry.minute ?? 0))}
                y={HEAD_PX + (lanes[index] ?? 0) * LANE_PX}
                w={widths[index] ?? 0}
                bar={Math.max(
                  10,
                  (Math.min(entry.minutes, DAY_MINUTES - (entry.minute ?? 0)) / 60) * hour,
                )}
                locale={locale}
                t={t}
                onEdit={onEdit}
                onToggle={onToggle}
                onNote={onNote}
              />
            ))}
          </ul>
        </div>
      </div>
      {timed.length === 0 ? (
        <p className="bsp-ms-none" data-testid="my-space-day-empty">
          {t['mySpace.day.empty']}
        </p>
      ) : null}
      {zoneDiffers ? (
        <p className="bsp-ms-hint" data-testid="my-space-zone">
          {say(t, 'mySpace.day.zone', { zone: zone.replaceAll('_', ' ') })}
        </p>
      ) : null}
    </div>
  );
}

function Hour({
  x,
  text,
  quiet,
}: {
  readonly x: number;
  readonly text: string;
  readonly quiet: boolean;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useMeasuredStyle(ref, { '--ms-x': `${x}px` });
  return (
    <span ref={ref} className="bsp-ms-hour" aria-hidden="true" data-quiet={quiet ? '' : undefined}>
      <span className="bsp-ms-hour-t bsp-ltr">{text}</span>
    </span>
  );
}

function Entry({
  day,
  entry,
  minute,
  live,
  x,
  y,
  w,
  bar,
  locale,
  t,
  onEdit,
  onToggle,
  onNote,
}: {
  readonly day: string;
  readonly entry: DayEntry;
  readonly minute: number;
  readonly live: boolean;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly bar: number;
  readonly locale: string;
  readonly t: Words;
  readonly onEdit: (item: SpaceItem) => void;
  readonly onToggle: (item: SpaceItem) => void;
  readonly onNote: (noteId: string) => void;
}) {
  const ref = useRef<HTMLLIElement | null>(null);
  useMeasuredStyle(ref, {
    '--ms-x': `${x}px`,
    '--ms-y': `${y}px`,
    '--ms-w': `${w}px`,
    '--ms-bar': `${bar}px`,
  });
  const time =
    entry.minutes > 0
      ? `${clockText(minute)}–${clockText((minute + entry.minutes) % DAY_MINUTES)}`
      : clockText(minute);
  const words = (
    <>
      <span className="bsp-ms-ev-t" dir="auto">
        {entry.title || t['myNotes.untitled']}
      </span>
      <span className="bsp-ms-ev-s">
        <span className="bsp-ltr" data-time="">
          {time}
        </span>
        {entry.type === 'post' ? <span>{t[`mySpace.post.${entry.post.state}`]}</span> : null}
        {entry.type === 'reminder' ? <span>{t['mySpace.kind.reminder']}</span> : null}
        {entry.type === 'post' && entry.workspaceTime ? (
          <span data-testid="my-space-workspace-time">
            {workspaceText(t, locale, entry.workspaceTime, day)}
          </span>
        ) : null}
      </span>
    </>
  );
  const kind = entry.type === 'item' ? entry.item.kind.toLowerCase() : entry.type;
  const done =
    entry.type === 'item'
      ? entry.item.doneAt !== null
      : entry.type === 'reminder' && entry.reminder.state === 'DONE';
  const movable =
    entry.type === 'item' ||
    (entry.type === 'reminder' && !entry.coming && canMove(entry.reminder));
  return (
    <li
      ref={ref}
      className="bsp-ms-ev"
      data-entry={entry.key}
      data-move={movable ? entry.key : undefined}
      data-kind={kind}
      data-state={entry.type === 'post' ? entry.post.state : undefined}
      data-done={done ? '' : undefined}
      data-live={live ? '' : undefined}
      data-testid={`my-space-entry-${entry.key}`}
    >
      {entry.minutes > 0 ? <span className="bsp-ms-ev-bar" aria-hidden="true" /> : null}
      {entry.type === 'item' && entry.item.kind === 'TASK' ? (
        <input
          type="checkbox"
          className="bsp-ms-tick"
          checked={done}
          onChange={() => onToggle(entry.item)}
          aria-label={say(t, 'mySpace.task.tick', { title: entry.title })}
        />
      ) : null}
      {entry.type === 'post' ? (
        <Link className="bsp-ms-ev-go" href={entry.post.href} draggable={false}>
          {words}
        </Link>
      ) : (
        <button
          type="button"
          className="bsp-ms-ev-go"
          onClick={() => {
            if (entry.type === 'item') onEdit(entry.item);
            if (entry.type === 'reminder') onNote(entry.reminder.noteId);
          }}
        >
          {words}
        </button>
      )}
    </li>
  );
}

/** A reminder that was sent or finished stays where it was; only one still to come moves. */
export function canMove(reminder: SpaceReminder): boolean {
  return reminder.state === 'PENDING';
}

/** "Workspace time 01:00", with the day when it is not the day shown. */
function workspaceText(t: Words, locale: string, local: string, shown: string): string {
  const { day, minute } = splitLocal(local);
  const time = clockText(minute);
  return say(t, 'mySpace.post.workspaceTime', {
    time: day === shown ? time : `${dayText(locale, day, SHORT_DAY)}, ${time}`,
  });
}
