/**
 * MY SPACE — THE RELEASE BEFORE STAGE 2 (D-629), kept word for word from
 * `packages/collaboration/src/space-layout.ts` as it was at D-628. A layout
 * saved by a later release has to be read by this one, during a deploy and after
 * a rollback. Never "fix" it: it is what is running somewhere.
 */
/**
 * MY SPACE (D-628) — THE PAGE'S LAYOUT, as data.
 *
 * Which widgets are shown and where, at each of the three widths the grid has.
 * Ids, whole numbers and nothing else: no text a person typed can be stored
 * here. Pure, with no imports, so the browser can use the same names
 * (`@brandspace/collaboration/space-layout`).
 */

export const SPACE_WIDGETS = ['day', 'tasks', 'notes'] as const;
export type SpaceWidgetId = (typeof SPACE_WIDGETS)[number];

/** The grid's widths, and how many columns each has. */
export const SPACE_COLUMNS = { wide: 12, medium: 6, narrow: 1 } as const;
export type SpaceWidth = keyof typeof SPACE_COLUMNS;
export const SPACE_WIDTHS = ['wide', 'medium', 'narrow'] as const satisfies readonly SpaceWidth[];

/** A widget's place, in columns and rows from the block-start inline-start corner. */
export interface SpaceBox {
  readonly id: SpaceWidgetId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SpaceLayout {
  readonly version: 1;
  readonly hidden: readonly SpaceWidgetId[];
  readonly wide: readonly SpaceBox[];
  readonly medium: readonly SpaceBox[];
  readonly narrow: readonly SpaceBox[];
}

/** The smallest a widget may be, [columns, rows]; a one-column grid has one column. */
export const SPACE_MIN_SIZE: Readonly<Record<SpaceWidgetId, readonly [number, number]>> = {
  day: [4, 6],
  tasks: [3, 5],
  notes: [3, 5],
};
export const SPACE_MAX_ROWS = 24;
/** Three widgets, one above another, never reach further than this. */
const MAX_Y = SPACE_MAX_ROWS * SPACE_WIDGETS.length;

export const DEFAULT_SPACE_LAYOUT: SpaceLayout = {
  version: 1,
  hidden: [],
  wide: [
    { id: 'day', x: 0, y: 0, w: 12, h: 8 },
    { id: 'tasks', x: 0, y: 8, w: 5, h: 9 },
    { id: 'notes', x: 5, y: 8, w: 7, h: 9 },
  ],
  medium: [
    { id: 'day', x: 0, y: 0, w: 6, h: 8 },
    { id: 'tasks', x: 0, y: 8, w: 3, h: 9 },
    { id: 'notes', x: 3, y: 8, w: 3, h: 9 },
  ],
  narrow: [
    { id: 'day', x: 0, y: 0, w: 1, h: 9 },
    { id: 'tasks', x: 0, y: 9, w: 1, h: 9 },
    { id: 'notes', x: 0, y: 18, w: 1, h: 9 },
  ],
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWidget = (value: unknown): value is SpaceWidgetId =>
  SPACE_WIDGETS.includes(value as SpaceWidgetId);

const within = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

function parseBoxes(value: unknown, width: SpaceWidth): SpaceBox[] | null {
  const columns = SPACE_COLUMNS[width];
  if (!Array.isArray(value) || value.length !== SPACE_WIDGETS.length) return null;
  const boxes: SpaceBox[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || !isWidget(entry['id'])) return null;
    const { id, x, y, w, h } = entry;
    const [minW, minH] = SPACE_MIN_SIZE[id];
    if (
      boxes.some((box) => box.id === id) ||
      !within(w, Math.min(minW, columns), columns) ||
      !within(h, minH, SPACE_MAX_ROWS) ||
      !within(x, 0, columns - w) ||
      !within(y, 0, MAX_Y)
    ) {
      return null;
    }
    boxes.push({ id, x, y, w, h });
  }
  return boxes;
}

/**
 * A layout from anywhere outside this file — a request, or the stored row — or
 * null when it is not one. Only the known fields are carried over, so nothing
 * else can be stored or drawn.
 */
export function parseSpaceLayout(value: unknown): SpaceLayout | null {
  if (!isRecord(value) || value['version'] !== 1) return null;
  const hidden = value['hidden'];
  if (!Array.isArray(hidden) || !hidden.every(isWidget)) return null;
  if (new Set(hidden).size !== hidden.length) return null;
  const wide = parseBoxes(value['wide'], 'wide');
  const medium = parseBoxes(value['medium'], 'medium');
  const narrow = parseBoxes(value['narrow'], 'narrow');
  return wide && medium && narrow ? { version: 1, hidden, wide, medium, narrow } : null;
}
