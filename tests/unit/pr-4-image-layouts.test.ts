import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { composeImage } from '../../packages/creative/src/composite';
import { PALETTE, logo, solid } from './image-layout-checks';

/** PR 4 (D-635) — what is put on a made image, and what is measured about it. */

describe('PR 4 · the logo is chosen for the corner it stands in', () => {
  it('a dark photo with a light corner takes the dark logo', async () => {
    const image = await sharp(await solid(1080, 1080, '#101014'))
      .composite([{ input: await solid(400, 300, '#f6f6f4'), left: 680, top: 780 }])
      .png()
      .toBuffer();
    const result = await composeImage({
      image,
      logos: {
        primary: await logo(400, 200, '#111114'),
        secondary: await logo(400, 200, '#ffffff'),
      },
      addLogo: true,
      headline: null,
      typography: null,
      output: 'jpeg',
    });
    expect(result).toMatchObject({ logo: 'primary', logoPlate: false });
  });
});

describe('PR 4 · the brand check is measured', () => {
  const compose = async (hex: string, palette: readonly string[] = PALETTE) =>
    composeImage({
      image: await solid(1080, 1080, hex),
      logos: { primary: await logo(400, 200, '#ffffff'), secondary: null },
      addLogo: true,
      headline: 'عرض نهاية الأسبوع',
      badge: '15 ر.س',
      palette,
      typography: null,
      output: 'jpeg',
    });

  it('says the size, the logo and its contrast, and the headline’s contrast', async () => {
    const { check } = await compose('#111114');
    expect(check).toMatchObject({ width: 1080, height: 1080 });
    expect(check.logo).toMatchObject({ which: 'primary', plate: false });
    expect(check.logo!.contrast).toBeGreaterThan(15);
    expect(check.headlineContrast!).toBeGreaterThan(15);
  });

  it('a white logo on a white image: the plate is what it stands out from', async () => {
    const { check } = await compose('#fafafa');
    expect(check.logo!.plate).toBe(true);
    expect(check.logo!.contrast).toBeGreaterThan(3);
  });

  it('a busy image is judged at its worst place, and a panel makes the headline readable', async () => {
    const stripes = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="#fff"/>${Array.from({ length: 6 }, (_, i) => `<rect x="${i * 180}" width="90" height="1080" fill="#111"/>`).join('')}</svg>`,
      ),
    )
      .png()
      .toBuffer();
    const { check } = await composeImage({
      image: stripes,
      logos: { primary: null, secondary: null },
      addLogo: false,
      headline: 'عرض نهاية الأسبوع في جميع الفروع',
      typography: null,
      output: 'jpeg',
    });
    expect(check.headlineContrast!).toBeGreaterThan(3);
    expect(check.logo).toBeNull();
    expect(check.badgeContrast).toBeNull();
  });

  it('a short or broken palette falls back to ink, with text that reads on it', async () => {
    for (const palette of [[], ['#7935FE'], ['x', 'y', 'not a colour']]) {
      const { check } = await compose('#808080', palette);
      expect(check.badgeContrast!).toBeGreaterThan(15);
    }
  });
});
