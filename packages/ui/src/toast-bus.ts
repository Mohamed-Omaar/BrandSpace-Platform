import type { Tone } from './feedback';

/**
 * C8 (Phase 2B-2b) — HOW CLIENT CODE ASKS THE ONE `ToastHost` FOR A TOAST.
 *
 * A neutral module, not the host's `'use client'` file: that file may export
 * only components, hooks and types (`design-system.test.ts`). The host
 * listens for this event; nothing else renders a toast.
 */
export interface ToastMessage {
  readonly tone: Tone;
  readonly message: string;
  readonly action?:
    | {
        readonly label: string;
        readonly onAction: () => void;
        readonly testId?: string | undefined;
      }
    | undefined;
  readonly testId?: string | undefined;
}

export const TOAST_EVENT = 'brandspace:toast';

/** The last toast no host was there to take, and the page it was raised on. */
let waiting: { readonly toast: ToastMessage; readonly page: string } | null = null;

const pageNow = () => `${window.location.pathname}${window.location.search}`;

/**
 * Shows `toast` in the page's host, replacing whatever it was showing.
 *
 * THE HOST CAN BE LATER THAN THE PAGE. It hydrates in its own Suspense
 * boundary, and React holds that back while a server action is running, so a
 * page that asks the server for something as it opens (My Space, for another
 * month) works before its host listens. A toast raised then waits for the host.
 */
export function showToast(toast: ToastMessage): void {
  if (typeof window === 'undefined') return;
  const event = new CustomEvent<ToastMessage>(TOAST_EVENT, { detail: toast, cancelable: true });
  // A host takes it with `preventDefault`, which makes this `false`.
  waiting = window.dispatchEvent(event) ? { toast, page: pageNow() } : null;
}

/** The toast that waited for a host, once; none if the reader has left its page. */
export function takeWaitingToast(): ToastMessage | null {
  const held = waiting;
  waiting = null;
  return held && held.page === pageNow() ? held.toast : null;
}

/**
 * MO10 (Phase 2B-2b, owner option A) — AN INCOMING MENTION, as the shell hands
 * it to the host: the sender's initial, the title ("Sam mentioned you"), one
 * line of context, and where Open goes. The server reads only unread mentions
 * by OTHER people (`NotesService.incomingMentions`).
 */
export interface IncomingNotice {
  readonly id: string;
  readonly initial: string;
  readonly title: string;
  readonly context: string | null;
  readonly href: string;
}

/** The session key holding the mentions this browser tab has already announced. */
export const INCOMING_SEEN_KEY = 'brandspace.incoming.seen';

/**
 * The notice to show now: the newest one this tab has not announced yet.
 * "Once per notification per browser tab" (owner answer 1) — `seen` is that
 * tab's memory; the list is already newest first.
 */
export function pickIncoming(
  incoming: readonly IncomingNotice[],
  seen: readonly string[],
): IncomingNotice | null {
  return incoming.find((notice) => !seen.includes(notice.id)) ?? null;
}
