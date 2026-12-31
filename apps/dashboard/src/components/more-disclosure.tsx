'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * "⋯" — WHERE A PRODUCT CONTROL THE PROTOTYPE DOES NOT DRAW IS KEPT (review of
 * #67, rule 2): the Studio's language, template, goal and other formats, its
 * other AI edits and "Compare previews", Media's "New folder". One floating
 * panel, the glass every "Filters" uses; nothing it holds is lost, and nothing
 * the prototype draws moves for it.
 *
 * A native disclosure (opens without script and from the keyboard); with
 * script it closes on a press outside, on Escape, and when a link or button
 * inside it is followed with `closeOnPick` (`data-keep-open` on a button that
 * only turns the panel's own page keeps it open).
 */
export function MoreDisclosure({
  label,
  chosen = null,
  testId = 'content-more',
  align = 'start',
  closeOnPick = false,
  summary,
  summaryClassName = 'bsp-chip bsp-fdis-chip',
  up = false,
  children,
}: {
  readonly label: string;
  readonly chosen?: string | null;
  readonly testId?: string;
  /** Which side the panel opens from: under the chip's start, or its end. */
  readonly align?: 'start' | 'end';
  readonly closeOnPick?: boolean;
  /**
   * A face other than "⋯" — the prototype's own button for what the panel
   * holds (Team's "+ Invite", Billing's "Change plan"), styled as it draws it.
   */
  readonly summary?: ReactNode;
  readonly summaryClassName?: string;
  /** The panel opens above the face — for a control in a bar at the bottom. */
  readonly up?: boolean;
  readonly children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement | null>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const panel = ref.current;
      if (!panel?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape') return;
        panel.open = false;
        panel.querySelector('summary')?.focus();
        return;
      }
      // The path of the press, not where its button is now: a button that turns
      // the panel's own page is already gone from it when this runs.
      if (!event.composedPath().includes(panel)) panel.open = false;
    };
    /*
     * Round 4 (5.1) — CLOSED ON THE CLICK, NOT ON THE PRESS. Closing on
     * `pointerdown` shrank the page under the pointer (a tall panel, Approvals'
     * every-channel previews, is part of the scroll height), so the button the
     * press began on had moved by the release and the click was lost — "Approve"
     * pressed with the review's "⋯" open did nothing. On `click` the press has
     * already landed where it was aimed; the panel closes after.
     */
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  return (
    <details
      ref={ref}
      className="bsp-fdis"
      onClick={(event) => {
        if (!closeOnPick || !ref.current) return;
        const picked = (event.target as HTMLElement).closest('a, button');
        if (picked && !picked.matches('summary, summary *, [data-keep-open]'))
          ref.current.open = false;
      }}
    >
      {summary !== undefined ? (
        <summary className={summaryClassName} data-testid={testId}>
          {summary}
        </summary>
      ) : (
        <summary className={summaryClassName} aria-label={label} title={label} data-testid={testId}>
          {chosen ? <span>{chosen}</span> : null}
          <span aria-hidden="true">⋯</span>
        </summary>
      )}
      <div
        className={`bsp-fdis-panel${align === 'start' ? ' bsp-fdis-start' : ''}${up ? ' bsp-fdis-up' : ''}`}
      >
        <div className="bsp-fdis-form">{children}</div>
      </div>
    </details>
  );
}
