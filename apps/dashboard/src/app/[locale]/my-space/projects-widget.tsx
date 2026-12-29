'use client';

import { useRef } from 'react';
import { FolderIcon, PrototypeIcon, useMeasuredStyle } from '@brandspace/ui';
import type { SpaceItem, SpaceProject } from './types';
import { SHORT_DAY, dayText, say, type Words } from './words';

/** MY SPACE (D-629) — PROJECTS, shown as folders. */

/** How many of a project's pictures stand on its folder (D-632). */
const FOLDER_PICTURES = 3;

export interface ProjectProgress {
  readonly done: number;
  readonly all: number;
}

/** How many of each project's tasks are done. */
export function progressOf(items: readonly SpaceItem[]): ReadonlyMap<string, ProjectProgress> {
  const counts = new Map<string, ProjectProgress>();
  for (const { projectId, doneAt } of items) {
    if (projectId === null) continue;
    const { done, all } = counts.get(projectId) ?? { done: 0, all: 0 };
    counts.set(projectId, { done: done + (doneAt === null ? 0 : 1), all: all + 1 });
  }
  return counts;
}

export function ProgressBar({ done, all }: ProjectProgress) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useMeasuredStyle(ref, { '--ms-part': all === 0 ? 0 : done / all });
  return <span ref={ref} className="bsp-ms-part" aria-hidden="true" />;
}

export function ProjectsWidget({
  projects,
  progress,
  locale,
  t,
  onAdd,
  onOpen,
}: {
  readonly projects: readonly SpaceProject[];
  readonly progress: ReadonlyMap<string, ProjectProgress>;
  readonly locale: string;
  readonly t: Words;
  readonly onAdd: () => void;
  readonly onOpen: (projectId: string) => void;
}) {
  return (
    <div className="bsp-ms-list">
      {projects.length === 0 ? (
        <p className="bsp-ms-empty" data-testid="my-space-projects-empty">
          {t['mySpace.projects.empty']}
        </p>
      ) : (
        <ul
          className="bsp-ms-folders"
          data-pictures={projects.some((project) => project.pictures.length > 0) ? '' : undefined}
          data-testid="my-space-projects"
        >
          {projects.map((project) => {
            const { done, all } = progress.get(project.id) ?? { done: 0, all: 0 };
            return (
              <li key={project.id}>
                {project.pictures.length > 0 ? (
                  <span
                    className="bsp-ms-peek"
                    aria-hidden="true"
                    data-testid={`my-space-peek-${project.id}`}
                  >
                    {project.pictures.slice(0, FOLDER_PICTURES).map((picture) => (
                      <img key={picture.assetId} src={picture.url} alt="" loading="lazy" />
                    ))}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="bsp-ms-folder"
                  data-colour={project.colour}
                  onClick={() => onOpen(project.id)}
                  data-testid={`my-space-project-${project.id}`}
                >
                  <span className="bsp-ms-folder-i" aria-hidden="true">
                    <FolderIcon size={18} />
                  </span>
                  <span className="bsp-ms-row-t" dir="auto">
                    {project.name}
                  </span>
                  {project.goal ? (
                    <span className="bsp-ms-row-x" dir="auto">
                      {project.goal}
                    </span>
                  ) : null}
                  <span className="bsp-ms-row-s">
                    {project.goalDate ? (
                      <span>
                        {say(t, 'mySpace.projects.by', {
                          date: dayText(locale, project.goalDate, SHORT_DAY),
                        })}
                      </span>
                    ) : null}
                    <span>{say(t, 'mySpace.projects.links', { count: project.links.length })}</span>
                    <span>{say(t, 'mySpace.projects.tasks', { done, all })}</span>
                  </span>
                  <ProgressBar done={done} all={all} />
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
        data-testid="my-space-add-project"
      >
        <PrototypeIcon glyph="plus" size={14} />
        {t['mySpace.projects.add']}
      </button>
    </div>
  );
}
