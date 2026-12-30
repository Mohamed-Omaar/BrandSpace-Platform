import { createHmac, timingSafeEqual } from 'node:crypto';
import { isId } from './personal-values';

/**
 * MY SPACE (D-629) — WHAT UNDO GIVES BACK.
 *
 * Deleting a project, a link or a habit really deletes it. The answer carries
 * what was deleted, SIGNED, and Undo sends it back: nothing is kept on the
 * server, and nothing can come back that was not there. That is what lets a
 * restored habit have days older than the last seven, which nobody may mark by
 * hand — the signature proves the habit had them.
 *
 * A receipt is good for one person in one workspace, for a short time, and
 * restores the same ids, so using it twice brings one thing back.
 */

export const PERSONAL_UNDO_MS = 10 * 60_000;

export interface PersonalUndoScope {
  readonly workspaceId: string;
  readonly ownerUserId: string;
}

export interface PersonalUndoPayloads {
  readonly project: {
    readonly id: string;
    readonly name: string;
    readonly goal: string;
    readonly goalDate: string | null;
    readonly colour: string;
    readonly createdAt: string;
    readonly links: readonly {
      readonly id: string;
      readonly name: string;
      readonly url: string;
      readonly position: number;
    }[];
    /** Its pictures in Media (D-632). A receipt from the release before has none. */
    readonly pictures?: readonly { readonly assetId: string; readonly position: number }[];
    /** The tasks that were in it. */
    readonly taskIds: readonly string[];
  };
  readonly link: {
    readonly id: string;
    readonly projectId: string;
    readonly name: string;
    readonly url: string;
    readonly position: number;
  };
  readonly habit: {
    readonly id: string;
    readonly name: string;
    readonly createdAt: string;
    /** Every day it was marked, not only the last seven. */
    readonly days: readonly string[];
  };
}
export type PersonalUndoKind = keyof PersonalUndoPayloads;

const signature = (key: string, body: string) => createHmac('sha256', key).update(body).digest();

export function signPersonalUndo<K extends PersonalUndoKind>(
  key: string,
  scope: PersonalUndoScope,
  now: Date,
  kind: K,
  payload: PersonalUndoPayloads[K],
): string {
  const { workspaceId, ownerUserId } = scope;
  const until = now.getTime() + PERSONAL_UNDO_MS;
  const body = Buffer.from(
    JSON.stringify([kind, workspaceId, ownerUserId, until, payload]),
    'utf8',
  ).toString('base64url');
  return `${body}.${signature(key, body).toString('base64url')}`;
}

/** The signed contents, or null: forged, changed, too old, another person's or another kind. */
export function openPersonalUndo<K extends PersonalUndoKind>(
  key: string,
  scope: PersonalUndoScope,
  now: Date,
  kind: K,
  receipt: unknown,
): PersonalUndoPayloads[K] | null {
  if (typeof receipt !== 'string') return null;
  const [body, mark, ...rest] = receipt.split('.');
  if (!body || !mark || rest.length > 0) return null;
  const given = Buffer.from(mark, 'base64url');
  const wanted = signature(key, body);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  // Signed by this server, so its shape is the one written above.
  const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as [
    PersonalUndoKind,
    string,
    string,
    number,
    PersonalUndoPayloads[K] & { readonly id: string },
  ];
  const [was, workspaceId, ownerUserId, until, payload] = parsed;
  return was === kind &&
    workspaceId === scope.workspaceId &&
    ownerUserId === scope.ownerUserId &&
    until > now.getTime() &&
    isId(payload.id)
    ? payload
    : null;
}
