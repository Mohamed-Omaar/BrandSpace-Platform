import { describe, expect, it } from 'vitest';
import { creativeChoice } from '@brandspace/creative';
import { CONFIG_DOMAINS } from '@brandspace/config';
import {
  colourBalanceApplies,
  photoStyleChoice,
  textReadableOn,
  type ImageLayout,
  type PhotoStyle,
} from '@brandspace/shared';

/**
 * PR 4 (D-635) — WHAT MAY BE ASKED FOR. The server decides it again whatever a
 * screen sent: a choice that cannot be used is refused, never quietly dropped.
 */

const content = CONFIG_DOMAINS.content.schema.parse({}) as {
  photoStyles: PhotoStyle[];
  imageLayouts: ImageLayout[];
};
const offered = content;
const BALANCE = { main: 60, second: 30, accent: 10 };

type Ask = Partial<Parameters<typeof creativeChoice>[0]['choice']> & {
  headline?: string | null;
  colourBalance?: typeof BALANCE | null;
};
const ask = ({ headline = null, colourBalance = null, ...choice }: Ask, stylesOff: string[] = []) =>
  creativeChoice(
    { choice: { mode: 'product', offered, ...choice } as never, headline, colourBalance },
    stylesOff,
  );
const field = (run: () => unknown): unknown => {
  try {
    run();
    return 'accepted';
  } catch (error) {
    return (error as { publicDetails?: { field?: string } }).publicDetails?.field;
  }
};

describe('PR 4 · the styles and layouts are configuration', () => {
  it('starts with the five approved styles and the four layouts, named in both languages', () => {
    expect(content.photoStyles.map((style) => style.key)).toEqual([
      'morning-light',
      'brand-colour',
      'white-studio',
      'warm-evening',
      'saudi-heritage',
    ]);
    expect(new Set(content.imageLayouts.map((layout) => layout.kind)).size).toBe(4);
    for (const entry of [...content.photoStyles, ...content.imageLayouts]) {
      expect(entry.name.ar).toMatch(/[\u0600-\u06FF]/);
      expect(entry.name.en).not.toBe('');
    }
  });

  it('a style never carries its prompt to a screen', () => {
    for (const style of content.photoStyles) {
      expect(JSON.stringify(photoStyleChoice(style))).not.toContain(style.prompt.slice(0, 20));
    }
  });
});

describe('PR 4 · what each way needs', () => {
  it('a product photo needs a product and a style, and takes no words on it', () => {
    expect(field(() => ask({ styleKey: 'white-studio' }))).toBe('product');
    expect(field(() => ask({ product: 'Latte' }))).toBe('styleKey');
    expect(
      field(() => ask({ product: 'Latte', styleKey: 'white-studio', headline: 'Offer' })),
    ).toBe('mode');
    expect(ask({ product: ' Latte ', styleKey: 'white-studio' })).toMatchObject({
      product: 'Latte',
      styleKey: 'white-studio',
    });
  });

  it('an offer needs its headline and layout; "price first" needs the price too', () => {
    const offer = { mode: 'offer', product: 'Latte', styleKey: 'white-studio' } as const;
    expect(field(() => ask({ ...offer, layoutKey: 'headline-top' }))).toBe('headline');
    expect(field(() => ask({ ...offer, headline: 'عرض' }))).toBe('layoutKey');
    expect(field(() => ask({ ...offer, headline: 'عرض', layoutKey: 'price-first' }))).toBe('badge');
    expect(
      field(() => ask({ ...offer, headline: 'عرض', layoutKey: 'price-first', badge: '١٥ ريال' })),
    ).toBe('accepted');
  });

  it('a style the brand turned off, or one that is not offered, is refused', () => {
    const photo = { product: 'Latte', styleKey: 'warm-evening' };
    expect(field(() => ask(photo, ['warm-evening']))).toBe('styleKey');
    expect(field(() => ask({ ...photo, styleKey: 'made-up' }))).toBe('styleKey');
  });
});

describe('PR 4 · the colour balance, only where it works', () => {
  it('works with "Brand colour" and "Your words" alone', () => {
    const works = content.photoStyles.filter((style) =>
      colourBalanceApplies({ mode: 'product', style }),
    );
    expect(works.map((style) => style.key)).toEqual(['brand-colour']);
    expect(colourBalanceApplies({ mode: 'words', style: null })).toBe(true);
  });

  it('sent with any other style it is refused, never dropped', () => {
    for (const style of content.photoStyles) {
      expect(
        field(() => ask({ product: 'Latte', styleKey: style.key, colourBalance: BALANCE })),
      ).toBe(style.key === 'brand-colour' ? 'accepted' : 'colourBalance');
    }
    expect(field(() => ask({ mode: 'words', colourBalance: BALANCE }))).toBe('accepted');
  });
});

describe('PR 4 · text on a brand colour', () => {
  it('measures white and black on it, and says nothing about what is not a colour', () => {
    expect(textReadableOn('#FFDD15')).toEqual({ white: false, black: true });
    expect(textReadableOn('#7935FE')).toEqual({ white: true, black: false });
    expect(textReadableOn('#111114')).toEqual({ white: true, black: false });
    expect(textReadableOn('purple-ish')).toBeNull();
  });
});
