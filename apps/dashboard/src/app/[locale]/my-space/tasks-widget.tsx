'use client';

import { PrototypeIcon, SegmentPill, StarIcon } from '@brandspace/ui';
import { CHECKLIST_TABS, checklist, type ChecklistTab } from './checklist';
import { clockText, shiftDay } from './days';
import type { SpaceItem, SpaceProject } from './types';
import { SHORT_DAY, dayText, say, type Words } from './words';

/** MY SPACE (D-628) — THE CHECKLIST: Today, Later and Done. */
export function TasksWidget({
  items,
  projects,
  today,
  tab,
  locale,
  t,
  onTab,
  onAdd,
  onEdit,
  onToggle,
  onImportant,
}: {
  readonly items: readonly SpaceItem[];
  readonly projects: ReadonlyMap<string, SpaceProject>;
  readonly today: string;
  readonly tab: ChecklistTab;
  readonly locale: string;
  readonly t: Words;
  readonly onTab: (tab: ChecklistTab) => void;
  readonly onAdd: () => void;
  readonly onEdit: (item: SpaceItem) => void;
  readonly onToggle: (item: SpaceItem) => void;
  readonly onImportant: (item: SpaceItem) => void;
}) {
  const lists = checklist(items, today);
  const countOf = (key: ChecklistTab) =>
    key === 'today' ? lists.today.filter((task) => task.doneAt === null).length : lists[key].length;
  const dateOf = (task: SpaceItem): string | null => {
    if (task.date === null || (task.date === today && tab === 'today')) return null;
    if (task.date === today) return t['mySpace.day.today'] ?? '';
    if (task.date === shiftDay(today, 1)) return t['mySpace.day.tomorrow'] ?? '';
    return dayText(locale, task.date, SHORT_DAY);
  };

  return (
    <div className="bsp-ms-list">
      <div className="bsp-seg bsp-ms-tabs" role="group" aria-label={t['mySpace.tasks.which']}>
        <SegmentPill selector='[aria-pressed="true"]' />
        {CHECKLIST_TABS.map((key) => (
          <button
            key={key}
            type="button"
            className="bsp-ms-seg"
            aria-pressed={key === tab}
            onClick={() => onTab(key)}
            data-testid={`my-space-tab-${key}`}
          >
            {t[`mySpace.tasks.${key}`]} <span className="bsp-ms-n">{countOf(key)}</span>
          </button>
        ))}
      </div>
      {lists[tab].length === 0 ? (
        <p className="bsp-ms-empty" data-testid="my-space-tasks-empty">
          {t[`mySpace.tasks.empty.${tab}`]}
        </p>
      ) : (
        <ul className="bsp-ms-rows" data-testid="my-space-tasks">
          {lists[tab].map((task) => {
            const late = task.doneAt === null && task.date !== null && task.date < today;
            const date = dateOf(task);
            const project = task.projectId ? projects.get(task.projectId) : undefined;
            return (
              <li
                key={task.id}
                className="bsp-ms-row"
                data-done={task.doneAt ? '' : undefined}
                data-testid={`my-space-task-${task.id}`}
              >
                <input
                  type="checkbox"
                  className="bsp-ms-tick"
                  checked={task.doneAt !== null}
                  onChange={() => onToggle(task)}
                  aria-label={say(t, 'mySpace.task.tick', { title: task.title })}
                />
                <button type="button" className="bsp-ms-row-go" onClick={() => onEdit(task)}>
                  <span className="bsp-ms-row-t" dir="auto">
                    {task.title}
                  </span>
                  {date || project || task.startMinute !== null ? (
                    <span className="bsp-ms-row-s">
                      {date ? (
                        <span data-late={late ? '' : undefined}>
                          {late ? say(t, 'mySpace.tasks.late', { date }) : date}
                        </span>
                      ) : null}
                      {task.startMinute !== null ? (
                        <span className="bsp-ltr">{clockText(task.startMinute)}</span>
                      ) : null}
                      {project ? <span dir="auto">{project.name}</span> : null}
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  className="bsp-ms-ib bsp-ms-star"
                  aria-pressed={task.important}
                  aria-label={say(t, 'mySpace.task.important', { title: task.title })}
                  onClick={() => onImportant(task)}
                  data-testid={`my-space-star-${task.id}`}
                >
                  <StarIcon size={16} filled={task.important} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        className="bsp-btn bsp-sm bsp-sec bsp-ms-add"
        onClick={onAdd}
        data-testid="my-space-add-task"
      >
        <PrototypeIcon glyph="plus" size={14} />
        {t['mySpace.tasks.add']}
      </button>
    </div>
  );
}
