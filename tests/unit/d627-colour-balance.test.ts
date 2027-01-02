import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  COLOUR_BALANCE_ROLES,
  colourBalanceOf,
  colourBalanceSchema,
  formatColourBalance,
  measuredColourBalanceSchema,
  rebalanceColourBalance,
  type ColourBalance,
} from '@brandspace/shared';
import { CONFIG_DOMAINS, defaultPayload } from '@brandspace/config';
import { parseContentPolicy } from '@brandspace/content';
import {
  brandImagePrompt,
  colourBalancePromptLine,
  creativeColourBalance,
  findCreativeFormat,
  measureColourBalance,
  percentagesOf,
  viewOf,
  type BrandIdentityInput,
} from '@brandspace/creative';

/**
 * 4b (D-627) — THE BRAND'S COLOUR BALANCE.
 *
 *   - one rule for a split: whole multiples of 5, adding up to 100 — the API
 *     body, the brand default and the `content` setting all refuse anything else;
 *   - the setting's bootstrap is the owner's three presets and 60 / 30 / 10;
 *   - moving one Custom slider rebalances the other two deterministically and
 *     the split always adds up to 100;
 *   - the prompt gains exactly one line, and only when a balance is asked for;
 *   - the measurement on a made image gives exact shares on synthetic images
 *     and ignores neutrals.
 */

const split = (main: number, second: number, accent: number): ColourBalance => ({
  main,
  second,
  accent,
});

describe('D-627 · a split is whole multiples of 5 adding up to 100', () => {
  it('accepts the three presets and the edges', () => {
    for (const value of [
      split(60, 30, 10),
      split(70, 20, 10),
      split(50, 30, 20),
      split(100, 0, 0),
    ]) {
      expect(colourBalanceSchema.safeParse(value).success).toBe(true);
    }
  });

  it.each([
    ['not adding up to 100', { main: 60, second: 30, accent: 15 }],
    ['not a multiple of 5', { main: 62, second: 28, accent: 10 }],
    ['a fraction', { main: 60.5, second: 29.5, accent: 10 }],
    ['negative', { main: 110, second: -5, accent: -5 }],
    ['above 100', { main: 105, second: 0, accent: -5 }],
    ['a key missing', { main: 70, second: 30 }],
    ['an extra key', { main: 60, second: 30, accent: 10, extra: 0 }],
    ['a string', { main: '60', second: 30, accent: 10 }],
  ])('refuses one %s', (_label, value) => {
    expect(colourBalanceSchema.safeParse(value).success).toBe(false);
    expect(colourBalanceOf(value)).toBeNull();
    expect(() => creativeColourBalance(value)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_FAILED' }),
    );
  });

  it('a measurement is whole percent adding up to 100, not rounded to 5', () => {
    expect(measuredColourBalanceSchema.safeParse(split(55, 32, 13)).success).toBe(true);
    expect(measuredColourBalanceSchema.safeParse(split(55, 32, 14)).success).toBe(false);
  });

  it('absent is no balance; the job service keeps a valid one as given', () => {
    expect(creativeColourBalance(undefined)).toBeNull();
    expect(creativeColourBalance(null)).toBeNull();
    expect(creativeColourBalance(split(70, 20, 10))).toEqual(split(70, 20, 10));
  });

  it('formats with Latin digits in both languages', () => {
    expect(formatColourBalance(split(60, 30, 10))).toBe('60 / 30 / 10');
  });
});

describe('D-627 · the setting: content.colourBalance', () => {
  const schema = CONFIG_DOMAINS.content.schema;

  it('the bootstrap default parses: 60 / 30 / 10, and the three presets in order', () => {
    const { colourBalance } = defaultPayload('content');
    expect(colourBalance.default).toEqual(split(60, 30, 10));
    expect(colourBalance.presets).toEqual([
      { key: '60-30-10', split: split(60, 30, 10), recommended: true },
      { key: '70-20-10', split: split(70, 20, 10), recommended: false },
      { key: '50-30-20', split: split(50, 30, 20), recommended: false },
    ]);
    // The service-side policy carries the same values.
    expect(parseContentPolicy(defaultPayload('content')).colourBalance).toEqual(colourBalance);
  });

  const withBalance = (colourBalance: unknown) => schema.safeParse({ colourBalance });
  const preset = (key: string, value: unknown, recommended = false) => ({
    key,
    split: value,
    recommended,
  });

  it('refuses a default that does not add up to 100, or is not a multiple of 5', () => {
    expect(withBalance({ default: split(60, 30, 15) }).success).toBe(false);
    expect(withBalance({ default: split(61, 29, 10) }).success).toBe(false);
    expect(withBalance({ default: split(80, 15, 5) }).success).toBe(true);
  });

  it('refuses a preset with a bad split, a bad key, a repeated key or two recommended', () => {
    expect(withBalance({ presets: [preset('a', split(60, 30, 15))] }).success).toBe(false);
    expect(withBalance({ presets: [preset('Bad Key', split(60, 30, 10))] }).success).toBe(false);
    expect(
      withBalance({ presets: [preset('a', split(60, 30, 10)), preset('a', split(70, 20, 10))] })
        .success,
    ).toBe(false);
    expect(
      withBalance({
        presets: [preset('a', split(60, 30, 10), true), preset('b', split(70, 20, 10), true)],
      }).success,
    ).toBe(false);
  });

  it('holds one to six presets', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => preset(`p${index}`, split(60, 30, 10)));
    expect(withBalance({ presets: [] }).success).toBe(false);
    expect(withBalance({ presets: many(1) }).success).toBe(true);
    expect(withBalance({ presets: many(6) }).success).toBe(true);
    expect(withBalance({ presets: many(7) }).success).toBe(false);
  });
});

describe('D-627 · Custom: moving one slider rebalances the others', () => {
  it('in proportion to what they held, the first in role order rounded to 5', () => {
    expect(rebalanceColourBalance(split(60, 30, 10), 'main', 70)).toEqual(split(70, 25, 5));
    expect(rebalanceColourBalance(split(60, 30, 10), 'main', 40)).toEqual(split(40, 45, 15));
    expect(rebalanceColourBalance(split(60, 30, 10), 'second', 20)).toEqual(split(70, 20, 10));
    expect(rebalanceColourBalance(split(60, 30, 10), 'accent', 20)).toEqual(split(55, 25, 20));
    expect(rebalanceColourBalance(split(50, 30, 20), 'accent', 0)).toEqual(split(65, 35, 0));
  });

  it('evenly when the other two held nothing', () => {
    expect(rebalanceColourBalance(split(100, 0, 0), 'main', 50)).toEqual(split(50, 25, 25));
    expect(rebalanceColourBalance(split(100, 0, 0), 'main', 75)).toEqual(split(75, 15, 10));
  });

  it('clamps to 0–100 and snaps to the step', () => {
    expect(rebalanceColourBalance(split(60, 30, 10), 'main', 140)).toEqual(split(100, 0, 0));
    expect(rebalanceColourBalance(split(60, 30, 10), 'main', -20)).toEqual(split(0, 75, 25));
    expect(rebalanceColourBalance(split(60, 30, 10), 'main', 63)).toEqual(split(65, 25, 10));
    expect(rebalanceColourBalance(split(60, 30, 10), 'main', Number.NaN)).toEqual(split(0, 75, 25));
  });

  it('every move from every valid split stays valid (multiples of 5, sum 100)', () => {
    const steps = Array.from({ length: 21 }, (_, index) => index * 5);
    for (const main of steps) {
      for (const second of steps.filter((value) => main + value <= 100)) {
        const from = split(main, second, 100 - main - second);
        for (const role of COLOUR_BALANCE_ROLES) {
          for (const value of steps) {
            const next = rebalanceColourBalance(from, role, value);
            expect(colourBalanceSchema.safeParse(next).success).toBe(true);
            expect(next[role]).toBe(value);
            // Deterministic: the same move gives the same answer.
            expect(rebalanceColourBalance(from, role, value)).toEqual(next);
          }
        }
      }
    }
  });
});

describe('D-627 · the prompt line', () => {
  const square = findCreativeFormat('square')!;
  const identity: BrandIdentityInput = {
    name: 'Bayt Coffee',
    industry: null,
    description: null,
    palette: ['#7935FE', '#FFDD15', '#111114', '#F4F4F2'],
    typography: [],
    knowledge: [],
  };
  const composition = { addLogo: true, headline: null };
  const LINE =
    "Colour balance: about 60% of the image area in #7935FE (backgrounds and large surfaces), 30% in #FFDD15, 10% in #111114 (small details); whites, greys and blacks used as neutrals don't count.";

  it('is exactly this text, right after the colours by role', () => {
    const prompt = brandImagePrompt('A cup', square, identity, composition, split(60, 30, 10));
    const lines = prompt.split('\n');
    const at = lines.indexOf(LINE);
    expect(at).toBeGreaterThan(0);
    expect(lines[at - 1]).toMatch(/^Brand colours, by role: /);
    expect(colourBalancePromptLine(identity.palette, split(60, 30, 10))).toBe(LINE);
  });

  it('every other line is unchanged; with no balance there is no line', () => {
    const without = brandImagePrompt('A cup', square, identity, composition);
    const withNull = brandImagePrompt('A cup', square, identity, composition, null);
    const withBalance = brandImagePrompt('A cup', square, identity, composition, split(70, 20, 10));
    expect(withNull).toBe(without);
    expect(without).not.toContain('Colour balance');
    expect(withBalance.split('\n').filter((line) => !line.startsWith('Colour balance:'))).toEqual(
      without.split('\n'),
    );
  });

  it('no line for a palette of fewer than three colours', () => {
    expect(colourBalancePromptLine(['#7935FE', '#FFDD15'], split(60, 30, 10))).toBeNull();
    const two = { ...identity, palette: ['#7935FE', '#FFDD15'] };
    expect(brandImagePrompt('A cup', square, two, composition, split(60, 30, 10))).not.toContain(
      'Colour balance',
    );
  });
});

/** A synthetic image of vertical stripes, made with sharp. */
async function stripes(
  size: number,
  parts: readonly (readonly [string, number])[],
): Promise<Uint8Array> {
  let left = 0;
  const layers = parts.map(([colour, width]) => {
    const layer = {
      input: { create: { width, height: size, channels: 3 as const, background: colour } },
      left,
      top: 0,
    };
    left += width;
    return layer;
  });
  return new Uint8Array(
    await sharp({
      create: { width: size, height: size, channels: 3, background: '#FFFFFF' },
    })
      .composite(layers)
      .png()
      .toBuffer(),
  );
}

describe('D-627 · the measurement on a made image', () => {
  const palette = ['#7935FE', '#FFDD15', '#111114'];

  it('a 60 / 30 / 10 striped image measures exactly 60 / 30 / 10', async () => {
    const image = await stripes(1000, [
      ['#7935FE', 600],
      ['#FFDD15', 300],
      ['#111114', 100],
    ]);
    expect(await measureColourBalance(image, palette)).toEqual(split(60, 30, 10));
  });

  it('a 1024-pixel image in the same proportions still measures 60 / 30 / 10', async () => {
    const image = await stripes(1024, [
      ['#7935FE', 614],
      ['#FFDD15', 307],
      ['#111114', 103],
    ]);
    expect(await measureColourBalance(image, palette)).toEqual(split(60, 30, 10));
  });

  it('whites and greys do not count; a near-brand shade counts for the nearest colour', async () => {
    const image = await stripes(1000, [
      ['#7935FE', 400],
      ['#FFFFFF', 200],
      ['#808080', 200],
      ['#F2D000', 200],
    ]);
    expect(await measureColourBalance(image, palette)).toEqual(split(67, 33, 0));
  });

  it('the shares add up to exactly 100 (largest remainder)', () => {
    expect(percentagesOf([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percentagesOf([2, 1, 0])).toEqual([67, 33, 0]);
    expect(percentagesOf([0, 0, 0])).toBeNull();
  });

  it('nothing to count, too few colours or bytes that are not an image: null', async () => {
    const white = await stripes(200, [['#FFFFFF', 200]]);
    expect(await measureColourBalance(white, palette)).toBeNull();
    expect(await measureColourBalance(white, ['#7935FE', '#FFDD15'])).toBeNull();
    expect(await measureColourBalance(new Uint8Array([1, 2, 3]), palette)).toBeNull();
  });
});

describe('D-627 · the job view exposes the target and, once succeeded, the measurement', () => {
  const row = {
    id: '00000000-0000-4000-8000-000000000001',
    workspaceId: '00000000-0000-4000-8000-000000000002',
    brandId: '00000000-0000-4000-8000-000000000003',
    requestedByUserId: null,
    idempotencyKey: 'k',
    brief: 'b',
    formatKey: 'square',
    quality: null,
    contentVariantId: null,
    addLogo: true,
    headline: null,
    colourBalance: { main: 60, second: 30, accent: 10 },
    colourBalanceMeasured: { main: 55, second: 32, accent: 13 },
    attempts: 1,
    assetId: null,
    creditsChargedMilli: null,
    attachedAt: null,
    failureReason: null,
    mode: null,
    product: null,
    styleKey: null,
    layoutKey: null,
    badge: null,
    batchId: null,
    refundState: null,
    creditsRefundedMilli: null,
    createdAt: new Date('2026-12-05T10:00:00Z'),
    completedAt: null,
  };

  it('SUCCEEDED: both', () => {
    const view = viewOf({ ...row, status: 'SUCCEEDED' });
    expect(view.colourBalance).toEqual(split(60, 30, 10));
    expect(view.colourBalanceMeasured).toEqual(split(55, 32, 13));
  });

  it('RUNNING: the target only; a stored value that is not a split reads as null', () => {
    expect(viewOf({ ...row, status: 'RUNNING' }).colourBalanceMeasured).toBeNull();
    expect(viewOf({ ...row, status: 'SUCCEEDED', colourBalance: { main: 1 } }).colourBalance).toBe(
      null,
    );
  });
});
