'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { showToast } from '@brandspace/ui';
import {
  FOCUS_START,
  focusClock,
  leftOf,
  paused,
  settled,
  started,
  type FocusState,
  type FocusStore,
} from './focus';
import { say, type Words } from './words';

/** MY SPACE (D-629) — the focus timer (`focus.ts`), as the page shows it. */

const atStart = () => FOCUS_START;

/** The timer as it is now, drawn again each time its second changes. */
function useFocus(store: FocusStore): {
  readonly state: FocusState;
  readonly left: number;
  readonly hidden: boolean;
} {
  const state = useSyncExternalStore(store.subscribe, store.read, atStart);
  const [at, setAt] = useState({ now: 0, hidden: false });
  useEffect(() => {
    let timer: number | undefined;
    const tick = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      setAt({ now, hidden: document.hidden });
      if (state.endsAt === null) return;
      timer = window.setTimeout(tick, leftOf(state, now) % 1000 || 1000);
    };
    tick();
    // A background tab is slowed down; coming back to it is right at once.
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [state]);
  return { state, left: leftOf(state, at.now), hidden: at.hidden };
}

/**
 * THE RUNNING CLOCK. It belongs to the page, not to the widget, so hiding the
 * widget stops nothing. It ends a period, says so on the page — no sound and no
 * browser notification (owner, D-629) — and keeps the time left in the tab's
 * title while the timer runs.
 */
export function FocusClock({ store, t }: { readonly store: FocusStore; readonly t: Words }) {
  const { state, left, hidden } = useFocus(store);
  const running = state.endsAt !== null;

  const openedAt = useRef(0);
  useEffect(() => {
    openedAt.current = Date.now();
  }, []);
  useEffect(() => {
    // Asked of the store and the clock again: another tab may have been first.
    const current = store.read();
    const next = settled(current, Date.now());
    if (next === current) return;
    store.write(next);
    // One that ended while nobody was here is simply over.
    if ((current.endsAt ?? 0) < openedAt.current) return;
    showToast({
      tone: 'success',
      message: t[`mySpace.focus.over.${current.phase}`] ?? '',
      testId: 'my-space-focus-over',
    });
  }, [store, state, left, t]);

  // The browser wakes a background tab once a minute, so there it says minutes.
  const time = hidden
    ? say(t, 'mySpace.focus.minutes', { count: Math.ceil(left / 60_000) })
    : focusClock(left);
  const title = running && left > 0 ? `${time} · ${t[`mySpace.focus.${state.phase}`]}` : null;
  const shown = useRef<{ readonly before: string; readonly ours: string } | null>(null);
  const restore = () => {
    // Only while it is still ours: the page gone to has a title of its own.
    if (shown.current && document.title === shown.current.ours) {
      document.title = shown.current.before;
    }
    shown.current = null;
  };
  useEffect(() => {
    if (title === null) {
      restore();
      return;
    }
    const before = shown.current?.ours === document.title ? shown.current.before : document.title;
    shown.current = { before, ours: title };
    document.title = title;
  }, [title]);
  useEffect(() => restore, []);
  return null;
}

export function FocusWidget({ store, t }: { readonly store: FocusStore; readonly t: Words }) {
  const { state, left } = useFocus(store);
  const running = state.endsAt !== null;
  const write = (change: (state: FocusState, now: number) => FocusState) =>
    store.write(change(store.read(), Date.now()));
  return (
    <div className="bsp-ms-focus" data-phase={state.phase} data-testid="my-space-focus">
      <p className="bsp-ms-focus-p" role="status" data-testid="my-space-focus-phase">
        {t[`mySpace.focus.${state.phase}`]}
      </p>
      <p className="bsp-ms-focus-t bsp-ltr" role="timer" data-testid="my-space-focus-time">
        {focusClock(left)}
      </p>
      <div className="bsp-ms-focus-b">
        <button
          type="button"
          className="bsp-btn bsp-sm bsp-pur"
          onClick={() => write(running ? paused : started)}
          data-testid="my-space-focus-start"
        >
          {t[running ? 'mySpace.focus.pause' : 'mySpace.focus.start']}
        </button>
        <button
          type="button"
          className="bsp-btn bsp-sm bsp-sec"
          onClick={() => write(() => FOCUS_START)}
          data-testid="my-space-focus-reset"
        >
          {t['mySpace.focus.reset']}
        </button>
      </div>
    </div>
  );
}
