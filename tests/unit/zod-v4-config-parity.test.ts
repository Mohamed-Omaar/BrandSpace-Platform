import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parityCases, runCase, type ParityCase, type ParityResult } from './zod-v4-parity-inputs';

/**
 * ZOD v4, PR 1 (owner, 2026-12-03, D-623) — EVERY SETTINGS DOCUMENT PARSES
 * EXACTLY AS IT DID UNDER v3.
 *
 * `fixtures/zod-v4-config-parity.json` was recorded once, on the v3 schemas
 * (`zod-v4-parity.capture.ts`), before `packages/config` moved to `zod/v4`.
 * Every case — an empty document, each section and each object inside it
 * given empty, each section given the wrong type, every production settings
 * file — must give the same parsed document, or the same failure at the same
 * paths. v4's `.default({})` returns the `{}` as given, where v3 filled in the
 * section's own defaults: that is the difference this holds shut.
 */

const recorded = JSON.parse(
  readFileSync(path.join(__dirname, 'fixtures/zod-v4-config-parity.json'), 'utf8'),
) as (ParityCase & { result: ParityResult })[];

describe('D-623 · the settings documents parse as they did under zod v3', () => {
  it('the same cases are generated today as were recorded', () => {
    expect(parityCases().map((item) => `${item.domain} · ${item.label}`)).toEqual(
      recorded.map((item) => `${item.domain} · ${item.label}`),
    );
    expect(recorded.length).toBeGreaterThan(200);
  });

  for (const item of recorded) {
    it(`${item.domain} · ${item.label}`, () => {
      expect(runCase(item)).toEqual(item.result);
    });
  }
});
