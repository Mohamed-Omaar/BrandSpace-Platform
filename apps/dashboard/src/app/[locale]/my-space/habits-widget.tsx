'use client';

import { useState } from 'react';
import { CheckIcon, Dialog, PrototypeIcon } from '@brandspace/ui';
import { weekdayOf } from './days';
import { lastSevenDays, streakOf } from './streak';
import type { SpaceHabit } from './types';
import { dayText, say, type Words } from './words';

/** MY SPACE (D-629) — HABITS: each of the last seven days, and the days in a row. */
export function HabitsWidget({
  habits,
  today,
  locale,
  t,
  onAdd,
  onEdit,
  onMark,
}: {
  readonly habits: readonly SpaceHabit[];
  readonly today: string;
  readonly locale: string;
  readonly t: Words;
  readonly onAdd: () => void;
  readonly onEdit: (habit: SpaceHabit) => void;
  readonly onMark: (habit: SpaceHabit, date: string, done: boolean) => void;
}) {
  const days = lastSevenDays(today);
  return (
    <div className="bsp-ms-list">
      {habits.length === 0 ? (
        <p className="bsp-ms-empty" data-testid="my-space-habits-empty">
          {t['mySpace.habits.empty']}
        </p>
      ) : (
        <ul className="bsp-ms-rows" data-testid="my-space-habits">
          {habits.map((habit) => (
            <li key={habit.id} className="bsp-ms-habit" data-testid={`my-space-habit-${habit.id}`}>
              <div className="bsp-ms-habit-h">
                <button
                  type="button"
                  className="bsp-ms-habit-n"
                  dir="auto"
                  onClick={() => onEdit(habit)}
                >
                  {habit.name}
                </button>
                <span className="bsp-ms-habit-s" data-testid="my-space-streak">
                  {say(t, 'mySpace.habits.streak', { count: streakOf(habit, today) })}
                </span>
              </div>
              <div className="bsp-ms-days" role="group" aria-label={habit.name}>
                {days.map((date) => {
                  const done = habit.days.includes(date);
                  return (
                    <button
                      key={date}
                      type="button"
                      className="bsp-ms-hd"
                      aria-pressed={done}
                      aria-label={dayText(locale, date)}
                      data-today={date === today ? '' : undefined}
                      onClick={() => onMark(habit, date, !done)}
                      data-testid={`my-space-mark-${date}`}
                    >
                      <span aria-hidden="true">{t[`calendar.wd.${weekdayOf(date)}`]}</span>
                      {done ? <CheckIcon size={14} /> : <span>{Number(date.slice(8))}</span>}
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="bsp-btn bsp-sm bsp-sec bsp-ms-add"
        onClick={onAdd}
        data-testid="my-space-add-habit"
      >
        <PrototypeIcon glyph="plus" size={14} />
        {t['mySpace.habits.add']}
      </button>
    </div>
  );
}

/** Add a habit, rename it or delete it. */
export function HabitDialog({
  habit,
  busy,
  t,
  onSave,
  onClose,
  onDelete,
}: {
  /** Null is a new one. */
  readonly habit: SpaceHabit | null;
  readonly busy: boolean;
  readonly t: Words;
  readonly onSave: (name: string) => void;
  readonly onClose: () => void;
  readonly onDelete: () => void;
}) {
  const [name, setName] = useState(habit?.name ?? '');
  return (
    <Dialog
      open
      onClose={onClose}
      title={t[habit ? 'mySpace.habits.edit' : 'mySpace.habits.new'] ?? ''}
      closeLabel={t['common.close'] ?? ''}
      testId="my-space-habit-dialog"
      footer={
        <>
          {habit ? (
            <button
              type="button"
              className="bsp-btn bsp-sm bsp-ghost bsp-danger"
              onClick={onDelete}
              disabled={busy}
              data-testid="my-space-habit-delete"
            >
              {t['mySpace.item.delete']}
            </button>
          ) : null}
          <button
            type="submit"
            form="my-space-habit-form"
            className="bsp-btn bsp-sm bsp-pur"
            disabled={busy}
            data-testid="my-space-habit-save"
          >
            {t['common.save']}
          </button>
        </>
      }
    >
      <form
        id="my-space-habit-form"
        className="bsp-ms-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(name);
        }}
      >
        <label className="bsp-lbl" htmlFor="my-space-habit-name">
          {t['mySpace.name']}
        </label>
        <input
          id="my-space-habit-name"
          className="bs-control"
          dir="auto"
          required
          pattern=".*\S.*"
          title={t['mySpace.nameNeeded']}
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
          data-testid="my-space-habit-name"
        />
      </form>
    </Dialog>
  );
}
