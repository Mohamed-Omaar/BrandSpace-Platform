/**
 * THE DEPENDENCY AUDIT'S RULE (owner, 2026-12-03, D-620) — a pure function, so
 * a test can hand it a report and an allowlist and read the verdict.
 *
 *   - A HIGH or CRITICAL advisory on a production dependency FAILS the check,
 *     unless the allowlist names it, with a reason and a review date that has
 *     not passed.
 *   - An allowlist entry past its review date FAILS the check: an exception is
 *     looked at again, never kept by default.
 *   - MODERATE and LOW advisories are listed and never fail; an allowlist entry
 *     the audit no longer reports is listed as one to remove.
 */

export type Severity = 'info' | 'low' | 'moderate' | 'high' | 'critical';

/** One advisory, as `pnpm audit --json` reports it (the fields read here). */
export interface AuditAdvisory {
  readonly github_advisory_id: string;
  readonly module_name: string;
  readonly severity: Severity;
  readonly title: string;
  readonly vulnerable_versions: string;
  readonly patched_versions: string;
  readonly findings: readonly { readonly paths: readonly string[] }[];
}

export interface AuditReport {
  readonly advisories: Readonly<Record<string, AuditAdvisory>>;
}

/** One reviewed exception. */
export interface AllowlistEntry {
  /** The GitHub advisory id, e.g. GHSA-ghv9-86vm-4v8m. */
  readonly id: string;
  readonly package: string;
  /** Why it does not reach the product, or why the fix must wait. */
  readonly reason: string;
  /** YYYY-MM-DD: after this day the entry fails the check until reviewed again. */
  readonly reviewBy: string;
}

export interface AuditVerdict {
  readonly ok: boolean;
  /** High or critical, not allowed: each fails the check. */
  readonly blocking: readonly AuditAdvisory[];
  /** Allowlist entries past their review date: each fails the check. */
  readonly expired: readonly AllowlistEntry[];
  /** High or critical, allowed for now, with the entry that allows it. */
  readonly allowed: readonly { readonly advisory: AuditAdvisory; readonly entry: AllowlistEntry }[];
  /** Moderate and low: listed, never failing. */
  readonly notes: readonly AuditAdvisory[];
  /** Allowlist entries the audit no longer reports: to remove. */
  readonly stale: readonly AllowlistEntry[];
}

const BLOCKING: ReadonlySet<Severity> = new Set(['high', 'critical']);

/** `today` as YYYY-MM-DD (UTC), so a review date is the whole of that day. */
export function evaluateAudit(
  report: AuditReport,
  allowlist: readonly AllowlistEntry[],
  today: string,
): AuditVerdict {
  const advisories = Object.values(report.advisories ?? {});
  const reported = new Set(advisories.map((advisory) => advisory.github_advisory_id));
  const entries = new Map(allowlist.map((entry) => [entry.id, entry]));

  const blocking: AuditAdvisory[] = [];
  const allowed: { advisory: AuditAdvisory; entry: AllowlistEntry }[] = [];
  const notes: AuditAdvisory[] = [];
  for (const advisory of advisories) {
    if (!BLOCKING.has(advisory.severity)) {
      notes.push(advisory);
      continue;
    }
    const entry = entries.get(advisory.github_advisory_id);
    if (entry && entry.package === advisory.module_name) allowed.push({ advisory, entry });
    else blocking.push(advisory);
  }
  const expired = allowlist.filter((entry) => entry.reviewBy < today);
  const stale = allowlist.filter((entry) => !reported.has(entry.id));
  return {
    ok: blocking.length === 0 && expired.length === 0,
    blocking,
    expired,
    allowed,
    notes,
    stale,
  };
}

/** The allowlist file, checked: every entry complete, no id twice, a real date. */
export function parseAllowlist(raw: unknown): readonly AllowlistEntry[] {
  if (!Array.isArray(raw)) throw new Error('The allowlist must be a JSON array.');
  const seen = new Set<string>();
  return raw.map((item, index) => {
    const entry = item as Partial<AllowlistEntry>;
    const where = `allowlist entry ${index + 1}`;
    if (typeof entry.id !== 'string' || !/^GHSA(-[0-9a-z]{4}){3}$/.test(entry.id)) {
      throw new Error(`${where}: "id" must be a GHSA id.`);
    }
    if (seen.has(entry.id)) throw new Error(`${where}: ${entry.id} is listed twice.`);
    seen.add(entry.id);
    if (typeof entry.package !== 'string' || entry.package === '') {
      throw new Error(`${where}: "package" is required.`);
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim().length < 20) {
      throw new Error(`${where}: "reason" must say why (20 characters or more).`);
    }
    if (
      typeof entry.reviewBy !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(entry.reviewBy) ||
      Number.isNaN(Date.parse(`${entry.reviewBy}T00:00:00Z`))
    ) {
      throw new Error(`${where}: "reviewBy" must be a YYYY-MM-DD date.`);
    }
    return {
      id: entry.id,
      package: entry.package,
      reason: entry.reason,
      reviewBy: entry.reviewBy,
    };
  });
}
