'use client';

import { useMemo, useState } from 'react';
import { deleteHabitAction, markHabitAction, restoreHabitAction, saveHabitAction } from './actions';
import type { SpaceHabit, SpaceResult } from './types';
import { byAge, type Ask } from './use-projects';

/** MY SPACE (D-629) — THE HABITS ON THE PAGE. */
export function useHabits({
  locale,
  first,
  ask,
}: {
  readonly locale: string;
  readonly first: readonly SpaceHabit[];
  readonly ask: Ask;
}) {
  const [byId, setById] = useState<ReadonlyMap<string, SpaceHabit>>(
    () => new Map(first.map((habit) => [habit.id, habit])),
  );
  const list = useMemo(() => byAge(byId), [byId]);
  const put = (habit: SpaceHabit) => setById((have) => new Map(have).set(habit.id, habit));
  const taken = async (run: () => Promise<SpaceResult<SpaceHabit>>): Promise<boolean> => {
    const result = await ask(run);
    if (result.ok) put(result.value);
    return result.ok;
  };
  return {
    list,
    save: (habitId: string | null, name: string) =>
      taken(() => saveHabitAction(locale, habitId, name)),
    /** Shown at once; put back if the server refuses the day. */
    mark: async (habit: SpaceHabit, date: string, done: boolean, timeZone: string) => {
      const others = habit.days.filter((day) => day !== date);
      const next = { ...habit, days: done ? [...others, date].sort() : others };
      put(next);
      const result = await ask(() => markHabitAction(locale, habit.id, { date, done, timeZone }));
      setById((have) =>
        have.get(habit.id) === next
          ? new Map(have).set(habit.id, result.ok ? result.value : habit)
          : have,
      );
    },
    remove: async (habitId: string): Promise<string | null> => {
      const result = await ask(() => deleteHabitAction(locale, habitId));
      if (!result.ok) return null;
      setById((have) => new Map([...have].filter(([id]) => id !== habitId)));
      return result.value;
    },
    restore: (receipt: string) => taken(() => restoreHabitAction(locale, receipt)),
  };
}
