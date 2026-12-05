import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateAudit,
  parseAllowlist,
  type AllowlistEntry,
  type AuditAdvisory,
  type Severity,
} from '../../scripts/deps/evaluate';

/**
 * THE DEPENDENCY AUDIT IN CI (owner, 2026-12-03, D-620): which advisories fail
 * the check, which are allowed until reviewed, and the allowlist's own rules.
 */

const ROOT = path.resolve(__dirname, '../..');

const advisory = (id: string, module: string, severity: Severity): AuditAdvisory => ({
  github_advisory_id: id,
  module_name: module,
  severity,
  title: `${module} advisory`,
  vulnerable_versions: '<2.0.0',
  patched_versions: '>=2.0.0',
  findings: [{ paths: [`apps__api>${module}`] }],
});
const report = (...items: AuditAdvisory[]) => ({
  advisories: Object.fromEntries(items.map((item, index) => [String(index), item])),
});
const entry = (id: string, pkg: string, reviewBy = '2027-03-01'): AllowlistEntry => ({
  id,
  package: pkg,
  reason: 'Reached only through a build-time tool, never at runtime.',
  reviewBy,
});

const CRIT = 'GHSA-aaaa-bbbb-cccc';
const HIGH = 'GHSA-dddd-eeee-ffff';
const MOD = 'GHSA-gggg-hhhh-iiii';

describe('D-620 · what fails the check', () => {
  it('a high or critical advisory not on the allowlist fails', () => {
    const verdict = evaluateAudit(
      report(advisory(CRIT, 'left-pad', 'critical'), advisory(HIGH, 'zod', 'high')),
      [],
      '2026-12-03',
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.blocking.map((item) => item.github_advisory_id)).toEqual([CRIT, HIGH]);
  });

  it('allowed until reviewed: the same advisories pass with an entry for each', () => {
    const verdict = evaluateAudit(
      report(advisory(CRIT, 'left-pad', 'critical'), advisory(HIGH, 'zod', 'high')),
      [entry(CRIT, 'left-pad'), entry(HIGH, 'zod')],
      '2026-12-03',
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.allowed).toHaveLength(2);
  });

  it('an entry for another package does not allow the advisory', () => {
    const verdict = evaluateAudit(
      report(advisory(HIGH, 'zod', 'high')),
      [entry(HIGH, 'yup')],
      '2026-12-03',
    );
    expect(verdict.ok).toBe(false);
  });

  it('an entry past its review date fails, even for an advisory still reported', () => {
    const verdict = evaluateAudit(
      report(advisory(HIGH, 'zod', 'high')),
      [entry(HIGH, 'zod', '2026-12-02')],
      '2026-12-03',
    );
    expect(verdict.ok).toBe(false);
    expect(verdict.expired.map((item) => item.id)).toEqual([HIGH]);
    // The review date itself is still within it.
    expect(
      evaluateAudit(
        report(advisory(HIGH, 'zod', 'high')),
        [entry(HIGH, 'zod', '2026-12-03')],
        '2026-12-03',
      ).ok,
    ).toBe(true);
  });

  it('moderate and low are listed, never failing; a fixed advisory leaves a stale entry to remove', () => {
    const verdict = evaluateAudit(
      report(advisory(MOD, 'hono', 'moderate'), advisory('GHSA-jjjj-kkkk-llll', 'hono', 'low')),
      [entry(HIGH, 'zod')],
      '2026-12-03',
    );
    expect(verdict.ok).toBe(true);
    expect(verdict.notes).toHaveLength(2);
    expect(verdict.stale.map((item) => item.id)).toEqual([HIGH]);
  });
});

describe('D-620 · the allowlist', () => {
  it('every entry needs a GHSA id, a package, a reason and a review date; no id twice', () => {
    const good = {
      id: HIGH,
      package: 'zod',
      reason: 'A reason of at least twenty letters.',
      reviewBy: '2027-03-01',
    };
    expect(parseAllowlist([good])).toHaveLength(1);
    expect(() => parseAllowlist({})).toThrow(/array/);
    expect(() => parseAllowlist([{ ...good, id: 'CVE-2026-1' }])).toThrow(/GHSA/);
    expect(() => parseAllowlist([{ ...good, package: '' }])).toThrow(/package/);
    expect(() => parseAllowlist([{ ...good, reason: 'short' }])).toThrow(/reason/);
    expect(() => parseAllowlist([{ ...good, reviewBy: 'March' }])).toThrow(/reviewBy/);
    expect(() => parseAllowlist([good, good])).toThrow(/twice/);
  });

  it('the repository’s allowlist is valid, each entry reviewed within six months of being written', () => {
    const entries = parseAllowlist(
      JSON.parse(readFileSync(path.join(ROOT, 'scripts/deps/audit-allowlist.json'), 'utf8')),
    );
    expect(entries.length).toBeGreaterThan(0);
    for (const item of entries) expect(item.reviewBy <= '2027-06-03', item.id).toBe(true);
  });

  it('CI runs it, as its own check', () => {
    const ci = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    expect(ci).toMatch(/dependency-audit:\n\s+name: Dependency audit/);
    expect(ci).toContain('run: pnpm deps:audit');
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['deps:audit']).toBe('tsx scripts/deps/audit.ts');
  });
});
