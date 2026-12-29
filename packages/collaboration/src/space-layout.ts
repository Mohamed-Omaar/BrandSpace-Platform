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
/** Stage 2's six (D-629): all that version 2 knows. */
const SECOND_WIDGETS = [...FIRST_WIDGETS, 'projects', 'habits', 'focus'] as const;
/** Every widget, in the order the page's menu lists them. */
export const SPACE_WIDGETS = [
  'today',
  'day',
  'tasks',
  'reminders',
  'projects',
  'notes',
  'habits',
  'focus',
] as const;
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
  readonly version: 3;
  readonly hidden: readonly SpaceWidgetId[];
  readonly wide: readonly SpaceBox[];
  readonly medium: readonly SpaceBox[];
  readonly narrow: readonly SpaceBox[];
}

/** The smallest a widget may be, [columns, rows]; a one-column grid has one column. */
export const SPACE_MIN_SIZE: Readonly<Record<SpaceWidgetId, readonly [number, number]>> = {
  today: [4, 5],
  day: [4, 6],
  tasks: [3, 5],
  notes: [3, 5],
  reminders: [3, 5],
  projects: [3, 5],
  habits: [3, 5],
  focus: [3, 5],
};
export const SPACE_MAX_ROWS = 24;

export const DEFAULT_SPACE_LAYOUT: SpaceLayout = {
  version: 3,
  hidden: [],
  wide: [
    { id: 'today', x: 0, y: 0, w: 8, h: 5 },
    { id: 'tasks', x: 8, y: 0, w: 4, h: 10 },
    { id: 'day', x: 0, y: 5, w: 8, h: 8 },
    { id: 'reminders', x: 8, y: 10, w: 4, h: 9 },
    { id: 'projects', x: 0, y: 13, w: 8, h: 6 },
    { id: 'habits', x: 0, y: 19, w: 4, h: 8 },
    { id: 'focus', x: 4, y: 19, w: 3, h: 8 },
    { id: 'notes', x: 7, y: 19, w: 5, h: 8 },
  ],
  medium: [
    { id: 'today', x: 0, y: 0, w: 6, h: 5 },
    { id: 'day', x: 0, y: 5, w: 6, h: 8 },
    { id: 'tasks', x: 0, y: 13, w: 3, h: 9 },
    { id: 'reminders', x: 3, y: 13, w: 3, h: 9 },
    { id: 'projects', x: 0, y: 22, w: 6, h: 8 },
    { id: 'notes', x: 0, y: 30, w: 3, h: 8 },
    { id: 'habits', x: 3, y: 30, w: 3, h: 8 },
    { id: 'focus', x: 0, y: 38, w: 3, h: 7 },
  ],
  narrow: [
    { id: 'today', x: 0, y: 0, w: 1, h: 7 },
    { id: 'day', x: 0, y: 7, w: 1, h: 9 },
    { id: 'tasks', x: 0, y: 16, w: 1, h: 9 },
    { id: 'reminders', x: 0, y: 25, w: 1, h: 8 },
    { id: 'projects', x: 0, y: 33, w: 1, h: 9 },
    { id: 'notes', x: 0, y: 42, w: 1, h: 9 },
    { id: 'habits', x: 0, y: 51, w: 1, h: 8 },
    { id: 'focus', x: 0, y: 59, w: 1, h: 6 },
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

/** What every version holds, for the widgets each knows. */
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

const only = (known: readonly SpaceWidgetId[]) => (id: SpaceWidgetId) => known.includes(id);

/**
 * AN EARLIER VERSION BECOMES THIS ONE (D-629, D-631): its places, sizes and
 * hidden widgets stay exactly as they are, and the widgets it did not know go
 * below them all, as they were in `last` or as the default draws them.
 */
function upgrade(
  older: Arrangement,
  known: readonly SpaceWidgetId[],
  last: SpaceLayout | null,
): SpaceLayout {
  const newer = last ?? DEFAULT_SPACE_LAYOUT;
  const isKnown = only(known);
  const under = (width: SpaceWidth): SpaceBox[] => {
    const added = newer[width].filter((box) => !isKnown(box.id));
    const bottom = Math.max(...older[width].map((box) => box.y + box.h));
    // Closed up first, so that hidden or far-off ones cannot run past the limit.
    const closed = pack(added, [], width);
    return [...older[width], ...closed.map((box) => ({ ...box, y: bottom + box.y }))];
  };
  return {
    version: 3,
    hidden: [...older.hidden, ...newer.hidden.filter((id) => !isKnown(id))],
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
  if (value['version'] === 3) {
    const all = parseArrangement(value, SPACE_WIDGETS);
    return all && { version: 3, ...all };
  }
  if (value['version'] === 2) {
    const six = parseArrangement(value, SECOND_WIDGETS);
    return six && upgrade(six, SECOND_WIDGETS, last);
  }
  if (value['version'] !== 1) return null;
  // A stored row holds the later forms beside the first; the latest that reads wins.
  for (const form of ['v3', 'v2']) {
    const later = isRecord(value[form]) ? parseSpaceLayout(value[form], last) : null;
    if (later) return later;
  }
  const first = parseArrangement(value, FIRST_WIDGETS);
  return first && upgrade(first, FIRST_WIDGETS, last);
}

/**
 * WHAT IS STORED (D-629, D-631): the forms the earlier releases read, during a
 * deploy or after a rollback, and the whole layout in `v3`, which they do not
 * look at. Stage 2 reads `v2`, stage 1 the first form. If either saves over
 * them, `v3` goes and the layout is upgraded again: the widgets that release
 * knows as it left them, the others below.
 */
export function storedSpaceLayout(layout: SpaceLayout): Record<string, unknown> {
  const part = (known: readonly SpaceWidgetId[]): Arrangement => {
    // Closed up, hidden ones too: a version refuses a place lower than its own widgets reach.
    const boxes = (width: SpaceWidth) =>
      pack(
        layout[width].filter((box) => only(known)(box.id)),
        [],
        width,
      );
    return {
      hidden: layout.hidden.filter(only(known)),
      wide: boxes('wide'),
      medium: boxes('medium'),
      narrow: boxes('narrow'),
    };
  };
  return {
    version: 1,
    ...part(FIRST_WIDGETS),
    v2: { version: 2, ...part(SECOND_WIDGETS) },
    v3: layout,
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
