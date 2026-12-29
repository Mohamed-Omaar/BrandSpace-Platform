'use client';

import type { ReactNode } from 'react';
import { clockText, shiftDay, splitLocal } from './days';
import { awaited } from './timeline';
import type { SpaceReminder } from './types';
import { SHORT_DAY, dayText, say, type Words } from './words';

/** MY SPACE (D-631) — THE REMINDERS NOT DONE YET, soonest first. The same ones the notes carry. */
export function RemindersWidget({
  reminders,
  today,
  busy,
  localOf,
  locale,
  t,
  onDone,
  onOpen,
  children,
}: {
  readonly reminders: readonly SpaceReminder[];
  readonly today: string;
  readonly busy: boolean;
  readonly localOf: (at: string) => string;
  readonly locale: string;
  readonly t: Words;
  readonly onDone: (reminder: SpaceReminder) => void;
  readonly onOpen: (noteId: string) => void;
  readonly children: ReactNode;
}) {
  const waiting = reminders
    .map(awaited)
    .filter((reminder) => reminder.state !== 'DONE')
    .sort((a, b) => a.at.localeCompare(b.at));
  const dayOf = (day: string) =>
    day === today
      ? t['mySpace.day.today']
      : day === shiftDay(today, 1)
        ? t['mySpace.day.tomorrow']
        : dayText(locale, day, SHORT_DAY);
  return (
    <div className="bsp-ms-list">
      {waiting.length === 0 ? (
        <p className="bsp-ms-empty" data-testid="my-space-reminders-empty">
          {t['mySpace.reminders.empty']}
        </p>
      ) : (
        <ul className="bsp-ms-rows" data-testid="my-space-reminders">
          {waiting.map((reminder) => {
            const { day, minute } = splitLocal(localOf(reminder.at));
            const late = day < today;
            const title = reminder.title || (t['myNotes.untitled'] ?? '');
            return (
              <li key={reminder.noteId} className="bsp-ms-row">
                <input
                  type="checkbox"
                  className="bsp-ms-tick"
                  checked={false}
                  onChange={() => {
                    if (!busy) onDone(reminder);
                  }}
                  aria-label={say(t, 'mySpace.reminders.tick', { title })}
                />
                <button
                  type="button"
                  className="bsp-ms-row-go"
                  onClick={() => onOpen(reminder.noteId)}
                >
                  <span className="bsp-ms-row-t" dir="auto">
                    {title}
                  </span>
                  <span className="bsp-ms-row-s">
                    <span data-late={late ? '' : undefined}>
                      {late
                        ? say(t, 'mySpace.reminders.late', { date: dayOf(day) ?? '' })
                        : dayOf(day)}
                    </span>
                    <span className="bsp-ltr">{clockText(minute)}</span>
                    {reminder.repeat ? (
                      <span>{t[`mySpace.repeat.${reminder.repeat.repeat}`]}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {children}
    </div>
  );
}
