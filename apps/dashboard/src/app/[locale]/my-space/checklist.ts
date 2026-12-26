import type { SpaceItem } from './types';

/** MY SPACE (D-628) — THE CHECKLIST'S THREE LISTS, from the person's tasks and their today. */

export type ChecklistTab = 'today' | 'later' | 'done';
export const CHECKLIST_TABS = ['today', 'later', 'done'] as const satisfies readonly ChecklistTab[];

/**
 * Today: due today — a task ticked today stays, at the end — or late and not
 * done. Later: not done, with no date or a day to come. Done: every one done.
 */
export function checklist(
  items: readonly SpaceItem[],
  today: string,
): Readonly<Record<ChecklistTab, readonly SpaceItem[]>> {
  const tasks = items.filter((item) => item.kind === 'TASK');
  const time = (item: SpaceItem) => item.startMinute ?? -1;
  const last = '9999-12-31';
  return {
    today: tasks
      .filter(
        (task) =>
          task.date === today || (task.doneAt === null && task.date !== null && task.date < today),
      )
      .sort(
        (a, b) =>
          Number(a.doneAt !== null) - Number(b.doneAt !== null) ||
          Number(b.important) - Number(a.important) ||
          (a.date ?? '').localeCompare(b.date ?? '') ||
          time(a) - time(b) ||
          a.createdAt.localeCompare(b.createdAt),
      ),
    later: tasks
      .filter((task) => task.doneAt === null && (task.date === null || task.date > today))
      .sort(
        (a, b) =>
          (a.date ?? last).localeCompare(b.date ?? last) ||
          Number(b.important) - Number(a.important) ||
          time(a) - time(b) ||
          a.createdAt.localeCompare(b.createdAt),
      ),
    done: tasks
      .filter((task) => task.doneAt !== null)
      .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '')),
  };
}
