import { z } from 'zod';

/**
 * PR 4 (D-635) — WHAT GENERATE OFFERS: the photo styles and the image layouts.
 *
 * BOTH LISTS ARE CONFIGURATION (the `content` domain, CLAUDE.md §2.2): their
 * names, descriptions, prompts, order and which are offered. Code knows only
 * the four places a layout can put things (`IMAGE_LAYOUT_KINDS`), the drawn
 * samples a style can show (`PHOTO_STYLE_SAMPLES`) and the rules below, which
 * the screen and the API share so they cannot disagree.
 *
 * A style's `prompt` goes to the image model and nowhere else: a screen is
 * handed `photoStyleChoice`, which has no prompt in it.
 */

const key = z
  .string()
  .regex(/^[a-z0-9-]{1,40}$/, 'A key is 1–40 lowercase letters, digits and hyphens.');
const text = (max: number) =>
  z.object({ ar: z.string().trim().min(1).max(max), en: z.string().trim().min(1).max(max) });

/** The simple drawn samples a style card can show. Drawn, never an AI image. */
export const PHOTO_STYLE_SAMPLES = ['window', 'brand', 'studio', 'evening', 'arch'] as const;

/** Where a layout puts the headline and the badge. The logo is always bottom right. */
export const IMAGE_LAYOUT_KINDS = [
  'headline-top',
  'corner-badge',
  'colour-strip',
  'price-first',
] as const;
export type ImageLayoutKind = (typeof IMAGE_LAYOUT_KINDS)[number];

export const photoStyleSchema = z.object({
  key,
  name: text(40),
  description: text(80),
  /** English, sent to the image model. Never shown to a customer. */
  prompt: z.string().trim().min(1).max(600),
  /** The colour balance is offered with this style; without it, it is not. */
  colourBalance: z.boolean().default(false),
  sample: z.enum(PHOTO_STYLE_SAMPLES).default('studio'),
});
export type PhotoStyle = z.infer<typeof photoStyleSchema>;

export const imageLayoutSchema = z.object({
  key,
  name: text(40),
  description: text(80),
  kind: z.enum(IMAGE_LAYOUT_KINDS),
});
export type ImageLayout = z.infer<typeof imageLayoutSchema>;

const uniqueKeys = (entries: readonly { key: string }[]) =>
  new Set(entries.map((entry) => entry.key)).size === entries.length;

export const photoStylesSchema = z
  .array(photoStyleSchema)
  .min(1)
  .max(30)
  .refine(uniqueKeys, { message: 'Each photo style needs its own key.' });

export const imageLayoutsSchema = z
  .array(imageLayoutSchema)
  .min(1)
  .max(12)
  .refine(uniqueKeys, { message: 'Each layout needs its own key.' });

/** What a screen may know of a style: everything but its prompt. */
export type PhotoStyleChoice = Omit<PhotoStyle, 'prompt'>;

export function photoStyleChoice(style: PhotoStyle): PhotoStyleChoice {
  return {
    key: style.key,
    name: style.name,
    description: style.description,
    colourBalance: style.colourBalance,
    sample: style.sample,
  };
}

/** The styles a brand uses: the configured ones it has not turned off. */
export function photoStylesOn<T extends { readonly key: string }>(
  styles: readonly T[],
  off: readonly string[],
): readonly T[] {
  return styles.filter((style) => !off.includes(style.key));
}

// ---------------------------------------------------------------------------
// What is asked for
// ---------------------------------------------------------------------------

export const IMAGE_MODES = ['product', 'offer', 'words'] as const;
export type ImageMode = (typeof IMAGE_MODES)[number];

/** How many images one press makes. */
export const IMAGE_COUNTS = [1, 2, 4] as const;
export type ImageCount = (typeof IMAGE_COUNTS)[number];

export const IMAGE_PRODUCT_MAX = 120;
export const IMAGE_BADGE_MAX = 24;
export const IMAGE_RULES_MAX = 10;
export const IMAGE_RULE_MAX_LENGTH = 200;

/**
 * THE COLOUR BALANCE IS OFFERED only with "Your words" and with a style that
 * is built on the brand's colour (owner, 2027-01-02). An image asked for
 * outside Generate (no mode) keeps it, as before.
 */
export function colourBalanceApplies(input: {
  readonly mode: ImageMode | null;
  readonly style: { readonly colourBalance: boolean } | null;
}): boolean {
  if (input.mode === null || input.mode === 'words') return true;
  return input.style?.colourBalance === true;
}

/**
 * THE MOST IMAGES THE CREDITS PAY FOR, of the ones asked for. `offer` is the
 * largest choice on the screen (1, 2 or 4) that is fully covered, or null.
 */
export function imagesCovered(input: {
  readonly count: number;
  readonly eachMilli: bigint;
  readonly availableMilli: bigint;
}): { readonly covered: number; readonly offer: ImageCount | null } {
  const { count, eachMilli } = input;
  const available = input.availableMilli > 0n ? input.availableMilli : 0n;
  const covered =
    eachMilli <= 0n ? count : Number(min(available / eachMilli, BigInt(Math.max(0, count))));
  const offer = [...IMAGE_COUNTS].reverse().find((choice) => choice <= covered) ?? null;
  return { covered, offer };
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

/** A brand's image rules as stored: trimmed, no blanks, no repeats. Throws nothing. */
export function cleanImageRules(raw: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const rules: string[] = [];
  for (const entry of raw) {
    const rule = entry.replace(/\s+/g, ' ').trim();
    if (rule === '' || seen.has(rule)) continue;
    seen.add(rule);
    rules.push(rule);
  }
  return rules;
}

// ---------------------------------------------------------------------------
// What was measured
// ---------------------------------------------------------------------------

const ratio = z.number().min(1).max(21);

/**
 * THE BRAND CHECK: only what was measured while the image was put together.
 * Null means "not on this image", never "not known".
 */
export const brandCheckSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** Which logo was placed, and how well it stands out from what is behind it. */
  logo: z
    .object({ which: z.enum(['primary', 'secondary']), contrast: ratio, plate: z.boolean() })
    .nullable(),
  /** The lowest contrast found behind the headline, and the same for the badge. */
  headlineContrast: ratio.nullable(),
  badgeContrast: ratio.nullable(),
});
export type BrandCheck = z.infer<typeof brandCheckSchema>;

export function brandCheckOf(value: unknown): BrandCheck | null {
  const parsed = brandCheckSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
