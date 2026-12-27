import type { Prisma, TenantScopedClient } from '@brandspace/database';
import { systemClock, type Clock } from '@brandspace/shared';
import type { PersonalUndoPayloads } from './personal-undo';
import {
  dayOf,
  dayText,
  invalid,
  isId,
  missing,
  nameOf,
  none,
  textOf,
  type PersonalSpaceOptions,
} from './personal-values';
import { webAddress } from './web-address';

/**
 * MY SPACE (D-629) — A PERSON'S OWN PROJECTS AND THEIR LINKS.
 *
 * Private exactly as `PersonalSpaceService` (D-628): workspace AND owner in
 * every query, the same policy in the database, and no audit event. `db` MUST
 * come from `withWorkspacePerson`, so every method is one transaction.
 */

export const PERSONAL_NAME_MAX = 120;
export const PERSONAL_GOAL_MAX = 500;
export const PERSONAL_PROJECT_COLOURS = [
  'purple',
  'yellow',
  'blue',
  'green',
  'red',
  'grey',
] as const;
export type PersonalProjectColour = (typeof PERSONAL_PROJECT_COLOURS)[number];
/** Room for anyone's own page, and an end to a runaway loop. Not a plan limit. */
const PROJECTS_MAX = 200;
const LINKS_MAX = 50;

export interface PersonalLinkView {
  readonly id: string;
  /** Empty when the person gave none. */
  readonly name: string;
  readonly url: string;
}

export interface PersonalProjectView {
  readonly id: string;
  readonly name: string;
  readonly goal: string;
  /** `YYYY-MM-DD`, or null. */
  readonly goalDate: string | null;
  readonly colour: PersonalProjectColour;
  readonly createdAt: Date;
  readonly links: readonly PersonalLinkView[];
}

export interface PersonalProjectInput {
  readonly name?: unknown;
  readonly goal?: unknown;
  readonly goalDate?: unknown;
  readonly colour?: unknown;
}

export interface PersonalLinkInput {
  readonly name?: unknown;
  readonly url?: unknown;
}

function address(value: unknown): string {
  const url = webAddress(value);
  if (!url) throw invalid('address');
  return url;
}

function cleanProject(input: PersonalProjectInput) {
  const goalDate = none(input.goalDate) ? null : dayOf(input.goalDate);
  if (!none(input.goalDate) && !goalDate) throw invalid('date');
  const colour = PERSONAL_PROJECT_COLOURS.find((known) => known === (input.colour ?? 'purple'));
  if (!colour) throw invalid('colour');
  return {
    name: nameOf(input.name, PERSONAL_NAME_MAX, 'name'),
    goal: textOf(input.goal, PERSONAL_GOAL_MAX, 'goal'),
    goalDate,
    colour,
  };
}

const cleanLink = (input: PersonalLinkInput) => ({
  name: textOf(input.name, PERSONAL_NAME_MAX, 'name'),
  url: address(input.url),
});

const PROJECT_SELECT = {
  id: true,
  name: true,
  goal: true,
  goalDate: true,
  colour: true,
  createdAt: true,
  links: {
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, url: true, position: true },
  },
} satisfies Prisma.PersonalProjectSelect;

type ProjectRow = Omit<PersonalProjectView, 'goalDate' | 'colour' | 'links'> & {
  goalDate: Date | null;
  colour: string;
  links: (PersonalLinkView & { position: number })[];
};

const toView = ({ goalDate, colour, links, ...row }: ProjectRow): PersonalProjectView => ({
  ...row,
  goalDate: goalDate ? dayText(goalDate) : null,
  colour: colour as PersonalProjectColour,
  links: links.map(({ position: _position, ...link }) => link),
});

export class PersonalProjectsService {
  readonly #db: TenantScopedClient;
  readonly #mine: { readonly workspaceId: string; readonly ownerUserId: string };
  readonly #clock: Clock;

  constructor(options: PersonalSpaceOptions) {
    this.#db = options.db;
    this.#mine = { workspaceId: options.workspaceId, ownerUserId: options.ownerUserId };
    this.#clock = options.clock ?? systemClock;
  }

  /** Every project the person has here, oldest first, each with its links in order. */
  async list(): Promise<PersonalProjectView[]> {
    const rows = await this.#db.personalProject.findMany({
      where: this.#mine,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: PROJECT_SELECT,
    });
    return rows.map(toView);
  }

  async #row(projectId: string): Promise<ProjectRow> {
    const row = isId(projectId)
      ? await this.#db.personalProject.findFirst({
          where: { id: projectId, ...this.#mine },
          select: PROJECT_SELECT,
        })
      : null;
    if (!row) throw missing();
    return row;
  }

  async get(projectId: string): Promise<PersonalProjectView> {
    return toView(await this.#row(projectId));
  }

  async create(input: PersonalProjectInput): Promise<PersonalProjectView> {
    const data = cleanProject(input);
    if ((await this.#db.personalProject.count({ where: this.#mine })) >= PROJECTS_MAX) {
      throw invalid('count');
    }
    return toView(
      await this.#db.personalProject.create({
        data: { ...this.#mine, ...data },
        select: PROJECT_SELECT,
      }),
    );
  }

  /** Change some of it; what is not named stays as it is. */
  async update(projectId: string, patch: PersonalProjectInput): Promise<PersonalProjectView> {
    const data = cleanProject({ ...(await this.get(projectId)), ...patch });
    const { count } = await this.#db.personalProject.updateMany({
      where: { id: projectId, ...this.#mine },
      data: { ...data, updatedAt: this.#clock.now() },
    });
    if (count === 0) throw missing();
    return this.get(projectId);
  }

  /** Delete it and its links. Its tasks stay, without it. Answers with what `restore` needs. */
  async remove(projectId: string): Promise<PersonalUndoPayloads['project']> {
    const row = await this.#row(projectId);
    const tasks = await this.#db.personalItem.findMany({
      where: { projectId, ...this.#mine },
      select: { id: true },
    });
    const { count } = await this.#db.personalProject.deleteMany({
      where: { id: projectId, ...this.#mine },
    });
    if (count === 0) throw missing();
    return {
      ...row,
      goalDate: row.goalDate ? dayText(row.goalDate) : null,
      createdAt: row.createdAt.toISOString(),
      taskIds: tasks.map((task) => task.id),
    };
  }

  /**
   * Put a deleted project back, with its links and the tasks that have not
   * joined another project since. `was` MUST come from `openPersonalUndo`.
   */
  async restore(
    was: PersonalUndoPayloads['project'],
  ): Promise<{ readonly project: PersonalProjectView; readonly taskIds: readonly string[] }> {
    const { id, links, taskIds, createdAt, ...input } = was;
    const there = await this.#db.personalProject.count({ where: { id, ...this.#mine } });
    if (there === 0) {
      await this.#db.personalProject.create({
        data: { id, ...this.#mine, ...cleanProject(input), createdAt: new Date(createdAt) },
      });
      await this.#db.personalProjectLink.createMany({
        data: links.map((link) => ({ ...link, ...this.#mine, projectId: id })),
      });
      await this.#db.personalItem.updateMany({
        where: { id: { in: [...taskIds] }, projectId: null, kind: 'TASK', ...this.#mine },
        data: { projectId: id },
      });
    }
    const tasks = await this.#db.personalItem.findMany({
      where: { projectId: id, ...this.#mine },
      select: { id: true },
    });
    return { project: await this.get(id), taskIds: tasks.map((task) => task.id) };
  }

  /** A new link, at the end. */
  async addLink(projectId: string, input: PersonalLinkInput): Promise<PersonalProjectView> {
    const data = cleanLink(input);
    const { links } = await this.#row(projectId);
    if (links.length >= LINKS_MAX) throw invalid('count');
    const position = (links.at(-1)?.position ?? -1) + 1;
    await this.#db.personalProjectLink.create({
      data: { ...this.#mine, projectId, ...data, position },
    });
    return this.get(projectId);
  }

  async #link(linkId: string) {
    const row = isId(linkId)
      ? await this.#db.personalProjectLink.findFirst({
          where: { id: linkId, ...this.#mine },
          select: { id: true, projectId: true, name: true, url: true, position: true },
        })
      : null;
    if (!row) throw missing();
    return row;
  }

  async updateLink(linkId: string, input: PersonalLinkInput): Promise<PersonalProjectView> {
    const { projectId } = await this.#link(linkId);
    await this.#db.personalProjectLink.updateMany({
      where: { id: linkId, ...this.#mine },
      data: { ...cleanLink(input), updatedAt: this.#clock.now() },
    });
    return this.get(projectId);
  }

  /** The links in the order given. One it does not name goes after them, in the order it had. */
  async orderLinks(projectId: string, linkIds: unknown): Promise<PersonalProjectView> {
    const wanted = Array.isArray(linkIds) ? linkIds : null;
    if (!wanted) throw invalid('order');
    const { links } = await this.#row(projectId);
    const placeOf = (id: string) => {
      const place = wanted.indexOf(id);
      return place < 0 ? wanted.length : place;
    };
    const ordered = [...links].sort((a, b) => placeOf(a.id) - placeOf(b.id));
    for (const [position, link] of ordered.entries()) {
      if (link.position === position) continue;
      await this.#db.personalProjectLink.updateMany({
        where: { id: link.id, ...this.#mine },
        data: { position, updatedAt: this.#clock.now() },
      });
    }
    return this.get(projectId);
  }

  async removeLink(linkId: string): Promise<PersonalUndoPayloads['link']> {
    const row = await this.#link(linkId);
    const { count } = await this.#db.personalProjectLink.deleteMany({
      where: { id: linkId, ...this.#mine },
    });
    if (count === 0) throw missing();
    return row;
  }

  /** `was` MUST come from `openPersonalUndo`. Its project may be gone by now. */
  async restoreLink(was: PersonalUndoPayloads['link']): Promise<PersonalProjectView> {
    const { links } = await this.#row(was.projectId);
    if (!links.some((link) => link.id === was.id)) {
      await this.#db.personalProjectLink.create({ data: { ...was, ...this.#mine } });
      // Back where it was, ahead of a link that has taken its place since.
      const before = links.filter((link) => link.position < was.position).map((link) => link.id);
      const after = links.filter((link) => link.position >= was.position).map((link) => link.id);
      return this.orderLinks(was.projectId, [...before, was.id, ...after]);
    }
    return this.get(was.projectId);
  }
}
