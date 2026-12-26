'use client';

import { useEffect, useRef, type RefObject } from 'react';
import {
  LONG_PRESS_MS,
  LONG_PRESS_TOLERANCE_PX,
  MOUSE_DRAG_THRESHOLD_PX,
  travelled,
} from './calendar-drag';

/**
 * D-628 (My Space) — A PRESS THAT BECOMES A DRAG, for anything that moves under
 * the pointer rather than onto a day. The calendar's rules exactly (D-353,
 * `calendar-drag.ts`): a mouse drags after 5 px, so a click still clicks; a
 * finger lifts after a 380 ms hold without moving 8 px, so moving earlier
 * scrolls the page; Escape puts it back; and `onEnd(true)` is the ONE place a
 * change is committed.
 *
 * `touch: 'now'` is for a handle that does nothing else (a grip, a corner):
 * the finger drags at once. Give that handle `touch-action: none`.
 *
 * A drag is never the only way (WCAG 2.5.7): the caller offers another.
 */
export interface PressDragPoint {
  /** How far the pointer is from where it went down, in CSS pixels. */
  readonly dx: number;
  readonly dy: number;
  readonly x: number;
  readonly y: number;
}

/** How a finger starts it: after a hold, at once, or not at all. */
export type PressDragTouch = 'hold' | 'now' | 'never';

export interface PressDragOptions {
  /** What can be pressed, inside the root. */
  readonly selector: string;
  /** A press that starts inside one of these is not this drag's. */
  readonly ignore?: string | undefined;
  readonly touch: PressDragTouch | ((source: HTMLElement) => PressDragTouch);
  /** The drag begins. Return false to refuse it. */
  readonly onStart: (source: HTMLElement) => boolean;
  readonly onMove: (point: PressDragPoint) => void;
  /** It ended: `commit` is false when it was cancelled. */
  readonly onEnd: (commit: boolean) => void;
}

export function usePressDrag(
  rootRef: RefObject<HTMLElement | null>,
  options: PressDragOptions,
): void {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    let press: {
      readonly source: HTMLElement;
      readonly id: number;
      /** Null for a mouse or a pen. */
      readonly touch: PressDragTouch | null;
      readonly startX: number;
      readonly startY: number;
      x: number;
      y: number;
      live: boolean;
      timer?: number;
    } | null = null;

    const report = () => {
      if (!press?.live) return;
      const { startX, startY, x, y } = press;
      latest.current.onMove({ dx: x - startX, dy: y - startY, x, y });
    };
    const begin = () => {
      if (!press || press.live) return;
      if (!latest.current.onStart(press.source)) {
        press = null;
        return;
      }
      press.live = true;
      document.documentElement.style.userSelect = 'none';
    };
    const end = (commit: boolean) => {
      const was = press;
      press = null;
      if (!was) return;
      window.clearTimeout(was.timer);
      if (!was.live) return;
      document.documentElement.style.userSelect = '';
      latest.current.onEnd(commit);
      if (!commit) return;
      // The click that follows a drag must not open what it moved.
      const swallow = (click: Event) => {
        click.stopPropagation();
        click.preventDefault();
      };
      document.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => document.removeEventListener('click', swallow, true), 0);
    };

    const onDown = (event: PointerEvent) => {
      const { selector, ignore, touch: rule } = latest.current;
      if (press || event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || (ignore && target.closest(ignore))) return;
      const source = target.closest<HTMLElement>(selector);
      if (!source || !root.contains(source)) return;
      const finger = event.pointerType === 'touch';
      const touch = finger ? (typeof rule === 'function' ? rule(source) : rule) : null;
      if (touch === 'never') return;
      press = {
        source,
        id: event.pointerId,
        touch,
        startX: event.clientX,
        startY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        live: false,
      };
      if (touch === 'hold') press.timer = window.setTimeout(begin, LONG_PRESS_MS);
    };
    const onMove = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      press.x = event.clientX;
      press.y = event.clientY;
      if (!press.live) {
        const dx = press.x - press.startX;
        const dy = press.y - press.startY;
        if (press.touch === 'hold') {
          if (travelled(dx, dy, LONG_PRESS_TOLERANCE_PX)) {
            window.clearTimeout(press.timer);
            press = null;
          }
          return;
        }
        if (!travelled(dx, dy, MOUSE_DRAG_THRESHOLD_PX)) return;
        begin();
      }
      report();
    };
    const onUp = (event: PointerEvent) => {
      if (press && event.pointerId === press.id) end(true);
    };
    const onCancel = (event: PointerEvent) => {
      if (press && event.pointerId === press.id) end(false);
    };
    // Once lifted, the page must not scroll away under the finger.
    const onTouchMove = (event: TouchEvent) => {
      if (press?.live && event.cancelable) event.preventDefault();
    };
    const onContextMenu = (event: Event) => {
      if (press?.touch) event.preventDefault();
    };
    const onNativeDrag = (event: Event) => {
      if (press) event.preventDefault();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !press?.live) return;
      event.stopPropagation();
      end(false);
    };
    // The page moved under a still pointer: say where it is now.
    const onScroll = () => report();

    root.setAttribute('data-drag-ready', '');
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    root.addEventListener('contextmenu', onContextMenu);
    root.addEventListener('dragstart', onNativeDrag);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      end(false);
      root.removeAttribute('data-drag-ready');
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('contextmenu', onContextMenu);
      root.removeEventListener('dragstart', onNativeDrag);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [rootRef]);
}
