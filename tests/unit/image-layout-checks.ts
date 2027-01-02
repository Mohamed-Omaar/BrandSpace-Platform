import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { IMAGE_LAYOUT_KINDS, type ImageLayoutKind } from '@brandspace/shared';
import { CREATIVE_FORMATS } from '../../packages/creative/src/formats';
import { composeImage, type Rect } from '../../packages/creative/src/composite';

/**
 * PR 4 (D-635) — THE FOUR LAYOUTS HOLD EVERYTHING. Owner, 2027-01-02: "Check
 * long Arabic headlines and badges on all four layouts and every size: nothing
 * cut off, nothing over the logo." Real fonts, real pixels, every size. One
 * file per pair of sizes, so they run side by side.
 */

const ARABIC_LONG =
  'قهوتنا السعودية المختصّة وصلت الآن إلى جميع فروعنا في الرياض وجدة والدمام معًا';
const ARABIC_ONE_WORD = 'فسيستخلفونكموهنّاالمستخلصاتالاستثنائية';
const ENGLISH_LONG =
  'Our speciality Saudi coffee is now here in every branch in Riyadh and in Jeddah';
const ARABIC_BADGE = 'خصم خمسين بالمئة اليوم فقط'.slice(0, 24);
const ONE_WORD_BADGE = 'WWWWWWWWWWWWWWWWWWWWWWWW';
export const PALETTE = ['#7935FE', '#FFDD15', '#FFD60A'];

export const solid = (width: number, height: number, hex: string) =>
  sharp({ create: { width, height, channels: 3, background: hex } })
    .png()
    .toBuffer();
export const logo = (width: number, height: number, hex: string) =>
  sharp({ create: { width, height, channels: 4, background: hex } })
    .png()
    .toBuffer();

const sizes = CREATIVE_FORMATS.map((format) => {
  const [width, height] = format.size.split('x').map(Number) as [number, number];
  return { key: format.key, width, height };
});

const overlaps = (a: Rect, b: Rect) =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

/** The box around every pixel that two images do not share. */
async function changed(a: Uint8Array, b: Uint8Array): Promise<Rect | null> {
  const [left, right] = await Promise.all(
    [a, b].map((bytes) => sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true })),
  );
  const { width, height } = left!.info;
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let at = 0; at < left!.data.length; at += 3) {
    // JPEG noise next to a hard edge stays well under this.
    if (Math.abs(left!.data[at + 1]! - right!.data[at + 1]!) < 90) continue;
    const pixel = at / 3;
    const [x, y] = [pixel % width, Math.floor(pixel / width)];
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

const words = (text: string) => text.split(/\s+/).filter((word) => word !== '');

export function checkLayoutsAt(format: 'square' | 'portrait' | 'story' | 'landscape'): void {
  const { width, height } = sizes.find((size) => size.key === format)!;
  describe(`PR 4 · every layout at ${format} (${width}×${height})`, () => {
    it.each(IMAGE_LAYOUT_KINDS)(
      '%s: whole text, inside the image, clear of the logo',
      async (kind) => {
        const image = await solid(width, height, '#2b2b30');
        const logos = [await logo(900, 90, '#ffffff'), await logo(90, 900, '#333338')];
        // Each headline with two of the badges and both logo shapes, in turn.
        const headlines = [ARABIC_LONG, ARABIC_ONE_WORD, ENGLISH_LONG, 'عرض'];
        const badges = [ARABIC_BADGE, ONE_WORD_BADGE, '15'];
        for (const [index, headline] of headlines.entries()) {
          for (const turn of [0, 1]) {
            const badge = badges[(index + turn) % badges.length]!;
            const { placement } = await composeImage({
              image,
              logos: { primary: logos[turn]!, secondary: null },
              addLogo: true,
              headline,
              badge,
              layout: kind,
              palette: PALETTE,
              typography: null,
              output: 'webp',
            });
            // Every word was drawn, in order.
            expect(placement.headlineLines.flatMap(words)).toEqual(words(headline));
            expect(placement.badgeLines.flatMap(words)).toEqual(words(badge));
            expect(placement.logo).not.toBeNull();
            for (const rect of [placement.headline!, placement.badge!]) {
              expect(rect.left).toBeGreaterThanOrEqual(width * 0.02);
              expect(rect.top).toBeGreaterThanOrEqual(height * 0.02);
              expect(rect.left + rect.width).toBeLessThanOrEqual(width * 0.98);
              expect(rect.top + rect.height).toBeLessThanOrEqual(height * 0.99);
              expect(overlaps(rect, placement.logo!)).toBe(false);
            }
            expect(overlaps(placement.headline!, placement.badge!)).toBe(false);
          }
        }
      },
      60_000,
    );

    it.each(IMAGE_LAYOUT_KINDS)(
      '%s: whole text, inside the image, clear of the logo',
      async (kind) => {
        const image = await solid(width, height, '#2b2b30');
        const logos = [await logo(900, 90, '#ffffff'), await logo(90, 900, '#333338')];
        for (const headline of [ARABIC_LONG, ARABIC_ONE_WORD, ENGLISH_LONG, 'عرض']) {
          for (const badge of [ARABIC_BADGE, ONE_WORD_BADGE, '15']) {
            for (const primary of logos) {
              const result = await composeImage({
                image,
                logos: { primary, secondary: null },
                addLogo: true,
                headline,
                badge,
                layout: kind,
                palette: PALETTE,
                typography: null,
                output: 'webp',
              });
              const { placement } = result;
              // Every word was drawn, in order.
              expect(placement.headlineLines.flatMap(words)).toEqual(words(headline));
              expect(placement.badgeLines.flatMap(words)).toEqual(words(badge));
              expect(placement.logo).not.toBeNull();
              for (const rect of [placement.headline!, placement.badge!]) {
                expect(rect.left).toBeGreaterThanOrEqual(width * 0.02);
                expect(rect.top).toBeGreaterThanOrEqual(height * 0.02);
                expect(rect.left + rect.width).toBeLessThanOrEqual(width * 0.98);
                expect(rect.top + rect.height).toBeLessThanOrEqual(height * 0.99);
                expect(overlaps(rect, placement.logo!)).toBe(false);
              }
              expect(overlaps(placement.headline!, placement.badge!)).toBe(false);
            }
          }
        }
      },
      60_000,
    );

    it.each(IMAGE_LAYOUT_KINDS)(
      '%s: the pixels drawn are where it says they are',
      async (kind) => {
        const image = await solid(width, height, '#2b2b30');
        const compose = (headline: string | null, badge: string | null, layout: ImageLayoutKind) =>
          composeImage({
            image,
            logos: { primary: null, secondary: null },
            addLogo: false,
            headline,
            badge,
            layout,
            palette: PALETTE,
            typography: null,
            output: 'webp',
          });
        const both = await compose(ARABIC_LONG, ARABIC_BADGE, kind);
        // The same picture without the headline: what differs is the headline's ink.
        const without = await compose(null, ARABIC_BADGE, kind);
        // Its badge may sit elsewhere, so only the layouts that hold it still are compared.
        if (kind === 'headline-top') return;
        const ink = await changed(both.bytes, without.bytes);
        const said = both.placement.headline!;
        expect(ink).not.toBeNull();
        // A shaped letter's mark may pass its line by a hair; never by more.
        const slack = Math.round(Math.min(width, height) * 0.012);
        expect(ink!.left).toBeGreaterThanOrEqual(said.left - slack);
        expect(ink!.top).toBeGreaterThanOrEqual(said.top - slack);
        expect(ink!.left + ink!.width).toBeLessThanOrEqual(said.left + said.width + slack);
        expect(ink!.top + ink!.height).toBeLessThanOrEqual(said.top + said.height + slack);
      },
      60_000,
    );
  });
}
