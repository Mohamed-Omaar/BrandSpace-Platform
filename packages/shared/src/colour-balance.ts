import { z } from 'zod';

/**
 * 4b (D-627) — A BRAND'S COLOUR BALANCE: how much of an image each of its
 * first three palette colours should cover.
 *
 * The roles follow the palette's own order (the Brand Kit lists the main
 * colour first): `main` is palette[0], `second` palette[1], `accent`
 * palette[2]. The image prompt calls the same three primary / secondary /
 * accent (`PALETTE_ROLES` in `@brandspace/creative`).
 *
 * ONE RULE, HELD THREE TIMES: this schema (the API body, the brand default
 * and the `content` setting), and the CHECK `brand_colourBalance_valid` on
 * the brand row. Each share is a whole number of percent, a multiple of
 * `COLOUR_BALANCE_STEP`, between 0 and 100, and the three add up to 100.
 *
 * Pure and dependency-free beyond zod, so the Image Studio's sliders run the
 * same rebalancing in the browser that a unit test runs on known values.
 */

export const COLOUR_BALANCE_ROLES = ['main', 'second', 'accent'] as const;
export type ColourBalanceRole = (typeof COLOUR_BALANCE_ROLES)[number];

/** Every share moves in steps of this many percent. */
export const COLOUR_BALANCE_STEP = 5;

export interface ColourBalance {
  readonly main: number;
  readonly second: number;
  readonly accent: number;
}

const share = z.number().int().min(0).max(100);
const sumsTo100 = (value: ColourBalance) => value.main + value.second + value.accent === 100;

/** A chosen split: multiples of 5, adding up to 100. Unknown keys are refused. */
export const colourBalanceSchema = z
  .strictObject({
    main: share.multipleOf(COLOUR_BALANCE_STEP),
    second: share.multipleOf(COLOUR_BALANCE_STEP),
    accent: share.multipleOf(COLOUR_BALANCE_STEP),
  })
  .refine(sumsTo100, { message: 'The three shares must add up to 100.' });

/**
 * A MEASURED split (the made image, after generation): whole percent adding up
 * to 100, but not rounded to the step — it says what the picture holds.
 */
export const measuredColourBalanceSchema = z
  .strictObject({ main: share, second: share, accent: share })
  .refine(sumsTo100, { message: 'The three shares must add up to 100.' });

/** A stored value read defensively: a valid chosen split, or null. */
export function colourBalanceOf(value: unknown): ColourBalance | null {
  const parsed = colourBalanceSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** A stored measurement read defensively: a valid measured split, or null. */
export function measuredColourBalanceOf(value: unknown): ColourBalance | null {
  const parsed = measuredColourBalanceSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function sameColourBalance(a: ColourBalance, b: ColourBalance): boolean {
  return a.main === b.main && a.second === b.second && a.accent === b.accent;
}

/** "60 / 30 / 10" — Latin digits in both languages (D-474). */
export function formatColourBalance(value: ColourBalance): string {
  return `${value.main} / ${value.second} / ${value.accent}`;
}

const toStep = (value: number) => Math.round(value / COLOUR_BALANCE_STEP) * COLOUR_BALANCE_STEP;

/**
 * MOVE ONE SHARE; THE OTHER TWO MAKE ROOM, ALWAYS ADDING UP TO 100.
 *
 * Deterministic: the moved share is clamped to 0–100 and rounded to the step;
 * what is left is split between the other two in proportion to what they held
 * (evenly when both held nothing), the first of them in role order rounded to
 * the step and the second taking the exact remainder. So the result is always
 * valid, and the same move from the same split always gives the same answer.
 */
export function rebalanceColourBalance(
  current: ColourBalance,
  role: ColourBalanceRole,
  value: number,
): ColourBalance {
  const moved = Math.min(100, Math.max(0, toStep(Number.isFinite(value) ? value : 0)));
  const remaining = 100 - moved;
  const [first, second] = COLOUR_BALANCE_ROLES.filter((other) => other !== role) as [
    ColourBalanceRole,
    ColourBalanceRole,
  ];
  const held = current[first] + current[second];
  const firstShare = Math.min(
    remaining,
    Math.max(0, toStep(held === 0 ? remaining / 2 : (remaining * current[first]) / held)),
  );
  return {
    ...current,
    [role]: moved,
    [first]: firstShare,
    [second]: remaining - firstShare,
  } as ColourBalance;
}
