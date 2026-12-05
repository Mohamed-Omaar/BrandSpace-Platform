/**
 * Run ONCE, on the zod v3 schemas, to record what every settings document
 * parsed to (D-623): `pnpm exec tsx tests/unit/zod-v4-parity.capture.ts`.
 * The parity test then holds the v4 schemas to exactly this.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { parityCases, runCase } from './zod-v4-parity-inputs';

const results = parityCases().map((item) => ({ ...item, result: runCase(item) }));
writeFileSync(
  path.join(import.meta.dirname, 'fixtures/zod-v4-config-parity.json'),
  `${JSON.stringify(results, null, 2)}\n`,
);
console.log(`recorded ${results.length} cases`);
