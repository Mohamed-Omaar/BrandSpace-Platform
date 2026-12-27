import {
  SPACE_COLUMNS,
  SPACE_MAX_ROWS,
  SPACE_MIN_SIZE,
  pack,
  type SpaceBox,
  type SpaceWidgetId,
  type SpaceWidth,
} from '@brandspace/collaboration/space-layout';

/**
 * MY SPACE (D-628) — THE WIDGET GRID'S GEOMETRY. Pure: boxes in, boxes out, in
 * columns and rows counted from the inline-start edge, so the same numbers
 * serve both directions.
 */

export { pack };

export const ROW_PX = 40;
export const GAP_PX = 14;

/** Which of the three grids fits: one column on a phone or in a narrow space. */
export function widthFor(container: number, viewport: number): SpaceWidth {
  if (viewport < 768 || container < 560) return 'narrow';
  return container < 860 ? 'medium' : 'wide';
}

export function minSize(id: SpaceWidgetId, width: SpaceWidth): readonly [number, number] {
  const [w, h] = SPACE_MIN_SIZE[id];
  return [Math.min(w, SPACE_COLUMNS[width]), h];
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const middle = (box: SpaceBox) => box.y + box.h / 2;

/** Put a widget at a column and row; a neighbour it mostly covers trades places with it. */
export function moveTo(
  boxes: readonly SpaceBox[],
  hidden: readonly SpaceWidgetId[],
  width: SpaceWidth,
  id: SpaceWidgetId,
  to: { readonly x: number; readonly y: number },
): SpaceBox[] {
  const from = boxes.find((box) => box.id === id);
  if (!from) return [...boxes];
  const x = clamp(to.x, 0, SPACE_COLUMNS[width] - from.w);
  const y = Math.max(0, to.y);
  const next = boxes.map((box) => {
    if (box.id === id) return { ...from, x, y };
    if (x === from.x || box.w > from.w || hidden.includes(box.id)) return box;
    const across = Math.min(x + from.w, box.x + box.w) - Math.max(x, box.x);
    const down = Math.min(y + from.h, box.y + box.h) - Math.max(y, box.y);
    const beside = box.x >= from.x + from.w || box.x + box.w <= from.x;
    return beside && across > 0 && down > 0 && across * down > 0.5 * box.w * box.h
      ? { ...box, x: from.x, y: Math.max(0, from.y + box.y - y) }
      : box;
  });
  return pack(next, hidden, width, id, y > from.y && x === from.x ? y + from.h : y);
}

export function resizeTo(
  boxes: readonly SpaceBox[],
  hidden: readonly SpaceWidgetId[],
  width: SpaceWidth,
  id: SpaceWidgetId,
  size: { readonly w: number; readonly h: number },
): SpaceBox[] {
  const from = boxes.find((box) => box.id === id);
  if (!from) return [...boxes];
  const [minW, minH] = minSize(id, width);
  const next = {
    ...from,
    w: clamp(size.w, minW, SPACE_COLUMNS[width] - from.x),
    h: clamp(size.h, minH, SPACE_MAX_ROWS),
  };
  return pack(
    boxes.map((box) => (box.id === id ? next : box)),
    hidden,
    width,
    id,
    from.y,
  );
}

/** One keyboard step: across a column, or past the next widget above or below. */
export function nudge(
  boxes: readonly SpaceBox[],
  hidden: readonly SpaceWidgetId[],
  width: SpaceWidth,
  id: SpaceWidgetId,
  step: { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1 },
): SpaceBox[] {
  const from = boxes.find((box) => box.id === id);
  if (!from) return [...boxes];
  if (step.x !== 0) {
    const x = clamp(from.x + step.x, 0, SPACE_COLUMNS[width] - from.w);
    return pack(
      boxes.map((box) => (box.id === id ? { ...from, x } : box)),
      hidden,
      width,
      id,
      from.y,
    );
  }
  const next = boxes
    .filter(
      (box) =>
        box.id !== id &&
        !hidden.includes(box.id) &&
        box.x < from.x + from.w &&
        from.x < box.x + box.w &&
        (step.y > 0 ? box.y >= from.y + from.h : box.y < from.y),
    )
    .sort((a, b) => step.y * (a.y - b.y))[0];
  if (!next) return [...boxes];
  return pack(boxes, hidden, width, id, middle(next) + step.y * 0.01);
}

export function rowsOf(boxes: readonly SpaceBox[], hidden: readonly SpaceWidgetId[]): number {
  return Math.max(
    0,
    ...boxes.filter((box) => !hidden.includes(box.id)).map((box) => box.y + box.h),
  );
}
