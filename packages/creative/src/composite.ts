import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp, { type OverlayOptions } from 'sharp';
import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import {
  BUNDLED_FONTS,
  brandTypography,
  bundledFont,
  readStoredTypography,
  type BrandCheck,
  type BrandFontLanguage,
  type BundledFont,
  type ImageLayoutKind,
} from '@brandspace/shared';

/**
 * PR B (D-601, D-602; owner 2026-11-14) — THE REAL LOGO AND A HEADLINE, PUT
 * ON A MADE IMAGE ON THE SERVER.
 *
 * Runs only on an image a model just made for this brand, before it enters
 * the library through the person's own upload path (and is scanned there).
 * `sharp` and `@napi-rs/canvas` are the two libraries D-602 allows, for this
 * server-side work only.
 *
 *   - THE LOGO is the brand's own file, never redrawn. Of the brand's two
 *     logos (primary, secondary/light), the one that CONTRASTS MORE with the
 *     image under it is used; if neither reaches 3:1, it sits on a subtle
 *     backing plate. Bottom corner, inside a safe margin.
 *   - THE HEADLINE is drawn with a real font file, so Arabic letters join and
 *     read right to left (Skia shapes the text). The brand's heading font is
 *     used when it is one of the licensed fonts bundled with the product
 *     (`BUNDLED_FONTS`, each with its OFL licence in `packages/creative/fonts`);
 *     otherwise IBM Plex Sans Arabic, the owner's default.
 *   - THE FILE says what was done: the EXIF description names the logo used
 *     and the headline's font.
 *
 * PR 4 (D-635) — FOUR LAYOUTS AND A BADGE. A layout is where the headline and
 * the price or offer go; the logo is bottom right in all of them. Every text
 * is FITTED to its own area by getting smaller, never by losing words, and the
 * areas never touch the logo's. What was drawn where comes back as
 * `placement`, and what was measured as `check`.
 */

export const DEFAULT_HEADLINE_FONT_KEY = 'ibm-plex-sans-arabic';

const FONTS_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
/** WCAG's non-text contrast: below this, the logo gets a backing plate. */
export const LOGO_MIN_CONTRAST = 3;

export type ImageOutput = 'jpeg' | 'webp';

export interface ComposeInput {
  readonly image: Uint8Array;
  readonly logos: { readonly primary: Uint8Array | null; readonly secondary: Uint8Array | null };
  readonly addLogo: boolean;
  readonly headline: string | null;
  /** The brand's stored typography (`brand.typography`), as stored. */
  readonly typography: unknown;
  readonly output: ImageOutput;
  /** PR 4 — where the headline and the badge go. Absent: the headline on top. */
  readonly layout?: ImageLayoutKind | undefined;
  /** PR 4 — the price or offer, drawn in the brand's accent colour. */
  readonly badge?: string | null | undefined;
  /** PR 4 — the brand's colours, main / second / accent first. */
  readonly palette?: readonly string[] | undefined;
}

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** PR 4 — what was drawn where, in pixels of the image. Null: not drawn. */
export interface ComposePlacement {
  readonly headline: Rect | null;
  readonly badge: Rect | null;
  readonly strip: Rect | null;
  /** With its plate, when it has one. */
  readonly logo: Rect | null;
  /** The lines as drawn: together they are always the whole text. */
  readonly headlineLines: readonly string[];
  readonly badgeLines: readonly string[];
}

export interface ComposeResult {
  readonly bytes: Uint8Array;
  readonly mimeType: 'image/jpeg' | 'image/webp';
  readonly extension: 'jpg' | 'webp';
  readonly width: number;
  readonly height: number;
  /** Which logo was placed, or null when none was. */
  readonly logo: 'primary' | 'secondary' | null;
  readonly logoPlate: boolean;
  /** The headline's font family, or null when there is no headline. */
  readonly headlineFont: string | null;
  readonly placement: ComposePlacement;
  readonly check: BrandCheck;
}

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function headlineLanguage(text: string): BrandFontLanguage {
  return ARABIC.test(text) ? 'ar' : 'en';
}

/**
 * THE HEADLINE'S FONT: the brand's heading (else body) font for the
 * headline's language when it is a bundled, licensed font; a font named in an
 * older record, if one of the bundled families has that name and language;
 * otherwise the default. An uploaded font is never used: its licence for
 * this use is not known.
 */
export function headlineFontFor(typography: unknown, language: BrandFontLanguage): BundledFont {
  const stored = readStoredTypography(typography);
  if (stored.version === 2) {
    for (const ref of [stored.slots[language].heading, stored.slots[language].body]) {
      if (ref?.kind !== 'catalogue') continue;
      const font = bundledFont(ref.key);
      if (font && font.language === language) return font;
    }
  } else {
    for (const name of brandTypography(typography)) {
      const font = BUNDLED_FONTS.find(
        (candidate) =>
          candidate.language === language &&
          candidate.family.toLowerCase() === name.trim().toLowerCase(),
      );
      if (font) return font;
    }
  }
  return bundledFont(DEFAULT_HEADLINE_FONT_KEY)!;
}

const registered = new Map<string, string>();

/** The font's boldest face, registered once, under its own alias. */
function fontAlias(font: BundledFont): string {
  const known = registered.get(font.key);
  if (known) return known;
  const face =
    [...font.faces].reverse().find((candidate) => /700|900|1000/.test(candidate.weight)) ??
    font.faces[font.faces.length - 1]!;
  // A plain path, read at run time on the server: the fonts ship with this
  // package (each with its OFL licence) and are never bundled for a browser.
  const path = join(FONTS_DIRECTORY, font.directory, face.file);
  const alias = `bs-headline-${font.key}`;
  if (!GlobalFonts.registerFromPath(path, alias)) {
    throw new Error(`The font file for "${font.family}" could not be loaded.`);
  }
  registered.set(font.key, alias);
  return alias;
}

/** Relative luminance (WCAG) of an sRGB colour, 0..1. */
function luminance(r: number, g: number, b: number): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: number, b: number): number {
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The mean luminance of a region of the image. Read from the region's own
 * pixels: `sharp(...).extract(...).stats()` ignores the extract and answers for
 * the WHOLE image, which is how a logo used to be chosen for a photo's average
 * rather than for the corner it stands in (PR 4).
 */
async function regionLuminance(
  image: Buffer,
  region: { left: number; top: number; width: number; height: number },
): Promise<number> {
  const { data, info } = await sharp(image)
    .extract(region)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const sum = [0, 0, 0];
  for (let at = 0; at < data.length; at += info.channels) {
    for (let channel = 0; channel < 3; channel += 1) sum[channel]! += data[at + channel]!;
  }
  const count = Math.max(1, data.length / info.channels);
  return luminance(sum[0]! / count, sum[1]! / count, sum[2]! / count);
}

/** A logo fitted to a box, and the luminance of its visible (opaque) pixels. */
async function fittedLogo(
  bytes: Uint8Array,
  box: { width: number; height: number },
): Promise<{ png: Buffer; width: number; height: number; luminance: number }> {
  const { data, info } = await sharp(bytes)
    .resize({ width: box.width, height: box.height, fit: 'inside', withoutEnlargement: false })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let weight = 0;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]! / 255;
    if (alpha === 0) continue;
    weight += alpha;
    sum += alpha * luminance(data[i]!, data[i + 1]!, data[i + 2]!);
  }
  const png = await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toBuffer();
  return {
    png,
    width: info.width,
    height: info.height,
    luminance: weight === 0 ? 0 : sum / weight,
  };
}

function roundedRect(width: number, height: number, radius: number, fill: string): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}" ry="${radius}" fill="${fill}"/></svg>`,
  );
}

/** Lines of at most `maxWidth`, words kept whole. */
function wrap(ctx: SKRSContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter((word) => word !== '');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line === '' ? word : `${line} ${word}`;
    if (line !== '' && inkWidth(ctx, next) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line !== '') lines.push(line);
  return lines;
}

/** How wide a line really is: its advance, or its ink where a letter overhangs. */
function inkWidth(ctx: SKRSContext2D, line: string): number {
  const box = ctx.measureText(line);
  return Math.max(box.width, box.actualBoundingBoxLeft + box.actualBoundingBoxRight);
}

interface FittedText {
  readonly font: string;
  readonly size: number;
  readonly lines: readonly string[];
  readonly lineHeight: number;
  readonly width: number;
  readonly height: number;
}

/** Arabic needs the taller line: its marks sit above and below the letters. */
const LINE_HEIGHT: Record<BrandFontLanguage, number> = { ar: 1.45, en: 1.25 };

/**
 * THE LARGEST SIZE AT WHICH THE WHOLE TEXT FITS ITS AREA. It gets smaller until
 * it fits and has no smallest size, so a word is never dropped, cut or split.
 */
function fitText(
  ctx: SKRSContext2D,
  text: string,
  font: BundledFont,
  area: { readonly width: number; readonly height: number },
  limits: { readonly largest: number; readonly lines: number },
): FittedText {
  const alias = fontAlias(font);
  const ratio = LINE_HEIGHT[headlineLanguage(text)];
  let size = Math.max(1, Math.round(Math.min(limits.largest, area.height / ratio)));
  for (;;) {
    const face = `bold ${size}px "${alias}"`;
    ctx.font = face;
    const lines = wrap(ctx, text, area.width);
    const width = Math.max(...lines.map((line) => inkWidth(ctx, line)));
    const lineHeight = size * ratio;
    const height = lineHeight * lines.length;
    if (
      (lines.length <= limits.lines && width <= area.width && height <= area.height) ||
      size <= 1
    ) {
      return { font: face, size, lines, lineHeight, width, height };
    }
    size = Math.max(1, Math.min(size - 1, Math.floor(size * 0.96)));
  }
}

/** Draw a fitted text with its top-left corner at `at`; lines aligned inside it. */
function drawText(
  ctx: SKRSContext2D,
  fitted: FittedText,
  at: { readonly left: number; readonly top: number },
  paint: {
    readonly align: 'left' | 'center' | 'right';
    readonly colour: string;
    readonly shadow?: string | undefined;
    readonly rtl: boolean;
  },
): void {
  ctx.save();
  ctx.font = fitted.font;
  ctx.direction = paint.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = paint.align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = paint.colour;
  if (paint.shadow) {
    ctx.shadowColor = paint.shadow;
    ctx.shadowBlur = Math.round(fitted.size * 0.25);
  }
  const x =
    paint.align === 'center'
      ? at.left + fitted.width / 2
      : paint.align === 'left'
        ? at.left
        : at.left + fitted.width;
  // One baseline step for the whole text, from its tallest and deepest line, so
  // the lines are evenly spaced and every mark stays inside the measured box.
  const inks = fitted.lines.map((line) => ctx.measureText(line));
  const ascent = Math.max(...inks.map((ink) => ink.actualBoundingBoxAscent));
  const descent = Math.max(...inks.map((ink) => ink.actualBoundingBoxDescent));
  const first = at.top + (fitted.lineHeight - ascent - descent) / 2 + ascent;
  fitted.lines.forEach((line, index) => {
    ctx.fillText(line, x, first + index * fitted.lineHeight);
  });
  ctx.restore();
}

const INK = '#111114';
const WHITE = '#ffffff';

/** `#rgb` / `#rrggbb` as numbers, or null for anything else. */
function rgbOf(hex: string | undefined): readonly [number, number, number] | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex?.trim() ?? '');
  if (!match) return null;
  const full = match[1]!.length === 3 ? [...match[1]!].map((c) => c + c).join('') : match[1]!;
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as [number, number, number];
}

function luminanceOf(hex: string): number {
  const rgb = rgbOf(hex) ?? [0, 0, 0];
  return luminance(rgb[0], rgb[1], rgb[2]);
}

/** A filled colour of the brand's (ink when it has none), and the text that reads on it. */
function surface(hex: string | undefined): {
  readonly fill: string;
  readonly text: string;
  readonly contrast: number;
} {
  const fill = rgbOf(hex) ? hex!.trim() : INK;
  const under = luminanceOf(fill);
  const onInk = contrastRatio(luminanceOf(INK), under);
  const onWhite = contrastRatio(luminanceOf(WHITE), under);
  return onWhite >= onInk
    ? { fill, text: WHITE, contrast: onWhite }
    : { fill, text: INK, contrast: onInk };
}

/** The image under a rectangle as a small grid of average colours. */
async function cellsUnder(
  image: Buffer,
  rect: Rect,
): Promise<readonly (readonly [number, number, number])[]> {
  const { data, info } = await sharp(image)
    .extract(rect)
    .removeAlpha()
    .resize({ width: 24, height: 8, fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const cells: [number, number, number][] = [];
  for (let at = 0; at < data.length; at += info.channels) {
    cells.push([data[at]!, data[at + 1]!, data[at + 2]!]);
  }
  return cells;
}

/**
 * THE TEXT COLOUR THAT READS BEST, judged where it reads WORST: the lowest
 * contrast anywhere behind the text, not the average. Where even that is under
 * 3:1 a soft panel goes behind the text, and the contrast is measured again
 * with the panel in place.
 */
function readable(cells: readonly (readonly [number, number, number])[]): {
  readonly text: string;
  readonly contrast: number;
  readonly panel: string | null;
} {
  const lowest = (text: string, panel: readonly [number, number, number] | null, alpha: number) =>
    Math.min(
      ...cells.map(([r, g, b]) =>
        contrastRatio(
          luminanceOf(text),
          panel
            ? luminance(
                r + (panel[0] - r) * alpha,
                g + (panel[1] - g) * alpha,
                b + (panel[2] - b) * alpha,
              )
            : luminance(r, g, b),
        ),
      ),
    );
  const white = lowest(WHITE, null, 0);
  const ink = lowest(INK, null, 0);
  const text = white >= ink ? WHITE : INK;
  const contrast = Math.max(white, ink);
  if (contrast >= LOGO_MIN_CONTRAST) return { text, contrast, panel: null };
  const behind: readonly [number, number, number] = text === WHITE ? [17, 17, 20] : [255, 255, 255];
  return {
    text,
    contrast: lowest(text, behind, PANEL_ALPHA),
    panel: `rgba(${behind.join(',')},${PANEL_ALPHA})`,
  };
}

const PANEL_ALPHA = 0.66;

function roundRect(ctx: SKRSContext2D, rect: Rect, radius: number, fill: string): void {
  ctx.beginPath();
  ctx.roundRect(rect.left, rect.top, rect.width, rect.height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Whole pixels, inside the image. */
function pixels(rect: Rect, width: number, height: number): Rect {
  const left = Math.max(0, Math.floor(rect.left));
  const top = Math.max(0, Math.floor(rect.top));
  return {
    left,
    top,
    width: Math.max(1, Math.min(width, Math.ceil(rect.left + rect.width)) - left),
    height: Math.max(1, Math.min(height, Math.ceil(rect.top + rect.height)) - top),
  };
}

const shadowFor = (text: string) =>
  text === WHITE ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.45)';

/** The area a headline on top of the image has: under the top edge, across its middle. */
function topArea(width: number, height: number): Rect {
  return { left: width * 0.08, top: height * 0.07, width: width * 0.84, height: height * 0.23 };
}

/**
 * The headline as a transparent layer the size of the image: centred near
 * the top, whole, in the colour that contrasts with what is under it, with a
 * soft shadow.
 */
export function headlineLayer(input: {
  readonly width: number;
  readonly height: number;
  readonly text: string;
  readonly font: BundledFont;
  /** The luminance of the area the headline sits on. */
  readonly backdrop: number;
}): Buffer {
  const canvas = createCanvas(input.width, input.height);
  const ctx = canvas.getContext('2d');
  const area = topArea(input.width, input.height);
  const fitted = fitText(ctx, input.text, input.font, area, {
    largest: input.width * 0.068,
    lines: 3,
  });
  const light = contrastRatio(1, input.backdrop) >= contrastRatio(luminanceOf(INK), input.backdrop);
  const text = light ? WHITE : INK;
  drawText(
    ctx,
    fitted,
    { left: (input.width - fitted.width) / 2, top: area.top },
    {
      align: 'center',
      colour: text,
      shadow: shadowFor(text),
      rtl: headlineLanguage(input.text) === 'ar',
    },
  );
  return canvas.toBuffer('image/png');
}

interface PlacedLogo {
  readonly variant: 'primary' | 'secondary';
  readonly fitted: Awaited<ReturnType<typeof fittedLogo>>;
  readonly ratio: number;
  readonly left: number;
  readonly top: number;
}

/** The made image, with the logo, the headline and the badge the person asked for. */
export async function composeImage(input: ComposeInput): Promise<ComposeResult> {
  const original = await sharp(input.image).rotate().png().toBuffer();
  const meta = await sharp(original).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  const shortSide = Math.min(width, height);
  const margin = Math.round(shortSide * 0.05);
  const kind: ImageLayoutKind = input.layout ?? 'headline-top';
  const headline = input.headline?.trim() ?? '';
  const badge = input.badge?.trim() ?? '';
  const [main, , accent] = input.palette ?? [];

  const candidates = (
    [
      ['primary', input.logos.primary],
      ['secondary', input.logos.secondary],
    ] as const
  ).filter((entry): entry is readonly ['primary' | 'secondary', Uint8Array] => entry[1] !== null);
  const placesLogo = input.addLogo && candidates.length > 0;
  const logoBox = {
    width: Math.max(1, Math.round(width * 0.2)),
    height: Math.max(1, Math.round(height * 0.1)),
  };

  /*
   * THE STRIP IS PART OF THE PICTURE: it is put on first, so the logo, which
   * stands on it, is chosen for the strip's colour and not for the photo's.
   */
  const strip: Rect | null =
    kind === 'colour-strip' && (headline !== '' || badge !== '')
      ? (() => {
          const tall = Math.round(Math.max(height * 0.15, shortSide * 0.2));
          return { left: 0, top: height - tall, width, height: tall };
        })()
      : null;
  const stripSurface = surface(main);
  const base = strip
    ? await sharp(original)
        .composite([
          {
            input: roundedRect(strip.width, strip.height, 0, stripSurface.fill),
            left: strip.left,
            top: strip.top,
          },
        ])
        .png()
        .toBuffer()
    : original;

  // ---------------------------------------------------------------- the logo
  const layers: OverlayOptions[] = [];
  let best: PlacedLogo | null = null;
  if (placesLogo) {
    for (const [variant, bytes] of candidates) {
      const fitted = await fittedLogo(bytes, logoBox);
      const left = width - margin - fitted.width;
      const top = strip
        ? strip.top + Math.round((strip.height - fitted.height) / 2)
        : height - margin - fitted.height;
      const under = await regionLuminance(base, {
        left,
        top,
        width: fitted.width,
        height: fitted.height,
      });
      const ratio = contrastRatio(fitted.luminance, under);
      if (!best || ratio > best.ratio) best = { variant, fitted, ratio, left, top };
    }
  }
  let logoRect: Rect | null = null;
  let logoPlate = false;
  let logoContrast = best?.ratio ?? 1;
  if (best) {
    logoRect = {
      left: best.left,
      top: best.top,
      width: best.fitted.width,
      height: best.fitted.height,
    };
    if (best.ratio < LOGO_MIN_CONTRAST) {
      // A SUBTLE PLATE: light under a dark logo, ink under a light one.
      logoPlate = true;
      const pad = Math.round(margin * 0.4);
      const dark = best.fitted.luminance < 0.5;
      const fill = dark ? 'rgba(255,255,255,0.86)' : 'rgba(17,17,20,0.78)';
      logoRect = {
        left: best.left - pad,
        top: best.top - pad,
        width: best.fitted.width + pad * 2,
        height: best.fitted.height + pad * 2,
      };
      layers.push({
        input: roundedRect(logoRect.width, logoRect.height, Math.round(pad * 0.9), fill),
        left: logoRect.left,
        top: logoRect.top,
      });
    }
    layers.push({ input: best.fitted.png, left: best.left, top: best.top });
    if (logoPlate) {
      // What the logo stands out from now is the plate.
      const plated = await sharp(base).composite([layers[0]!]).png().toBuffer();
      logoContrast = contrastRatio(
        best.fitted.luminance,
        await regionLuminance(plated, {
          left: best.left,
          top: best.top,
          width: best.fitted.width,
          height: best.fitted.height,
        }),
      );
    }
  }

  // -------------------------------------------------- the headline and the badge
  let headlineRect: Rect | null = null;
  let headlineContrast: number | null = null;
  let headlineFont: string | null = null;
  let badgeRect: Rect | null = null;
  let badgeContrast: number | null = null;
  let headlineLines: readonly string[] = [];
  let badgeLines: readonly string[] = [];
  if (headline !== '' || badge !== '') {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const top = topArea(width, height);

    /* THE BADGE: a pill, or a circle in the corner. Its own surface, so its contrast is exact. */
    const badgeSurface = surface(accent);
    const edge = Math.max(1, Math.round(shortSide * 0.004));
    const drawBadge = (place: {
      readonly tall: number;
      readonly widest: number;
      readonly at: (size: { readonly width: number; readonly height: number }) => {
        readonly left: number;
        readonly top: number;
      };
      readonly round?: boolean;
    }): void => {
      const font = headlineFontFor(input.typography, headlineLanguage(badge));
      const inside = place.round
        ? // The square inside the circle, and a little of its curve.
          { width: place.tall * 0.72, height: place.tall * 0.6 }
        : { width: place.widest - place.tall * 0.9, height: place.tall * 0.86 };
      const fitted = fitText(ctx, badge, font, inside, {
        largest: place.tall * (place.round ? 0.3 : 0.5),
        lines: place.round ? 3 : 1,
      });
      const size = {
        width: place.round
          ? place.tall
          : Math.min(place.widest, Math.round(fitted.width + place.tall * 0.9)),
        height: place.tall,
      };
      badgeRect = { ...place.at(size), ...size };
      roundRect(ctx, badgeRect, place.tall / 2, badgeSurface.text);
      roundRect(
        ctx,
        {
          left: badgeRect.left + edge,
          top: badgeRect.top + edge,
          width: badgeRect.width - edge * 2,
          height: badgeRect.height - edge * 2,
        },
        place.tall / 2,
        badgeSurface.fill,
      );
      drawText(
        ctx,
        fitted,
        {
          left: badgeRect.left + (badgeRect.width - fitted.width) / 2,
          top: badgeRect.top + (badgeRect.height - fitted.height) / 2,
        },
        {
          align: 'center',
          colour: badgeSurface.text,
          rtl: headlineLanguage(badge) === 'ar',
        },
      );
      badgeContrast = badgeSurface.contrast;
      badgeLines = fitted.lines;
    };
    const centred =
      (at: number) => (size: { readonly width: number; readonly height: number }) => ({
        left: Math.round((width - size.width) / 2),
        top: Math.round(at),
      });

    /* THE HEADLINE ON THE PHOTO: its colour (and a panel, if needed) from what is under it. */
    const drawHeadline = async (area: Rect, largest: number): Promise<void> => {
      const font = headlineFontFor(input.typography, headlineLanguage(headline));
      const fitted = fitText(ctx, headline, font, area, { largest, lines: 3 });
      const at = { left: area.left + (area.width - fitted.width) / 2, top: area.top };
      const rect = { ...at, width: fitted.width, height: fitted.height };
      const look = readable(await cellsUnder(base, pixels(rect, width, height)));
      if (look.panel) {
        const pad = margin * 0.4;
        roundRect(
          ctx,
          {
            left: rect.left - pad,
            top: rect.top - pad * 0.5,
            width: rect.width + pad * 2,
            height: rect.height + pad,
          },
          pad,
          look.panel,
        );
      }
      drawText(ctx, fitted, at, {
        align: 'center',
        colour: look.text,
        shadow: look.panel ? undefined : shadowFor(look.text),
        rtl: headlineLanguage(headline) === 'ar',
      });
      headlineRect = pixels(rect, width, height);
      headlineContrast = look.contrast;
      headlineLines = fitted.lines;
      headlineFont = font.family;
    };

    if (strip) {
      /*
       * IN THE STRIP, beside the logo: the headline has what is left of the
       * strip once the logo's whole box is set aside, and the badge sits on the
       * strip's top edge above the headline's own start, so neither can reach
       * the logo whatever its shape.
       */
      const gap = margin * 0.6;
      const room = {
        left: margin,
        width: width - margin * 2 - (placesLogo ? logoBox.width + gap + margin * 0.4 : 0),
      };
      const rtl = headlineLanguage(headline === '' ? badge : headline) === 'ar';
      const pill = Math.round(shortSide * 0.085);
      if (badge !== '') {
        drawBadge({
          tall: pill,
          widest: room.width,
          at: (size) => ({
            left: Math.round(rtl ? room.left + room.width - size.width : room.left),
            top: Math.round(strip.top - pill / 2),
          }),
        });
      }
      if (headline !== '') {
        const font = headlineFontFor(input.typography, headlineLanguage(headline));
        const padTop = badge !== '' ? pill / 2 + strip.height * 0.05 : strip.height * 0.12;
        const area = {
          left: room.left,
          top: strip.top + padTop,
          width: room.width,
          height: strip.height - padTop - strip.height * 0.1,
        };
        const fitted = fitText(ctx, headline, font, area, { largest: width * 0.055, lines: 3 });
        const at = {
          left: rtl ? area.left + area.width - fitted.width : area.left,
          top: area.top + (area.height - fitted.height) / 2,
        };
        drawText(ctx, fitted, at, {
          align: rtl ? 'right' : 'left',
          colour: stripSurface.text,
          rtl,
        });
        headlineRect = pixels({ ...at, width: fitted.width, height: fitted.height }, width, height);
        headlineContrast = stripSurface.contrast;
        headlineLines = fitted.lines;
        headlineFont = font.family;
      }
    } else if (kind === 'price-first' && badge !== '') {
      const tall = Math.round(shortSide * 0.16);
      drawBadge({ tall, widest: top.width, at: centred(top.top) });
      if (headline !== '') {
        await drawHeadline(
          { ...top, top: top.top + tall + height * 0.02, height: height * 0.16 },
          width * 0.05,
        );
      }
    } else {
      if (headline !== '') await drawHeadline(top, width * 0.068);
      if (badge !== '' && kind === 'corner-badge') {
        const tall = Math.round(shortSide * 0.3);
        drawBadge({
          tall,
          widest: tall,
          round: true,
          at: () => ({ left: margin, top: height - margin - tall }),
        });
      } else if (badge !== '') {
        const under = headlineRect as Rect | null;
        drawBadge({
          tall: Math.round(shortSide * 0.085),
          widest: top.width,
          at: centred(under ? under.top + under.height + height * 0.02 : top.top),
        });
      }
    }
    layers.push({ input: canvas.toBuffer('image/png'), left: 0, top: 0 });
  }

  const logo = best?.variant ?? null;
  const note = [
    'BrandSpace composition',
    `logo: ${logo ? `${logo}${logoPlate ? ' on a plate' : ''}` : 'none'}`,
    `headline font: ${headlineFont ?? 'none'}`,
  ].join('; ');
  const composed = sharp(base)
    .composite(layers)
    .withExif({ IFD0: { ImageDescription: note } });
  const bytes =
    input.output === 'webp'
      ? await composed.webp({ quality: 86 }).toBuffer()
      : await composed.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  return {
    bytes: new Uint8Array(bytes),
    mimeType: input.output === 'webp' ? 'image/webp' : 'image/jpeg',
    extension: input.output === 'webp' ? 'webp' : 'jpg',
    width,
    height,
    logo,
    logoPlate,
    headlineFont,
    placement: {
      headline: headlineRect,
      badge: badgeRect,
      strip,
      logo: logoRect,
      headlineLines,
      badgeLines,
    },
    check: {
      width,
      height,
      logo: logo ? { which: logo, contrast: twoPlaces(logoContrast), plate: logoPlate } : null,
      headlineContrast: headlineContrast === null ? null : twoPlaces(headlineContrast),
      badgeContrast: badgeContrast === null ? null : twoPlaces(badgeContrast),
    },
  };
}

/** Two decimal places, rounded DOWN: a contrast is never shown better than it is. */
function twoPlaces(value: number): number {
  return Math.max(1, Math.floor(value * 100) / 100);
}
