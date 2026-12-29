/**
 * MY SPACE — STAGE 2 (D-629), kept word for word from
 * `packages/collaboration/src/space-layout.ts` as it was before the Today and
 * Reminders widgets (D-631). A layout saved by a later release has to be read by
 * this one, during a deploy and after a rollback. Never "fix" it: it is what is
 * running somewhere.
 */
/**
 * MY SPACE (D-628) — THE PAGE'S LAYOUT, as data.
 *
 * Which widgets are shown and where, at each of the three widths the grid has.
 * Ids, whole numbers and nothing else: no text a person typed can be stored
 * here. Pure, with no imports, so the browser can use the same names
 * (`@brandspace/collaboration/space-layout`).
 */

/** Stage 1's three: all that version 1 of the layout, and the release that reads it, know. */
const FIRST_WIDGETS = ['day', 'tasks', 'notes'] as const;
export const SPACE_WIDGETS = [...FIRST_WIDGETS, 'projects', 'habits', 'focus'] as const;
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
  readonly version: 2;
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
  projects: [3, 5],
  habits: [3, 5],
  focus: [3, 5],
};
export const SPACE_MAX_ROWS = 24;

export const DEFAULT_SPACE_LAYOUT: SpaceLayout = {
  version: 2,
  hidden: [],
  wide: [
    { id: 'day', x: 0, y: 0, w: 12, h: 8 },
    { id: 'tasks', x: 0, y: 8, w: 5, h: 9 },
    { id: 'notes', x: 5, y: 8, w: 7, h: 9 },
    { id: 'projects', x: 0, y: 17, w: 5, h: 8 },
    { id: 'habits', x: 5, y: 17, w: 4, h: 8 },
    { id: 'focus', x: 9, y: 17, w: 3, h: 8 },
  ],
  medium: [
    { id: 'day', x: 0, y: 0, w: 6, h: 8 },
    { id: 'tasks', x: 0, y: 8, w: 3, h: 9 },
    { id: 'notes', x: 3, y: 8, w: 3, h: 9 },
    { id: 'projects', x: 0, y: 17, w: 6, h: 7 },
    { id: 'habits', x: 0, y: 24, w: 3, h: 8 },
    { id: 'focus', x: 3, y: 24, w: 3, h: 8 },
  ],
  narrow: [
    { id: 'day', x: 0, y: 0, w: 1, h: 9 },
    { id: 'tasks', x: 0, y: 9, w: 1, h: 9 },
    { id: 'notes', x: 0, y: 18, w: 1, h: 9 },
    { id: 'projects', x: 0, y: 27, w: 1, h: 9 },
    { id: 'habits', x: 0, y: 36, w: 1, h: 8 },
    { id: 'focus', x: 0, y: 44, w: 1, h: 6 },
  ],
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const within = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

function parseBoxes(
  value: unknown,
  width: SpaceWidth,
  ids: readonly SpaceWidgetId[],
): SpaceBox[] | null {
  const columns = SPACE_COLUMNS[width];
  // The widgets, one above another, never reach further than this.
  const maxY = SPACE_MAX_ROWS * ids.length;
  if (!Array.isArray(value) || value.length !== ids.length) return null;
  const boxes: SpaceBox[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) return null;
    const { x, y, w, h } = entry;
    const id = ids.find((known) => known === entry['id']);
    if (!id) return null;
    const [minW, minH] = SPACE_MIN_SIZE[id];
    if (
      boxes.some((box) => box.id === id) ||
      !within(w, Math.min(minW, columns), columns) ||
      !within(h, minH, SPACE_MAX_ROWS) ||
      !within(x, 0, columns - w) ||
      !within(y, 0, maxY)
    ) {
      return null;
    }
    boxes.push({ id, x, y, w, h });
  }
  return boxes;
}

/** What both versions hold, for the widgets each knows. */
type Arrangement = Omit<SpaceLayout, 'version'>;

function parseArrangement(
  value: Record<string, unknown>,
  ids: readonly SpaceWidgetId[],
): Arrangement | null {
  const hidden = value['hidden'];
  if (!Array.isArray(hidden) || !hidden.every((id) => ids.includes(id))) return null;
  if (new Set(hidden).size !== hidden.length) return null;
  const wide = parseBoxes(value['wide'], 'wide', ids);
  const medium = parseBoxes(value['medium'], 'medium', ids);
  const narrow = parseBoxes(value['narrow'], 'narrow', ids);
  return wide && medium && narrow ? { hidden, wide, medium, narrow } : null;
}

const isFirst = (id: SpaceWidgetId): boolean => (FIRST_WIDGETS as readonly string[]).includes(id);

/**
 * VERSION 1 BECOMES VERSION 2 (D-629): its places, sizes and hidden widgets
 * stay exactly as they are, and the newer widgets go below them all, as they
 * were in `last` or as the default draws them.
 */
function upgrade(first: Arrangement, last: SpaceLayout | null): SpaceLayout {
  const newer = last ?? DEFAULT_SPACE_LAYOUT;
  const under = (width: SpaceWidth): SpaceBox[] => {
    const added = newer[width].filter((box) => !isFirst(box.id));
    const bottom = Math.max(...first[width].map((box) => box.y + box.h));
    // Closed up first, so that hidden or far-off ones cannot run past the limit.
    const closed = pack(added, [], width);
    return [...first[width], ...closed.map((box) => ({ ...box, y: bottom + box.y }))];
  };
  return {
    version: 2,
    hidden: [...first.hidden, ...newer.hidden.filter((id) => !isFirst(id))],
    wide: under('wide'),
    medium: under('medium'),
    narrow: under('narrow'),
  };
}

/**
 * A layout from anywhere outside this file — a request, or the stored row — or
 * null when it is not one. Only the known fields are carried over, so nothing
 * else can be stored or drawn. `last` is the one saved before it, if any.
 */
export function parseSpaceLayout(
  value: unknown,
  last: SpaceLayout | null = null,
): SpaceLayout | null {
  if (!isRecord(value)) return null;
  if (value['version'] === 2) {
    const all = parseArrangement(value, SPACE_WIDGETS);
    return all && { version: 2, ...all };
  }
  if (value['version'] !== 1) return null;
  // Saved by this release: the whole layout stands beside the first form.
  const whole = isRecord(value['v2']) ? parseSpaceLayout(value['v2']) : null;
  if (whole) return whole;
  const first = parseArrangement(value, FIRST_WIDGETS);
  return first && upgrade(first, last);
}

/**
 * WHAT IS STORED (D-629): the first form, which the release before this one
 * still reads during a deploy or after a rollback, and the whole layout in
 * `v2`, which that release does not look at. If it saves over them, `v2` goes
 * and the layout is upgraded again: the first three widgets as it left them.
 */
export function storedSpaceLayout(layout: SpaceLayout): Record<string, unknown> {
  // Closed up, hidden ones too: version 1 refuses a place lower than three can reach.
  const three = (width: SpaceWidth) =>
    pack(
      layout[width].filter((box) => isFirst(box.id)),
      [],
      width,
    );
  return {
    version: 1,
    hidden: layout.hidden.filter(isFirst),
    wide: three('wide'),
    medium: three('medium'),
    narrow: three('narrow'),
    v2: layout,
  };
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * Drop the shown widgets one after another, in the order of their middles, onto
 * whatever is already below them: none overlap and no gap is left above one.
 * `active` is the widget being moved, placed by `key` instead of its middle.
 * Hidden widgets keep their size and come back where they were.
 */
export function pack(
  boxes: readonly SpaceBox[],
  hidden: readonly SpaceWidgetId[],
  width: SpaceWidth,
  active?: SpaceWidgetId,
  key = 0,
): SpaceBox[] {
  const columns = SPACE_COLUMNS[width];
  const floor = Array<number>(columns).fill(0);
  const orderOf = (box: SpaceBox) => (box.id === active ? key : box.y + box.h / 2);
  const shown = boxes
    .filter((box) => !hidden.includes(box.id))
    .sort(
      (a, b) =>
        orderOf(a) - orderOf(b) ||
        (a.id === active ? -1 : b.id === active ? 1 : 0) ||
        a.x - b.x ||
        a.id.localeCompare(b.id),
    );
  const placed = new Map<SpaceWidgetId, SpaceBox>();
  for (const box of shown) {
    const w = clamp(box.w, 1, columns);
    const x = clamp(box.x, 0, columns - w);
    const y = Math.max(...floor.slice(x, x + w));
    floor.fill(y + box.h, x, x + w);
    placed.set(box.id, { ...box, x, y, w });
  }
  return boxes.map((box) => placed.get(box.id) ?? box);
}
