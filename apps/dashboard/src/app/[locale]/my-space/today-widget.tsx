'use client';

import type { ReactNode } from 'react';
import { clockText } from './days';
import type { DayEntry } from './timeline';
import { dayText, say, type Words } from './words';

/** Still to come: not ticked, not gone out, not published. */
const waits = (entry: DayEntry): boolean =>
  entry.type === 'item'
    ? entry.item.doneAt === null
    : entry.type === 'reminder'
      ? entry.reminder.state === 'PENDING'
      : entry.type === 'post' && entry.post.state === 'scheduled';

/** MY SPACE (D-631) — TODAY AT A GLANCE: what is left, what is next, and one line to add. */
export function TodayWidget({
  today,
  nowMinute,
  entries,
  tasksLeft,
  seesPosts,
  locale,
  t,
  children,
}: {
  readonly today: string;
  readonly nowMinute: number;
  /** Today's, whatever day the timeline shows. */
  readonly entries: readonly DayEntry[];
  readonly tasksLeft: number;
  /** Someone who may not read the workspace's posts is not told there are none. */
  readonly seesPosts: boolean;
  readonly locale: string;
  readonly t: Words;
  readonly children: ReactNode;
}) {
  const count = (test: (entry: DayEntry) => boolean) => entries.filter(test).length;
  const next = entries.find(
    (entry) => entry.minute !== null && entry.minute > nowMinute && waits(entry),
  );
  const chips: readonly (readonly [string, string, number])[] = [
    ['task', 'tasks', tasksLeft],
    ['event', 'events', count((entry) => entry.type === 'item' && entry.item.kind === 'EVENT')],
    ['reminder', 'reminders', count((entry) => entry.type === 'reminder' && waits(entry))],
    ...(seesPosts ? [['post', 'posts', count((entry) => entry.type === 'post')] as const] : []),
  ];
  return (
    <div className="bsp-ms-today">
      <p className="bsp-ms-today-d" data-testid="my-space-today-date">
        <strong>{dayText(locale, today, { weekday: 'long' })}</strong>{' '}
        <span>{dayText(locale, today, { day: 'numeric', month: 'long' })}</span>
      </p>
      <ul className="bsp-ms-chips" data-testid="my-space-today-counts">
        {chips.map(([kind, name, value]) => (
          <li key={kind} data-count={kind}>
            {say(t, `mySpace.today.${name}`, { count: value })}
          </li>
        ))}
      </ul>
      <p className="bsp-ms-next" data-testid="my-space-next-up">
        {next && next.minute !== null ? (
          <>
            {t['mySpace.today.next']} <b className="bsp-ltr">{clockText(next.minute)}</b>{' '}
            <bdi>{next.title}</bdi>
          </>
        ) : (
          t['mySpace.today.clear']
        )}
      </p>
      {children}
    </div>
  );
}
