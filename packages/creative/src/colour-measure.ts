import sharp from 'sharp';
import { COLOUR_BALANCE_ROLES, type ColourBalance } from '@brandspace/shared';

/**
 * 4b (D-627) — HOW MUCH OF A MADE IMAGE EACH BRAND COLOUR ACTUALLY COVERS.
 *
 * Measured on the server, on the image the model returned, BEFORE the logo
 * and the headline are put on it (`composeImage`): the overlay is the
 * brand's own artwork, not the model's use of the palette.
 *
 *   1. The image is flattened onto white (a transparent pixel is background)
 *      and downsampled to `MEASURE_SIZE` × `MEASURE_SIZE` raw RGB.
 *   2. Each pixel is converted to OKLab, a perceptual space in which
 *      straight-line distance follows how different two colours look.
 *   3. NEUTRALS DO NOT COUNT, as the prompt tells the model: a pixel with
 *      almost no chroma, or almost white, or almost black, is a white, grey or
 *      black used as a neutral (thresholds below). The one exception: when a
 *      brand colour is itself neutral (an ink black, say), a neutral pixel
 *      close to it counts for it — otherwise that colour could never be
 *      measured at all.
 *   4. Every other pixel is assigned to the nearest of the three brand colours.
 *   5. The counts become whole percentages that add up to exactly 100
 *      (largest remainder, ties in role order), or null when no pixel counted.
 *
 * Pure apart from decoding: the same bytes and palette always give the same
 * answer. Nothing here is charged, stored or shown by itself.
 */

/** The side of the square the image is reduced to: 2,500 samples, 25 to a percent. */
export const MEASURE_SIZE = 50;

/**
 * OKLab chroma (√(a² + b²)) below which a pixel reads as a grey. Saturated
 * brand colours sit far above 0.1; a warm or cool grey stays under ~0.03.
 */
export const NEUTRAL_MAX_CHROMA = 0.04;
/** OKLab lightness above which a pixel reads as white, whatever its tint. */
export const NEUTRAL_MIN_WHITE_LIGHTNESS = 0.96;
/** OKLab lightness below which a pixel reads as black, whatever its tint. */
export const NEUTRAL_MAX_BLACK_LIGHTNESS = 0.2;
/**
 * How close (OKLab distance) a neutral pixel must be to a brand colour that is
 * itself neutral to count for it. About the difference between two nearby
 * greys; a white pixel is far from an ink black.
 */
export const NEUTRAL_MATCH_DISTANCE = 0.08;

export type Lab = readonly [number, number, number];

/** `#RGB` or `#RRGGBB` (any case) to 0–255 channels, or null. */
export function parseHexColour(value: string): readonly [number, number, number] | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match?.[1]) return null;
  const hex =
    match[1].length === 3 ? [...match[1]].map((digit) => `${digit}${digit}`).join('') : match[1];
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

const linear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** sRGB (0–255) to OKLab (Björn Ottosson's published matrices). */
export function oklab(r: number, g: number, b: number): Lab {
  const lr = linear(r);
  const lg = linear(g);
  const lb = linear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const distance = (x: Lab, y: Lab): number => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);

export function isNeutral(colour: Lab): boolean {
  return (
    Math.hypot(colour[1], colour[2]) < NEUTRAL_MAX_CHROMA ||
    colour[0] > NEUTRAL_MIN_WHITE_LIGHTNESS ||
    colour[0] < NEUTRAL_MAX_BLACK_LIGHTNESS
  );
}

/** Counts to whole percentages adding up to 100: largest remainder, ties in order. */
export function percentagesOf(counts: readonly number[]): number[] | null {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) return null;
  const exact = counts.map((count) => (count * 100) / total);
  const floors = exact.map(Math.floor);
  let left = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((x, y) => y.remainder - x.remainder || x.index - y.index);
  for (const { index } of order) {
    if (left === 0) break;
    floors[index] = (floors[index] ?? 0) + 1;
    left -= 1;
  }
  return floors;
}

/**
 * The share of the image each of the brand's first three colours covers, or
 * null: fewer than three readable colours, an image that cannot be decoded, or
 * no pixel that counts.
 */
export async function measureColourBalance(
  image: Uint8Array,
  palette: readonly string[],
): Promise<ColourBalance | null> {
  const brand = palette.slice(0, 3).map(parseHexColour);
  if (brand.length < 3 || brand.some((colour) => colour === null)) return null;
  const targets = (brand as (readonly [number, number, number])[]).map(([r, g, b]) =>
    oklab(r, g, b),
  );
  const neutralTargets = targets.map(isNeutral);

  let pixels: Buffer;
  try {
    pixels = await sharp(image)
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .resize(MEASURE_SIZE, MEASURE_SIZE, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer();
  } catch {
    return null;
  }

  const counts = [0, 0, 0];
  for (let offset = 0; offset + 2 < pixels.length; offset += 3) {
    const colour = oklab(pixels[offset] ?? 0, pixels[offset + 1] ?? 0, pixels[offset + 2] ?? 0);
    const neutral = isNeutral(colour);
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    targets.forEach((target, index) => {
      // A neutral pixel only ever counts for a neutral brand colour, and only nearby.
      if (neutral && !neutralTargets[index]) return;
      const d = distance(colour, target);
      if (neutral && d > NEUTRAL_MATCH_DISTANCE) return;
      if (d < bestDistance) {
        best = index;
        bestDistance = d;
      }
    });
    if (best >= 0) counts[best] = (counts[best] ?? 0) + 1;
  }

  const shares = percentagesOf(counts);
  if (!shares) return null;
  const [main, second, accent] = COLOUR_BALANCE_ROLES.map((_, index) => shares[index] ?? 0) as [
    number,
    number,
    number,
  ];
  return { main, second, accent };
}
