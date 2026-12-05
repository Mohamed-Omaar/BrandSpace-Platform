import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COPILOT_TOOLS, describeArguments, modelArguments } from '@brandspace/copilot';

/**
 * ZOD v4, PR 2 (owner, 2026-12-03, D-624) — THE COPILOT DESCRIBES EVERY TOOL'S
 * ARGUMENTS TO THE MODEL EXACTLY AS IT DID UNDER v3.
 *
 * `describeArguments` reads a schema's own structure, which zod v4 changed
 * completely (`_def.typeName` → `_zod.def.type`). The descriptions were
 * recorded under zod 3.25.76 (`fixtures/zod-v4-copilot-arguments.json`) before
 * the bump: the full shape, and the shape the model is asked for (no brandId).
 */

const recorded = JSON.parse(
  readFileSync(path.join(__dirname, 'fixtures/zod-v4-copilot-arguments.json'), 'utf8'),
) as { key: string; full: string; asked: string }[];

describe('D-624 · the Copilot tool argument descriptions', () => {
  it('every tool is covered, and only those', () => {
    expect((COPILOT_TOOLS as readonly { key: string }[]).map((tool) => tool.key)).toEqual(
      recorded.map((item) => item.key),
    );
  });

  for (const item of recorded) {
    it(item.key, () => {
      const tool = (COPILOT_TOOLS as unknown as readonly { key: string; input: never }[]).find(
        (entry) => entry.key === item.key,
      )!;
      expect(describeArguments(tool.input)).toBe(item.full);
      expect(describeArguments(modelArguments(tool as never))).toBe(item.asked);
    });
  }
});
