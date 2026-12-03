/**
 * `pnpm deps:audit` — THE DEPENDENCY AUDIT (owner, 2026-12-03, D-620).
 *
 * Runs `pnpm audit --prod --json` (production dependencies, from the lockfile)
 * and applies `evaluateAudit` against `scripts/deps/audit-allowlist.json`.
 * Exit 1 when a high or critical advisory is not on the allowlist, or an
 * allowlist entry is past its review date; exit 2 when the audit itself could
 * not run (no answer is not a pass). Prints every advisory either way.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { evaluateAudit, parseAllowlist, type AuditAdvisory, type AuditReport } from './evaluate';

const ROOT = path.resolve(import.meta.dirname, '../..');
const ALLOWLIST = path.join(ROOT, 'scripts/deps/audit-allowlist.json');

function runAudit(): AuditReport {
  let output: string;
  try {
    output = execFileSync('pnpm', ['audit', '--prod', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error: unknown) {
    // `pnpm audit` exits non-zero WHEN IT FINDS SOMETHING; its report is still on stdout.
    const stdout = (error as { stdout?: unknown }).stdout;
    if (typeof stdout !== 'string' || stdout.trim() === '') {
      console.error('The dependency audit could not run:', (error as Error).message);
      process.exit(2);
    }
    output = stdout;
  }
  const parsed = JSON.parse(output) as Partial<AuditReport> & { error?: unknown };
  if (!parsed.advisories || typeof parsed.advisories !== 'object') {
    console.error('The dependency audit returned no report.', parsed.error ?? '');
    process.exit(2);
  }
  return { advisories: parsed.advisories };
}

const line = (advisory: AuditAdvisory) =>
  `  ${advisory.severity.padEnd(8)} ${advisory.module_name} ${advisory.github_advisory_id} ` +
  `(${advisory.vulnerable_versions} → ${advisory.patched_versions}) — ${advisory.title}\n` +
  `           via ${advisory.findings[0]?.paths[0] ?? '?'}`;

const allowlist = parseAllowlist(JSON.parse(readFileSync(ALLOWLIST, 'utf8')));
const today = new Date().toISOString().slice(0, 10);
const verdict = evaluateAudit(runAudit(), allowlist, today);

if (verdict.blocking.length > 0) {
  console.log('\nHIGH OR CRITICAL, NOT ON THE ALLOWLIST (fails):');
  verdict.blocking.forEach((advisory) => console.log(line(advisory)));
}
if (verdict.expired.length > 0) {
  console.log('\nALLOWLIST ENTRIES PAST THEIR REVIEW DATE (fails):');
  verdict.expired.forEach((entry) =>
    console.log(`  ${entry.id} ${entry.package} — review by ${entry.reviewBy}`),
  );
}
if (verdict.allowed.length > 0) {
  console.log('\nHigh or critical, allowed until reviewed:');
  verdict.allowed.forEach(({ advisory, entry }) =>
    console.log(`${line(advisory)}\n           allowed until ${entry.reviewBy}: ${entry.reason}`),
  );
}
if (verdict.notes.length > 0) {
  console.log('\nModerate and low (listed, not failing):');
  verdict.notes.forEach((advisory) => console.log(line(advisory)));
}
if (verdict.stale.length > 0) {
  console.log('\nAllowlist entries the audit no longer reports (remove them):');
  verdict.stale.forEach((entry) => console.log(`  ${entry.id} ${entry.package}`));
}
console.log(
  `\nDependency audit: ${verdict.ok ? 'passed' : 'FAILED'} — ` +
    `${verdict.blocking.length} blocking, ${verdict.expired.length} expired, ` +
    `${verdict.allowed.length} allowed, ${verdict.notes.length} moderate or low.`,
);
process.exit(verdict.ok ? 0 : 1);
