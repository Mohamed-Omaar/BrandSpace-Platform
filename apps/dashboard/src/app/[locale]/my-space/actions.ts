'use server';

import { randomUUID } from 'node:crypto';
import { unstable_rethrow } from 'next/navigation';
import { instantForIntent } from '@brandspace/content';
import { isReminderTimeZone } from '@brandspace/collaboration';
import { createLogger, internalErrorFields, isAppError, systemClock } from '@brandspace/shared';
import { inPersonalSpace } from '../../../server/personal-notes-context';
import { itemOf, mySpaceMonth, noteOf } from '../../../server/my-space';
import type {
  SpaceFailure,
  SpaceItem,
  SpaceItemInput,
  SpaceMonth,
  SpaceNote,
  SpaceNoteText,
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
  input: SpaceItemInput & { readonly done?: boolean },
): Promise<SpaceResult<SpaceItem>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ space }) => {
      const created = await space.create(input);
      // Undoing the delete of a finished task brings it back finished.
      return itemOf(input.done === true ? await space.setDone(created.id, true) : created);
    }),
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
 */
export async function remindNoteAction(
  locale: string,
  noteId: string,
  when: { readonly timeZone: string } & (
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
      await notes.setReminder(id, { remindAt, timeZone });
      return noteOf(await notes.get(id));
    }),
  );
}

export async function finishReminderAction(
  locale: string,
  noteId: string,
  how: 'done' | 'clear',
): Promise<SpaceResult<SpaceNote>> {
  return answer(() =>
    inPersonalSpace(localeOf(locale), async ({ notes }) => {
      const id = uuidOf(noteId);
      if (how === 'done') await notes.markDone(id);
      else await notes.clearReminder(id);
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
