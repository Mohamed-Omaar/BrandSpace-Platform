import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CONFIG_DOMAINS } from '@brandspace/config';

/**
 * ZOD v4, PR 1 (owner, 2026-12-03, D-623) — THE INPUTS THAT PROVE EVERY
 * SETTINGS DOCUMENT PARSES THE SAME. Generated from the documents themselves,
 * never from the schema's internals, so the same list is built under v3 (when
 * the expected results were recorded) and under v4:
 *
 *   - an empty document;
 *   - every section that is an object or a list, given empty (`{}` / `[]`),
 *     and every object inside it given empty — where v4's `.default()` differs
 *     from v3's;
 *   - every section given a value of the wrong type (the error's path);
 *   - every production settings file in docs/production-config/.
 */

export interface ParityCase {
  readonly domain: string;
  readonly label: string;
  readonly input: unknown;
}

export interface ParityResult {
  readonly ok: boolean;
  /** The parsed document, through JSON (what is stored and read back). */
  readonly output?: unknown;
  /** The paths of the issues, in order. */
  readonly paths?: readonly string[];
}

const ROOT = path.resolve(import.meta.dirname, '../..');

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Production files are named after their domain, with `.` written as `-` where needed. */
function productionDocuments(): ParityCase[] {
  const dir = path.join(ROOT, 'docs/production-config');
  const domains = new Set(Object.keys(CONFIG_DOMAINS));
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .flatMap((file) => {
      const base = file.replace(/\.json$/, '');
      const domain = domains.has(base) ? base : base.replace('-', '.');
      if (!domains.has(domain)) return [];
      return [
        {
          domain,
          label: `docs/production-config/${file}`,
          input: JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as unknown,
        },
      ];
    });
}

export function parityCases(): ParityCase[] {
  const cases: ParityCase[] = [];
  for (const [domain, { schema }] of Object.entries(CONFIG_DOMAINS)) {
    cases.push({ domain, label: 'empty document', input: {} });
    const empty = schema.safeParse({});
    const defaults = empty.success ? (empty.data as unknown) : {};
    if (!plain(defaults)) continue;
    for (const [key, value] of Object.entries(defaults)) {
      if (plain(value)) {
        cases.push({ domain, label: `${key}: {}`, input: { [key]: {} } });
        for (const [inner, innerValue] of Object.entries(value)) {
          if (plain(innerValue)) {
            cases.push({ domain, label: `${key}.${inner}: {}`, input: { [key]: { [inner]: {} } } });
          }
        }
      } else if (Array.isArray(value)) {
        cases.push({ domain, label: `${key}: []`, input: { [key]: [] } });
      }
      cases.push({ domain, label: `${key}: wrong type`, input: { [key]: '\u0000not-this' } });
    }
  }
  return [...cases, ...productionDocuments()];
}

export function runCase(item: ParityCase): ParityResult {
  const schema = CONFIG_DOMAINS[item.domain as keyof typeof CONFIG_DOMAINS].schema;
  const result = schema.safeParse(item.input);
  if (result.success) {
    return { ok: true, output: JSON.parse(JSON.stringify(result.data)) as unknown };
  }
  return {
    ok: false,
    paths: result.error.issues.map((issue) => issue.path.join('.') || '(root)'),
  };
}
