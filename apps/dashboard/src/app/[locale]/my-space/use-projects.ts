'use client';

import { useMemo, useState } from 'react';
import {
  deleteLinkAction,
  deleteProjectAction,
  orderLinksAction,
  restoreLinkAction,
  restoreProjectAction,
  saveLinkAction,
  savePicturesAction,
  saveProjectAction,
} from './actions';
import type { SpaceLink, SpaceProject, SpaceProjectInput, SpaceResult } from './types';

export type Ask = <T>(run: () => Promise<SpaceResult<T>>) => Promise<SpaceResult<T>>;

/** Oldest first; one that comes back by Undo stands where it stood. */
export const byAge = <T extends { readonly id: string; readonly createdAt: string }>(
  rows: ReadonlyMap<string, T>,
): readonly T[] =>
  [...rows.values()].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );

/** MY SPACE (D-629) — THE PROJECTS ON THE PAGE, each as the server last had it. */
export function useProjects({
  locale,
  first,
  ask,
}: {
  readonly locale: string;
  readonly first: readonly SpaceProject[];
  readonly ask: Ask;
}) {
  const [byId, setById] = useState<ReadonlyMap<string, SpaceProject>>(
    () => new Map(first.map((project) => [project.id, project])),
  );
  const list = useMemo(() => byAge(byId), [byId]);
  const put = (project: SpaceProject) => setById((have) => new Map(have).set(project.id, project));
  const taken = async (run: () => Promise<SpaceResult<SpaceProject>>) => {
    const result = await ask(run);
    if (result.ok) put(result.value);
    return result.ok ? result.value : null;
  };
  return {
    byId,
    list,
    save: (projectId: string | null, input: SpaceProjectInput) =>
      taken(() => saveProjectAction(locale, projectId, input)),
    /** What Undo needs, or null when it was not deleted. */
    remove: async (projectId: string): Promise<string | null> => {
      const result = await ask(() => deleteProjectAction(locale, projectId));
      if (!result.ok) return null;
      setById((have) => new Map([...have].filter(([id]) => id !== projectId)));
      return result.value;
    },
    /** The ids of the tasks in it again, or null. */
    restore: async (receipt: string): Promise<readonly string[] | null> => {
      const result = await ask(() => restoreProjectAction(locale, receipt));
      if (!result.ok) return null;
      put(result.value.project);
      return result.value.taskIds;
    },
    savePictures: (projectId: string, assetIds: readonly string[]) =>
      taken(() => savePicturesAction(locale, projectId, assetIds)),
    saveLink: (projectId: string, linkId: string | null, input: Omit<SpaceLink, 'id'>) =>
      taken(() => saveLinkAction(locale, projectId, linkId, input)),
    /** Shown at once; put back as it was if the server refuses. */
    orderLinks: async (project: SpaceProject, linkIds: readonly string[]) => {
      const next = {
        ...project,
        links: linkIds.flatMap((id) => project.links.filter((link) => link.id === id)),
      };
      put(next);
      const result = await ask(() => orderLinksAction(locale, project.id, linkIds));
      // An answer that comes after a newer order leaves the newer one alone.
      setById((have) =>
        have.get(project.id) === next
          ? new Map(have).set(project.id, result.ok ? result.value : project)
          : have,
      );
    },
    removeLink: async (projectId: string, linkId: string): Promise<string | null> => {
      const result = await ask(() => deleteLinkAction(locale, linkId));
      if (!result.ok) return null;
      setById((have) => {
        const project = have.get(projectId);
        if (!project) return have;
        const links = project.links.filter((link) => link.id !== linkId);
        return new Map(have).set(projectId, { ...project, links });
      });
      return result.value;
    },
    restoreLink: (receipt: string) => taken(() => restoreLinkAction(locale, receipt)),
  };
}
