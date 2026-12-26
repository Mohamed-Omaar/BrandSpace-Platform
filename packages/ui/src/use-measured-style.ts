'use client';

import { useLayoutEffect, type RefObject } from 'react';

/**
 * D-628 (My Space) — MEASURED VALUES, handed to the stylesheet. A place on a
 * timeline or a grid is a number worked out from data, which no class can
 * name. It is set as custom properties before the first paint; every colour,
 * size and movement that uses them stays in the CSS file.
 */
export function useMeasuredStyle(
  ref: RefObject<HTMLElement | null>,
  values: Readonly<Record<`--${string}`, string | number>>,
): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    for (const [name, value] of Object.entries(values)) {
      element.style.setProperty(name, String(value));
    }
  });
}
