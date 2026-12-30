'use server';

import { randomUUID } from 'node:crypto';
import { unstable_rethrow } from 'next/navigation';
import { instantForIntent } from '@brandspace/content';
import {
  isReminderTimeZone,
  openPersonalUndo,
  signPersonalUndo,
  type PersonalUndoKind,
  type PersonalProjectView,
  type PersonalProjectsService,
  type PersonalUndoPayloads,
} from '@brandspace/collaboration';
import { createLogger, internalErrorFields, isAppError, systemClock } from '@brandspace/shared';
import type { Repeat, RepeatSeries } from '@brandspace/shared/repeat';
import { pictureChoices } from '../../../server/media-picker';
import { inPersonalSpace } from '../../../server/personal-notes-context';
import { requireWorkspace, type WorkspaceSession } from '../../../server/customer-context';
import { habitOf, itemOf, mySpaceMonth, noteOf, projectsOf } from '../../../server/my-space';
import { personalUndoKey } from '../../../server/personal-undo-key';
import type {
  SpaceFailure,
  SpaceHabit,
  SpaceItem,
  SpaceItemInput,
  SpaceMedia,
  SpaceMonth,
  SpaceNote,
  SpaceNoteText,
  SpaceProject,
  SpaceProjectInput,
  SpaceResult,
} from './types';

/**
 * MY SPACE (D-628) — THE PAGE'S ACTIONS.
 *
 * Every one goes through `inPersonalSpace`: the workspace AND the person come
 * from the signed-in session, never from the request. An id only says WHICH of
 * the person's own rows; one that is not theirs answers "missing", exactly like
 * one that does not exist. The services check every value again.
 *
 * Nothing here writes an audit event (D-628), and a failure is logged without
 * the text the person typed.
 */

const log = createLogger({ context: { component: 'dashboard.my-space' } });

const localeOf = (value: unknown): 'ar' | 'en' => (value === 'ar' ? 'ar' : 'en');

class Refused extends Error {
  constructor(readonly reason: SpaceFailure) {
    super(reason);
  }
}

async function answer<T>(run: () => Promise<T>): Promise<SpaceResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error: unknown) {
    unstable_rethrow(error); // a lapsed session is a redirect, not a failure
    if (error instanceof Refused) return { ok: false, reason: error.reason };
    if (isAppError(error) && error.code === 'NOT_FOUND') return { ok: false, reason: 'missing' };
    if (isAppError(error) && error.code === 'VALIDATION_FAILED') {
      return { ok: false, reason: 'invalid' };
    }
    log.warn('my space action failed', {
      correlationId: randomUUID(),
      ...internalErrorFields(error),
    });
    return { ok: false, reason: 'failed' };
  }
}

export async function loadMonthAction(
  locale: string,
  month: string,
): Promise<SpaceResult<SpaceMonth>> {
  return answer(async () => {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(String(month))) throw new Refused('invalid');
    return mySpaceMonth(localeOf(locale), month);
  });
}

export async function createItemAction(
  locale: string,
  input: SpaceItemInput,
): Promise<SpaceResult<SpaceItem>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ space }) => itemOf(await space.create(input))),
  );
}

/** Undo of a delete: the item as it was, finished if it was finished. */
export async function restoreItemAction(
  locale: string,
  input: SpaceItemInput,
  done: boolean,
): Promise<SpaceResult<SpaceItem>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ space }) =>
      itemOf(await space.restore(input, done === true)),
    ),
  );
}

export async function updateItemAction(
  locale: string,
  itemId: string,
  patch: Partial<Omit<SpaceItemInput, 'kind'>>,
): Promise<SpaceResult<SpaceItem>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ space }) =>
      itemOf(await space.update(String(itemId), patch)),
    ),
  );
}

export async function setItemDoneAction(
  locale: string,
  itemId: string,
  done: boolean,
): Promise<SpaceResult<SpaceItem>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ space }) =>
      itemOf(await space.setDone(String(itemId), done === true)),
    ),
  );
}

export async function deleteItemAction(locale: string, itemId: string): Promise<SpaceResult<null>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ space }) => {
      await space.remove(String(itemId));
      return null;
    }),
  );
}

export async function saveLayoutAction(
  locale: string,
  layout: unknown,
): Promise<SpaceResult<null>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ space }) => {
      await space.saveLayout(layout);
      return null;
    }),
  );
}

// --- projects and habits (D-629) ----------------------------------------------

const scopeOf = (session: WorkspaceSession) => ({
  workspaceId: session.workspace.workspaceId,
  ownerUserId: session.customer.userId,
});

/** What was deleted, signed for this person and workspace, for Undo to send back. */
const receiptFor = <K extends PersonalUndoKind>(
  session: WorkspaceSession,
  kind: K,
  was: PersonalUndoPayloads[K],
) => signPersonalUndo(personalUndoKey(), scopeOf(session), systemClock.now(), kind, was);

function redeem<K extends PersonalUndoKind>(session: WorkspaceSession, kind: K, receipt: unknown) {
  const was = openPersonalUndo(
    personalUndoKey(),
    scopeOf(session),
    systemClock.now(),
    kind,
    receipt,
  );
  if (!was) throw new Refused('missing');
  return was;
}

/**
 * Change a project and answer with it as it is now. Its pictures get their
 * addresses after the person's own transaction has ended.
 */
function onProject(
  locale: string,
  run: (
    projects: PersonalProjectsService,
    session: WorkspaceSession,
  ) => Promise<PersonalProjectView>,
): Promise<SpaceResult<SpaceProject>> {
  return answer(async () => {
    const at = localeOf(locale);
    const { view, session } = await inPersonalSpace(at, async ({ projects }, session) => ({
      view: await run(projects, session),
      session,
    }));
    const [project] = await projectsOf(session, at, [view]);
    if (!project) throw new Refused('missing');
    return project;
  });
}

/** A null id is a new project. */
export async function saveProjectAction(
  locale: string,
  projectId: string | null,
  input: SpaceProjectInput,
): Promise<SpaceResult<SpaceProject>> {
  return onProject(locale, (projects) =>
    projectId === null ? projects.create(input) : projects.update(String(projectId), input),
  );
}

export async function deleteProjectAction(
  locale: string,
  projectId: string,
): Promise<SpaceResult<string>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ projects }, session) =>
      receiptFor(session, 'project', await projects.remove(String(projectId))),
    ),
  );
}

export async function restoreProjectAction(
  locale: string,
  receipt: string,
): Promise<SpaceResult<{ readonly project: SpaceProject; readonly taskIds: readonly string[] }>> {
  let taskIds: readonly string[] = [];
  const back = await onProject(locale, async (projects, session) => {
    const was = await projects.restore(redeem(session, 'project', receipt));
    taskIds = was.taskIds;
    return was.project;
  });
  return back.ok ? { ok: true, value: { project: back.value, taskIds } } : back;
}

/** The pictures in Media this person may choose from (D-632). */
export async function loadPicturesAction(
  locale: string,
  search: string,
  cursor: string | null,
): Promise<SpaceResult<SpaceMedia>> {
  return answer(async () => {
    const at = localeOf(locale);
    return pictureChoices(await requireWorkspace(at), at, {
      search: String(search).slice(0, 200),
      cursor: cursor === null ? null : String(cursor),
    });
  });
}

/** Which may be put there is the service's to say, from the session. */
export async function savePicturesAction(
  locale: string,
  projectId: string,
  assetIds: readonly string[],
): Promise<SpaceResult<SpaceProject>> {
  return onProject(locale, (projects) => projects.setPictures(String(projectId), assetIds));
}

/** A null id is a new link. */
export async function saveLinkAction(
  locale: string,
  projectId: string,
  linkId: string | null,
  input: { readonly name: string; readonly url: string },
): Promise<SpaceResult<SpaceProject>> {
  return onProject(locale, (projects) =>
    linkId === null
      ? projects.addLink(String(projectId), input)
      : projects.updateLink(String(linkId), input),
  );
}

export async function orderLinksAction(
  locale: string,
  projectId: string,
  linkIds: readonly string[],
): Promise<SpaceResult<SpaceProject>> {
  return onProject(locale, (projects) => projects.orderLinks(String(projectId), linkIds));
}

export async function deleteLinkAction(
  locale: string,
  linkId: string,
): Promise<SpaceResult<string>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ projects }, session) =>
      receiptFor(session, 'link', await projects.removeLink(String(linkId))),
    ),
  );
}

export async function restoreLinkAction(
  locale: string,
  receipt: string,
): Promise<SpaceResult<SpaceProject>> {
  return onProject(locale, (projects, session) =>
    projects.restoreLink(redeem(session, 'link', receipt)),
  );
}

/** A null id is a new habit. */
export async function saveHabitAction(
  locale: string,
  habitId: string | null,
  name: string,
): Promise<SpaceResult<SpaceHabit>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ habits }) =>
      habitOf(
        habitId === null
          ? await habits.create({ name })
          : await habits.rename(String(habitId), name),
      ),
    ),
  );
}

/** Which days may be marked is the service's to say, from the server's own clock. */
export async function markHabitAction(
  locale: string,
  habitId: string,
  mark: { readonly date: string; readonly done: boolean; readonly timeZone: string },
): Promise<SpaceResult<SpaceHabit>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ habits }) =>
      habitOf(
        await habits.mark(String(habitId), {
          date: mark.date,
          done: mark.done === true,
          timeZone: mark.timeZone,
        }),
      ),
    ),
  );
}

export async function deleteHabitAction(
  locale: string,
  habitId: string,
): Promise<SpaceResult<string>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ habits }, session) =>
      receiptFor(session, 'habit', await habits.remove(String(habitId))),
    ),
  );
}

export async function restoreHabitAction(
  locale: string,
  receipt: string,
): Promise<SpaceResult<SpaceHabit>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ habits }, session) =>
      habitOf(await habits.restore(redeem(session, 'habit', receipt))),
    ),
  );
}

export async function searchNotesAction(
  locale: string,
  search: string,
): Promise<SpaceResult<readonly SpaceNote[]>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) =>
      (await notes.list({ search: String(search) })).map(noteOf),
    ),
  );
}

export async function openNoteAction(
  locale: string,
  noteId: string,
): Promise<SpaceResult<SpaceNoteText & { readonly note: SpaceNote }>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) => {
      const view = await notes.get(uuidOf(noteId));
      return { id: view.id, title: view.title, body: view.body, note: noteOf(view) };
    }),
  );
}

export async function saveNoteAction(
  locale: string,
  noteId: string | null,
  input: { readonly title: string; readonly body: string },
): Promise<SpaceResult<SpaceNote>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) =>
      noteOf(
        noteId === null ? await notes.create(input) : await notes.update(uuidOf(noteId), input),
      ),
    ),
  );
}

export async function pinNoteAction(
  locale: string,
  noteId: string,
  pinned: boolean,
): Promise<SpaceResult<SpaceNote>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) => {
      const id = uuidOf(noteId);
      await notes.setPinned(id, pinned === true);
      return noteOf(await notes.get(id));
    }),
  );
}

export async function deleteNoteAction(locale: string, noteId: string): Promise<SpaceResult<null>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) => {
      await notes.remove(uuidOf(noteId));
      return null;
    }),
  );
}

/**
 * Set or move a note's reminder. `when` is what the person chose on their own
 * clock (`local` + `timeZone`), or — for Undo — the instant it was moved from.
 *
 * `expectedAt` is the Undo's precondition: only while the reminder is still
 * where the move put it, so a second Undo, or one racing another change,
 * changes nothing. A time already past is refused.
 *
 * `repeat` (D-632) is what the person chose; left out, a reminder that repeats
 * goes on repeating. Undo sends back the whole series it had.
 */
export async function remindNoteAction(
  locale: string,
  noteId: string,
  when: { readonly timeZone: string; readonly repeat?: Repeat | RepeatSeries | null } & (
    { readonly local: string; readonly at?: undefined } | { readonly at: string }
  ),
  expectedAt?: string,
): Promise<SpaceResult<SpaceNote>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) => {
      const id = uuidOf(noteId);
      const { timeZone } = when;
      if (!isReminderTimeZone(String(timeZone))) throw new Refused('invalid');
      const remindAt =
        when.at !== undefined ? new Date(String(when.at)) : instantForIntent(when.local, timeZone);
      if (!remindAt || Number.isNaN(remindAt.getTime())) throw new Refused('invalid');
      const current = await notes.get(id);
      if (expectedAt !== undefined && current.reminder?.remindAt.toISOString() !== expectedAt) {
        throw new Refused('moved');
      }
      if (remindAt.getTime() <= systemClock.now().getTime()) throw new Refused('past');
      await notes.setReminder(id, {
        remindAt,
        timeZone,
        ...(when.at === undefined ? { local: when.local } : {}),
        ...(when.repeat === undefined ? {} : { repeat: when.repeat }),
      });
      return noteOf(await notes.get(id));
    }),
  );
}

/**
 * Quick add's reminder (D-631): a note with a reminder, both or neither. The
 * time is read on the person's own clock, and one already past is refused.
 */
export async function addReminderAction(
  locale: string,
  input: {
    readonly title: string;
    readonly local: string;
    readonly timeZone: string;
    readonly repeat: Repeat | null;
  },
): Promise<SpaceResult<SpaceNote>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) => {
      const timeZone = String(input.timeZone);
      if (!isReminderTimeZone(timeZone)) throw new Refused('invalid');
      const remindAt = instantForIntent(String(input.local), timeZone);
      if (!remindAt) throw new Refused('invalid');
      if (remindAt.getTime() <= systemClock.now().getTime()) throw new Refused('past');
      const { id } = await notes.create({ title: input.title });
      const { local, repeat } = input;
      await notes.setReminder(id, { remindAt, timeZone, local, repeat });
      return noteOf(await notes.get(id));
    }),
  );
}

/** Undo of done: only while it is still done, at the time it had. */
export async function undoDoneReminderAction(
  locale: string,
  noteId: string,
  at: string,
): Promise<SpaceResult<SpaceNote>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) => {
      const id = uuidOf(noteId);
      await notes.undoDone(id, new Date(String(at)));
      return noteOf(await notes.get(id));
    }),
  );
}

export async function finishReminderAction(
  locale: string,
  noteId: string,
  how: 'done' | 'clear',
  /** The time the person was looking at: a later one is never finished with it. */
  at?: string,
): Promise<SpaceResult<SpaceNote>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) => {
      const id = uuidOf(noteId);
      if (how === 'clear') await notes.clearReminder(id);
      else if (!(await notes.markDone(id, at === undefined ? undefined : new Date(String(at))))) {
        throw new Refused('moved');
      }
      return noteOf(await notes.get(id));
    }),
  );
}

function uuidOf(value: unknown): string {
  if (typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    return value;
  }
  throw new Refused('missing');
}
