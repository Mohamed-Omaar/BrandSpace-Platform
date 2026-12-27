/**
 * MY SPACE (D-629) — THE FOCUS TIMER. 25 minutes of focus, then 5 of break.
 *
 * KEPT IN THIS BROWSER ONLY, under the signed-in person's own id, and by its
 * END TIME while it runs: a reload, a sleeping laptop or a slowed background
 * tab cannot change how much is left. When a period ends the next one is ready
 * and waits for Start.
 */

export type FocusPhase = 'focus' | 'break';

export interface FocusState {
  readonly phase: FocusPhase;
  /** When it ends, in milliseconds, while it runs. Null is waiting or paused. */
  readonly endsAt: number | null;
  /** What was left when it stopped. */
  readonly leftMs: number;
}

/** The owner's two lengths (D-629). Not configuration. */
export const PHASE_MS: Readonly<Record<FocusPhase, number>> = {
  focus: 25 * 60_000,
  break: 5 * 60_000,
};

const ready = (phase: FocusPhase): FocusState => ({
  phase,
  endsAt: null,
  leftMs: PHASE_MS[phase],
});
export const FOCUS_START: FocusState = ready('focus');

export function leftOf(state: FocusState, now: number): number {
  if (state.endsAt === null) return state.leftMs;
  // Never more than a whole period, whatever happened to the computer's clock.
  return Math.max(0, Math.min(PHASE_MS[state.phase], state.endsAt - now));
}

export const started = (state: FocusState, now: number): FocusState =>
  state.endsAt === null ? { ...state, endsAt: now + state.leftMs } : state;

export const paused = (state: FocusState, now: number): FocusState =>
  settled({ ...state, endsAt: null, leftMs: leftOf(state, now) }, now);

/** The same state, or the next period waiting when this one has ended. */
export function settled(state: FocusState, now: number): FocusState {
  if (leftOf(state, now) > 0) return state;
  return ready(state.phase === 'focus' ? 'break' : 'focus');
}

/** What the browser kept, or the start when it is not a timer. */
export function parseFocus(text: string | null): FocusState {
  try {
    const value = JSON.parse(text ?? 'null') as Partial<FocusState> | null;
    const phase = value?.phase;
    if (phase !== 'focus' && phase !== 'break') return FOCUS_START;
    const { endsAt = null, leftMs } = value ?? {};
    if (typeof leftMs !== 'number' || !(leftMs > 0 && leftMs <= PHASE_MS[phase])) {
      return FOCUS_START;
    }
    if (endsAt !== null && !Number.isFinite(endsAt)) return FOCUS_START;
    return { phase, endsAt, leftMs };
  } catch {
    return FOCUS_START;
  }
}

/** `24:59`, counting the second it is in. */
export function focusClock(leftMs: number): string {
  const seconds = Math.ceil(leftMs / 1000);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`;
}

export interface FocusStore {
  readonly read: () => FocusState;
  readonly write: (state: FocusState) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

/** One person's timer in this browser. Every tab reads the same one. */
export function createFocusStore(userId: string): FocusStore {
  const key = `bs-my-space-focus:${userId}`;
  const listeners = new Set<() => void>();
  // Only when the browser will not keep anything: it then lasts as long as the page.
  let kept: { readonly text: string } | null = null;
  let last: { readonly text: string | null; readonly state: FocusState } | null = null;
  const text = (): string | null => {
    if (kept) return kept.text;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  return {
    read: () => {
      const now = text();
      if (last?.text !== now || !last) last = { text: now, state: parseFocus(now) };
      return last.state;
    },
    write: (state) => {
      const next = JSON.stringify(state);
      try {
        window.localStorage.setItem(key, next);
        kept = null;
      } catch {
        kept = { text: next };
      }
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      window.addEventListener('storage', listener);
      return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', listener);
      };
    },
  };
}
