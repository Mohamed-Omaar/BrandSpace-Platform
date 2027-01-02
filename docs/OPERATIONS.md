# Operations — backup, recovery, rotation and incident response

> **الملخص التنفيذي بالعربية**
>
> هذه الوثيقة تصف ما تحتاجه المنصة لتعمل في الإنتاج: النسخ الاحتياطي والتحقق منه، إجراء الاستعادة،
> استرداد الطوابير، سياسة التراجع عن الترحيلات، تدوير المفاتيح السرية، وأساسيات الاستجابة للحوادث.
>
> **القاعدة الأهم في هذه الوثيقة:** ما تملكه المنصة اليوم ≠ ما يجب أن يوفّره الاستضافة.
> كل قسم يفصل بوضوح بين **قدرة المنصة** (موجودة في الكود ومُختبرة) و**مسؤولية النشر** (قرار المالك ومزود الاستضافة).
> لا تدّعي هذه الوثيقة وجود نسخ احتياطية في بنية تحتية لم تُنشر بعد.

---

## 0. How to read this document

Every section below separates three things, and the separation is the point. A runbook that blurs
them is how a team discovers on the worst possible day that the backups everyone assumed existed
were a paragraph in a document.

| Marker                        | Means                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| **Platform capability**       | It is implemented in this repository and proven by a test. It exists now.            |
| **Deployment responsibility** | The platform depends on it and the hosting provider supplies it. Not code.           |
| **Owner decision**            | It needs a commercial or contractual choice nobody has made yet. Named, not guessed. |

**Nothing in this document claims a backup exists.** BrandSpace has not been deployed. What follows is
what the platform requires, what it already does for itself, and what has to be true of wherever it
eventually runs.

---

## 1. What has to survive

Four stores, and they fail differently.

| Store                       | Holds                                                                    | Loss means                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **PostgreSQL**              | Every tenant row, the configuration history, the credit ledger, invoices | The business is gone. This is the one that matters.                                                                             |
| **Object storage**          | Uploaded files, generated media, brand documents                         | Customers' own work is gone; the database still references it, so the product shows broken assets rather than an honest absence |
| **The secret vault's KEKs** | The key-encryption keys, held by the environment or a KMS                | Every stored secret is unreadable ciphertext. A database backup without its keys is not a backup                                |
| **Redis**                   | Queued jobs in flight                                                    | Recoverable. See §5 — the platform is designed so this is an inconvenience                                                      |

**The third row is the one teams get wrong.** Backing up the database and not the key material
produces a restore that comes up, authenticates nobody against a provider, and cannot decrypt a single
social token. The KEKs must be backed up **separately, by a different mechanism, with different
access** — that separation is the whole reason D-136 and D-206 gave three key domains three keys.

---

## 2. Database backup

**Deployment responsibility.** BrandSpace requires, and does not itself provide:

- **Point-in-time recovery** with a retention window of at least 30 days. `docs/DATABASE.md` §11 names
  30 days PITR plus 12 monthly snapshots as the target.
- **Backups stored in a different failure domain** from the primary — a different region or at minimum a
  different account. A backup on the same disk as the database is a copy, not a backup.
- **Encryption at rest** on the backup itself, with its own key.

**Platform capability.** Two properties of this schema make a restore materially safer than average,
and both are worth knowing before an incident:

- **Row-level security travels with the data.** Every policy is created by a migration, so a restored
  database has tenant isolation from the moment it comes up. There is no post-restore step that
  somebody can forget, and no window where the tenant role can read across workspaces.
- **The three database roles are created by `scripts/sql/setup-database-roles.sql`, not by a
  migration.** A restore into a fresh cluster therefore needs that script run FIRST, or the migration
  that grants to `brandspace_app` fails. This is the single most likely restore surprise; it is here
  rather than in a comment for that reason.

### 2.1 Verifying a backup

**Deployment responsibility, with a platform-supplied test.** An unverified backup is a belief.
Verification means restoring it somewhere and asking the database questions, not checking that a file
exists:

1. Restore into an isolated cluster.
2. Run `scripts/sql/setup-database-roles.sql` with fresh passwords.
3. Run `pnpm gate:isolation` — the D-29 gate reads the schema and fails if any tenant-owned table lost
   its RLS policy in transit.
4. Run the isolation suite (`pnpm test:isolation`) against the restored database. It is the same suite
   CI runs, and it proves tenant isolation against the actual restored rows rather than against a
   fixture.
5. Compare `SELECT count(*)` on `workspace`, `invoice`, `credit_transaction` and `ai_usage_ledger`
   against the source. Those four are the ones whose loss is not recoverable from anywhere else.

**Cadence: quarterly, and after any change to the backup configuration.** A restore drill that has
never been run is a runbook, not a capability.

---

## 3. Restore procedure

**Deployment responsibility.** The order matters, and two steps are easy to do in the wrong sequence.

1. **Stop the writers.** Scale the API and the workers to zero. A restore with writers running produces
   a database that disagrees with itself.
2. **Restore the database** to the chosen point in time.
3. **Restore, or confirm, the KEKs.** If the vault keys are not the same values, the restored data is
   ciphertext. Confirm BEFORE step 5, because discovering it after customers are back is worse.
4. **Run the role setup script** if the cluster is new.
5. **Run `pnpm db:migrate:deploy`.** A point-in-time restore may land before a migration that the code
   expects.
6. **Start the API, confirm `/health/ready` returns `ready`** — which now probes the database for real
   (Phase 10 §19) rather than answering `ok` unconditionally.
7. **Start the workers.** Queued jobs are re-dispatched by the reconciliation sweep (§5).
8. **Reconcile payments.** Any provider event delivered during the outage was either recorded before the
   restore point or will be redelivered by the provider. The webhook inbox is idempotent on the
   provider's own event id, so replaying is safe and doing nothing is not.

### 3.1 What a restore does NOT undo

- **External side effects already performed.** A social post published before the restore point stays
  published; a payment captured stays captured. The platform's record may move backwards, the world
  does not. Reconcile rather than assume.
- **Emails already sent.** The outbox row may vanish; the mail does not come back.

---

## 4. Object storage

**Deployment responsibility.** Versioning and cross-region replication on the bucket, plus a lifecycle
policy that matches the retention windows configured in `assets` and `brand-brain`.

**Platform capability.** Storage keys are `ws/<workspace>/brand/<brand>/<id>`, assigned by the caller
rather than by the driver, so a bucket's contents are attributable to a workspace without consulting
the database. That is what makes a partial restore — one customer's files — possible at all.

**The database and the bucket can be restored to different points**, and the product handles the two
directions differently, which is worth knowing:

- **Database newer than bucket**: rows reference objects that are not there. The Asset Library shows the
  asset in its stored state and the download fails. Honest, and recoverable when the bucket catches up.
- **Bucket newer than database**: orphaned objects nothing references. Harmless, and reclaimable.

---

## 5. Queue recovery

**Platform capability, and it is deliberately strong.** Redis is treated as a dispatch optimisation
rather than a system of record:

- **Every background job is idempotent and safe to retry** (CLAUDE.md §5).
- **Dispatch is not the correctness path.** `MaintenanceScheduler` in `apps/api` re-dispatches unclaimed
  ingestion work on a configured cadence (`operations.maintenance.ingestionReconcileSeconds`), so a lost
  queue message becomes a delay bounded by that interval rather than work that never happens.
- **Readiness does not depend on it** (Phase 10 §19). With Redis gone the platform serves every screen
  and every synchronous request; background work stops and says so on the health surface.

**Losing Redis entirely is therefore a degradation, not a data loss.** Flush it and let the sweep
re-enqueue.

### 5.1 Timed automations after an outage (Phase 2B-3 PR 3, D-427)

The timed G13 producers (REVIEW_WAITING_24H, CAMPAIGN_STARTED, CAMPAIGN_ENDED, SCHEDULE_GAP,
FACT_EXPIRING) run in the same maintenance sweep and keep their place in the database, not in memory.
When the API comes back after an outage, nothing needs to be run by hand:

- **Bounded catch-up.** Each rule produces at most **25** occurrences per visit
  (`TIMED_PRODUCER_LIMITS.maxOccurrencesPerVisit`); a rule with more is due again at once and continues
  from its cursor on the next sweep. Nothing is dropped, and the fair queue keeps one busy rule from
  starving the others.
- **Campaign starts and ends more than 24 hours old are not announced.** A boundary older than
  `campaignBoundaryMaxLatenessHours` when the sweep reaches it is skipped and the cursor moves past it.
  Each rule that skips some logs `timed automation occurrences skipped as late` with the count — the
  line to look for after a long outage.
- **Reviews still waiting and facts still expiring fire late**, because delivery re-checks that they are
  still true; one that stopped being true in between ends SKIPPED `occurrence_stale`.
- **A schedule gap is a state**: only whether the next three days are empty now matters, so an outage
  produces at most one gap event per rule.
- **Nothing before a rule's arming is produced**, however long the gap (D-417).

Two API replicas sweeping at once are safe: the dedupe key keeps one event per occurrence and the cursor
only moves forward. A sweep interrupted before its commit leaves neither events nor cursor behind.

---

## 6. Migrations — forward-fix, not rollback

**Platform capability and a standing policy.**

**There is no down migration in this repository, and that is deliberate.** A down migration that drops a
column is a data-loss primitive sitting in the repository waiting for somebody to run it against
production at 3am. The policy is:

- **Forward-fix.** A bad migration is corrected by a new migration.
- **Expand, migrate, contract** for anything destructive: add the new shape, backfill, switch the code,
  and remove the old shape in a LATER release — so at no point is a running version reading a shape that
  no longer exists.
- **A migration is reviewed for its lock profile.** An `ALTER TABLE` that rewrites a large table takes an
  ACCESS EXCLUSIVE lock and stops the product.
- **Migrations run from the migrator role**, which owns the schema and is never used to serve a request.
- **Every release waits for its migrations.** The api, worker, dashboard and admin report ready only
  once `_prisma_migrations` holds every migration their build was made with
  (`docs/RAILWAY-DEPLOYMENT.md` §4.4). A new migration folder therefore needs `pnpm db:manifest` in the
  same commit; the unit suite fails without it.

**If a migration must be undone**, the mechanism is a point-in-time restore (§3), not a down script.

### 6.1 Never re-run an applied migration by hand

`prisma migrate deploy` records every migration it applies and never applies one twice, so an ordinary
deploy is safe. Running a migration file again **by hand** is not: `psql -f …/migration.sql`, or
`prisma migrate resolve --rolled-back` followed by a deploy, replays SQL that was written for the
database as it stood on the day it shipped.

**`20260926090000_notes_manage_permission` is the standing example, and must never be re-run after
`20260927090000_q12_viewer_content_read`.** The notes migration grants `notes.manage` to every role
that holds `content.read`. When it first ran, the Viewer (`client_viewer`) held no `content.read`, so it
received nothing. The Q12 second release gives the Viewer `content.read`, so replaying the notes
migration afterwards would hand the Viewer `notes.manage` — the right to resolve, reopen, assign and
triage conversations, which Q12 withholds from it (D-323). Should a grant ever need repairing, write a
new, reviewed migration; do not replay an old one.

### 6.2 Rolling the application back after `SETUP` knowledge exists (D-335)

**Migration `20261003090000_setup_origin_and_goal_key` adds the value `SETUP` to the enum
`"BrandKnowledgeOrigin"`.** The migration itself is safe while the previous release is live, because that
release never writes `SETUP` and no row holds it until the new release writes one. It is **not** safe to
run the previous release against a database in which the new release has already written `SETUP` rows:

- the previous release's Prisma client does not know the value and **fails when it reads such a row**
  (`brand_knowledge_item.origin` or `brand_knowledge_version.origin`) — Brand Brain, retrieval for AI
  context, Strategy and Create all read those rows;
- its precedence table (`originRank`) does not know the value either;
- **PostgreSQL cannot remove an enum value in place**, so the migration cannot simply be reversed, and
  §6's policy forbids a down script anyway.

**The procedure, in this order:**

1. **Do not route traffic to the previous release yet.** Keep the current release serving, or put the
   product in maintenance, while steps 2–3 happen.
2. **Ship a forward corrective migration**, reviewed like any other and deployed through the normal
   `prisma migrate deploy` path (never by hand, §6.1). It rewrites every `SETUP` origin to `DOCUMENT`, the
   origin that shares its precedence rank (HUMAN, then SETUP = DOCUMENT, then AI_INFERRED), so no
   precedence decision changes. The enum value stays defined but unused.
3. **Verify** that `SELECT count(*) FROM "brand_knowledge_item" WHERE "origin" = 'SETUP'` and the same
   count on `"brand_knowledge_version"` are both `0`.
4. **Only then** may the previous application release serve traffic.

`brand.primaryGoalKey` needs nothing: the previous release neither reads nor writes it. The Setup label
is lost by the rewrite (those facts read "From a document"); the text, versions and precedence are
unchanged.

**The exact SQL of that future corrective migration.** It is documented here and deliberately **not**
added to the migration chain now; nothing in this repository runs it, and it must never be run by hand
against a real database. Two protections have to be lifted for the rewrite and are put back in the same
transaction, exactly as earlier data migrations do: both tables are under FORCE row-level security, which
binds even their owner (the migrator role), so without `NO FORCE` the UPDATEs would silently change
nothing; and `brand_knowledge_version` is append-only (its trigger refuses every UPDATE, D-65). FORCE is
then asserted rather than assumed.

```sql
-- Forward corrective migration: SETUP knowledge becomes DOCUMENT (same rank, D-335),
-- so a release that predates SETUP can read every row again. Run only as a reviewed
-- migration through `prisma migrate deploy`, never by hand.
BEGIN;

ALTER TABLE "brand_knowledge_item" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "brand_knowledge_version" NO FORCE ROW LEVEL SECURITY;

UPDATE "brand_knowledge_item"
   SET "origin" = 'DOCUMENT', "updatedAt" = now()
 WHERE "origin" = 'SETUP';

-- The history is append-only (D-65). This rewrite is the one sanctioned exception:
-- it changes the origin label only, never text, version numbers or authorship.
ALTER TABLE "brand_knowledge_version" DISABLE TRIGGER brand_knowledge_version_append_only;
UPDATE "brand_knowledge_version"
   SET "origin" = 'DOCUMENT'
 WHERE "origin" = 'SETUP';
ALTER TABLE "brand_knowledge_version" ENABLE TRIGGER brand_knowledge_version_append_only;

ALTER TABLE "brand_knowledge_item" FORCE ROW LEVEL SECURITY;
ALTER TABLE "brand_knowledge_version" FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class
     WHERE oid IN ('"brand_knowledge_item"'::regclass, '"brand_knowledge_version"'::regclass)
       AND (relrowsecurity IS NOT TRUE OR relforcerowsecurity IS NOT TRUE)
  ) THEN
    RAISE EXCEPTION 'brand knowledge tables must have RLS ENABLED and FORCED after this migration';
  END IF;
END $$;

COMMIT;
```

(Prisma runs a migration file inside its own transaction; in the actual migration file the explicit
`BEGIN`/`COMMIT` lines are therefore omitted, and the statements run as one unit.)

### 6.3 The live-slot index is forward-only (Phase 2B-2, item 9, D-332 amended)

`20261006130000_calendar_slot_live_excludes_failed` narrows the partial unique index
`calendar_slot_one_live_per_item` from `status <> 'CANCELLED'` to `status NOT IN ('CANCELLED',
'FAILED')`, so a post that failed with nothing published can be scheduled again as a NEW slot while the
old FAILED slot stays as history.

**It is forward-only.** As soon as any post has a FAILED slot and a newer slot, the previous, stricter
index cannot be recreated — the rows it would forbid now exist, and they are correct history. Never
replay an older index definition by hand.

- **Rolling the APPLICATION back is safe** without touching the index: the previous release counts a
  FAILED slot as live, so it simply refuses to schedule such a post again; every read still works, and
  the looser index never forbids anything it does.
- **If the stricter rule is ever wanted again**, it is a NEW migration that first decides what to do
  with the posts that hold two slots (for example, cancel the older FAILED slot, keeping its jobs), and
  only then recreates the index — reviewed like any destructive change (§6).

### 6.4 Phase 2C-1: "Use Brand Brain" and "valid until" on an application rollback (D-355, D-356)

Both migrations only ADD columns with safe defaults, so they are safe while the previous release is live,
and rolling the APPLICATION back needs no database change — but two customer promises lapse until the
new release is back:

- **`20261007090000_brand_use_brand_brain`** (`brand.useBrandBrain`, default `true`). The previous
  release does not read the column, so a brand that switched Brand Brain off is grounded on its approved
  facts again by captions, tools, Creative, Strategy and the Copilot.
- **`20261007100000_knowledge_valid_until`** (`validUntil` on `brand_knowledge_item` and
  `brand_knowledge_version`, `brand_knowledge_item.supersededByItemId`). The previous release does not
  read `validUntil`, so **an EXPIRED fact is usable again and grounds AI writing** until the new release
  returns, or until someone clears the date or archives the fact. A fact archived as superseded stays
  archived; the previous release simply ignores the link.

**Release note for the operator:** if the application must be rolled back past Phase 2C-1, tell the
affected customers (or archive the expired facts that matter) before routing traffic to it. Never drop
the columns to "undo" the migrations (§6); the next forward release reads them again unchanged.

### 6.5 Phase 2C-2: `brand_font` and typography v2 on an application rollback (D-363, D-364)

`20261007110000_brand_font` only ADDS a table, so it is safe while the previous release is live. If the
application is rolled back past Phase 2C-2:

- The previous release does not read `brand_font`, and reads a v2 `brand.typography` value
  (`{ en, ar }`) as no fonts, so the asset kit, Creative's identity card and generation show no brand
  fonts until the new release returns. Nothing is deleted.
- **The previous release's Settings → Brand save rewrites `brand.typography` as a v1
  `{ heading, body }`.** A brand saved there during the rollback loses its four slots and, once the new
  release is back, reads its v1 names as the English slots (the "legacy name" fallback). Uploaded
  fonts themselves are kept in `brand_font` and can be chosen again from Brand kit (Brand Brain).

**Release note for the operator:** if a rollback past Phase 2C-2 is needed, tell customers that font
choices made in Brand kit may need to be picked again. Never drop the table to "undo" the migration
(§6).

### 6.6 Phase 2C-3: MEMBER candidates, recorded usage, and an application rollback (D-369 – D-383)

Three migrations, with **different** rollback characteristics. Do not treat them alike.

- **`20261008100000_content_knowledge_usage` (M5)** only ADDS a table. The previous release neither reads
  nor writes it, so an application rollback needs no database change: the Studio shows no "Used N Brand
  Brain facts", Home shows no changed-fact item and "Used in N posts" disappears until the new release is
  back. The rows are kept and are read again, unchanged, by the next forward release. Never drop the
  table to "undo" the migration (§6).
- **`20261008090000_candidate_source_member` (M4a)** adds the value `MEMBER` to the enum
  `"BrandCandidateSource"`, and **`20261008091000_candidate_member_check` (M4b)** adds
  `brand_knowledge_candidate.proposedByUserId` and the MEMBER branch of the candidate CHECK. Both are
  safe while the previous release is live — it never writes `MEMBER` and never sets the column — **but
  they are NOT simply rollback-safe once the new release has written a MEMBER candidate** ("Send for
  review", D-377):
  - the previous release's Prisma client does not know the value `MEMBER` and **fails when it decodes
    such a row**: its review inbox (`status = 'PENDING'`) and its "accept the confident ones" preview
    both read pending candidates with their `sourceKind`, so ONE pending MEMBER candidate breaks the
    Brand Brain page for that brand;
  - **PostgreSQL cannot remove an enum value in place**, and §6's policy forbids a down script.

**The procedure, in this order** (the same shape as §6.2):

1. **Do not route traffic to the previous release yet.** Keep the current release serving, or put the
   product in maintenance, while steps 2–3 happen.
2. **Ship a forward corrective migration**, reviewed like any other and deployed through the normal
   `prisma migrate deploy` path (never by hand, §6.1). It **rejects every PENDING MEMBER candidate** —
   the reviewer is recorded as nobody (`reviewedByUserId` NULL), the reason as `release_rollback`, and
   one `brand_brain.candidate.rejected` audit event is written per candidate (actor `SYSTEM`) naming the
   candidate, its area and key, and why. **Nothing is deleted**: the candidate rows, their proposer
   (`proposedByUserId`), their proposed text and the original `brand_brain.fact.proposed` audit events all
   stay. The enum value stays defined.
3. **Verify** that `SELECT count(*) FROM "brand_knowledge_candidate" WHERE "sourceKind" = 'MEMBER' AND
"status" = 'PENDING'` is `0`.
4. **Only then** may the previous application release serve traffic.

**What the previous release can and cannot decode afterwards — verified against the previous release's
code (`staging` at the Phase 2C-2 merge).** Every list it reads is filtered to PENDING (the review inbox,
the confident-candidates preview, the setup wizard's review step — which also filters
`sourceKind = 'DOCUMENT'`), is a count or a group-by that decodes no `sourceKind`, or selects only
`brandId` (`setupReviewInProgress`), or is filtered by a document or an insight that a MEMBER row does
not have (ingestion, `proposeLearning`). So after step 2 no list, count or page of the previous release
decodes a MEMBER row. The ONE remaining read is a review submitted for a specific candidate id
(`reviewCandidate` loads the whole row): a stale review form for a MEMBER candidate that was open before
the rollback would fail with a server error instead of "already reviewed". Nothing is written by that
failure. The rejected MEMBER rows become readable again, unchanged, when the new release returns; the
members whose proposals were rejected by step 2 must send them again.

**The exact SQL of that future corrective migration.** It is documented here and deliberately **not**
added to the migration chain; nothing in this repository runs it, no application script, worker or job
implements it, and it must never be run by hand against a real database. `brand_knowledge_candidate` and
`audit_event` are under FORCE row-level security, which binds even their owner (the migrator role), so
FORCE is lifted for the statements and put back in the same transaction, then asserted rather than
assumed — exactly as §6.2's corrective migration does.

```sql
-- Forward corrective migration: before an application rollback past Phase 2C-3,
-- reject every PENDING MEMBER candidate so the previous release (which does not
-- know BrandCandidateSource.MEMBER) never decodes one. Nothing is deleted; each
-- rejection is audited. Run only as a reviewed migration through
-- `prisma migrate deploy`, never by hand.
BEGIN;

ALTER TABLE "brand_knowledge_candidate" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "audit_event" NO FORCE ROW LEVEL SECURITY;

-- The audit trail first: one event per candidate being rejected, written while
-- the candidates are still PENDING so the same predicate selects them.
INSERT INTO "audit_event"
  ("id", "workspaceId", "occurredAt", "actorType", "action", "resourceType",
   "resourceId", "brandId", "severity", "outcome", "reason", "after")
SELECT gen_random_uuid(), c."workspaceId", now(), 'SYSTEM',
       'brand_brain.candidate.rejected', 'BrandKnowledgeCandidate',
       c."id", c."brandId", 'NOTICE', 'SUCCESS', 'release_rollback',
       jsonb_build_object('area', c."area", 'itemKey', c."itemKey",
                          'sourceKind', 'MEMBER', 'reason', 'release_rollback')
  FROM "brand_knowledge_candidate" c
 WHERE c."sourceKind" = 'MEMBER' AND c."status" = 'PENDING';

UPDATE "brand_knowledge_candidate"
   SET "status" = 'REJECTED',
       "reviewedAt" = now(),
       "reviewReason" = 'release_rollback'
 WHERE "sourceKind" = 'MEMBER' AND "status" = 'PENDING';

ALTER TABLE "brand_knowledge_candidate" FORCE ROW LEVEL SECURITY;
ALTER TABLE "audit_event" FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "brand_knowledge_candidate"
     WHERE "sourceKind" = 'MEMBER' AND "status" = 'PENDING'
  ) THEN
    RAISE EXCEPTION 'a PENDING MEMBER candidate remains';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_class
     WHERE oid IN ('"brand_knowledge_candidate"'::regclass, '"audit_event"'::regclass)
       AND (relrowsecurity IS NOT TRUE OR relforcerowsecurity IS NOT TRUE)
  ) THEN
    RAISE EXCEPTION 'RLS must be ENABLED and FORCED after this migration';
  END IF;
END $$;

COMMIT;
```

(As in §6.2, Prisma runs a migration file inside its own transaction; in the actual migration file the
explicit `BEGIN`/`COMMIT` lines are omitted. `gen_random_uuid()` is built into PostgreSQL 13+.)

**Release note for the operator:** tell the affected workspaces that facts sent for review in the new
release were declined by the rollback and need sending again once it is back; "Used N Brand Brain facts",
the changed-fact banner and Home's changed-fact item are absent while the previous release serves.

---

### 6.7 Phase 2C-4: the live-checksum index (M6) and the knowledge signature (M7) (D-395, D-400)

`20261009090000_brand_source_live_checksum` replaces the unique index on `brand_source_document
(workspaceId, brandId, checksum)` with a partial unique index on the same key `WHERE "deletedAt" IS
NULL`, so a removed source releases its checksum.

- **Rolling the APPLICATION back is safe** without touching the index. The previous release reads and
  writes live rows only, its duplicate check already filters `deletedAt IS NULL`, and it has no Remove.
  Removed sources stay removed; FAILED rows written by this release read as FAILED with a reason the
  previous release shows through its general message.
- **The index is forward-only once a file has come back.** As soon as a brand holds a removed document
  and a live one with the same checksum, the older, stricter index cannot be recreated — the rows it
  would forbid are correct history. Never replay the old definition by hand; if the stricter rule were
  ever wanted, it is a NEW, reviewed migration that first decides what happens to those rows (§6).

`20261009100000_insight_knowledge_signature` adds a nullable column. The previous release ignores it;
dropping it loses only the baselines, after which every strategy reads as "no baseline" and never
alerts.

### 6.8 Phase 2B-3: the G13 enum values and `PREFLIGHT_REFUSED` are forward-only (D-404, D-414)

M1a (`20261010090000_automation_g13_trigger_values`), M1b
(`20261010091000_automation_g13_action_values`) and M2
(`20261011090000_publish_attempt_preflight_refused`) only ADD enum values; M1c
(`20261010092000_automation_g13_checks_and_state`) widens CHECKs and adds two nullable columns. All four
are safe while the previous release is live. **PostgreSQL cannot remove an enum value in place**, and
§6's policy forbids a down script, so none of them is reversed — ever. (M1a's, M1b's and M1c's comments
point at §6.3 for this caveat; this section is where it is written down. Applied migrations are never edited,
§6.1.)

- **Rolling the APPLICATION back from Phase 2B-3 PR 2 needs no database change.** Nothing in the previous
  release decodes a `publish_attempt.outcome` (its only read of the table is the highest
  `attemptNumber`), so `PREFLIGHT_REFUSED` rows are inert to it. They stay, immutable (DATABASE.md
  §17.3), and the next forward release reads them again.
- **What lapses until the new release is back:** failures stop concluding with an attempt row and stop
  raising POST_FAILED; a stored rule on a G13 action (NOTIFY_PERSON, ADD_TO_CAMPAIGN,
  SCHEDULE_NEXT_FREE_SLOT, MAKE_DRAFT_COPY) is not executable in the previous release, so its runs act on
  nothing — one that reaches its action is recorded FAILED `unknown_action`; `armedAt` is ignored, so an
  enabled rule may react to an event from before it was armed; CONTENT_APPROVED is keyed by item again.
  No data is lost or rewritten by any of these.
- **Never "undo" M2 by rewriting rows.** `publish_attempt` is immutable by trigger for every role; the
  evidence is correct history.

### 6.9 Phase 2B-3 PR 3: no migration; rolling the application back (D-434)

PR 3 adds no migration (DATABASE.md §18.11), so **rolling the application back from PR 3 needs no
database change**. What differs until the new release is back:

- **No timed event is produced.** The previous release's sweep has no producer for the five timed
  triggers; `dueWatermark` and the SCHEDULE_GAP edge memory are left as they are and resume on the way
  forward (nothing before a rule's arming is produced, D-417).
- **An event produced before the rollback and not yet delivered is delivered by the previous worker,
  WITHOUT the occurrence re-check.** Its engine does not check the trigger: a NOTIFY_PERSON rule on a
  timed trigger sends its `automation.notice` (with PR 2's live recipient check) even if the review was
  decided in between; a REMIND_REVIEWER rule ends `FAILED unknown_action` and sends nothing, as every
  non-executable action does there. To avoid either, let the outbox drain (the dispatch sweep, §5)
  before rolling back.
- **`approval.reminder` rows already written stay**; the previous release has no words for the key, so
  the notification feed shows its generic headline and the notifications page shows the key.

No data is lost or rewritten.

### 6.10 Phase 2B-3 PR 4: M3's indexes, and rolling the application back (D-435 – D-441)

M3 (`20261012090000_…`, `20261012091000_…`, `20261012092000_…`) only creates three indexes, each with
`CREATE INDEX CONCURRENTLY IF NOT EXISTS` as the file's single statement (DATABASE.md §18.12). While one
builds, `metric_observation` or `publish_job` keeps taking reads and writes; the build waits for
transactions already running on the table, so a long transaction delays the build, not the other way
round.

- **A failed or interrupted build leaves an INVALID index**, which PostgreSQL maintains on writes but
  never uses. Find it with
  `SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;`
  then `DROP INDEX CONCURRENTLY IF EXISTS "<name>";` and deploy again — `IF NOT EXISTS` would otherwise
  skip the rebuild. Never mark it valid by hand.
- **Removing an M3 index** (only if one is shown to hurt): `DROP INDEX CONCURRENTLY IF EXISTS "<name>";`,
  one statement per session, outside a transaction. It does not block writes either. The migration stays
  recorded as applied (§6.1); the queries still run, only slower. Put the index back with the migration's
  own statement.
- **Rolling the APPLICATION back from PR 4 needs no database change.** The previous release neither
  reads nor needs the indexes, and its configuration schema drops the unknown `events` block when it
  parses the `automations` document.
- **What lapses until the new release is back:** neither analytics event is produced; the cursors and
  the weekly edge memory are left as they are and resume on the way forward (nothing before a rule's
  arming is produced, D-417). The previous release treats the two triggers as not yet authorable, so rules
  on them stay stored and cannot be created. An event produced before the rollback and not yet delivered
  would be delivered WITHOUT the occurrence re-check — let the outbox drain (§5) before rolling back.

No data is lost or rewritten.

### 6.11 F6: `brandScope` never NULL — the lock timeout and what to do if it fires (D-442, D-443)

`20261013090000_brand_scope_not_null` is ONE explicit transaction. It takes ACCESS EXCLUSIVE on
`membership` and `invitation` from its first `ALTER TABLE` until COMMIT, so while it runs every
request that reads a membership — every signed-in request — waits. It is quick: about 60 ms on a few
thousand rows, about 9 s on 500,000 memberships of which half were NULL, nearly all of it the
backfill.

**The lock timeout.** The migration starts with `SET LOCAL lock_timeout = '5s'` (owner decision D1).
If a long transaction holds a lock on either table, the migration does not queue every request behind
itself: after five seconds it stops with `canceling statement due to lock timeout`, and the whole
transaction rolls back — FORCE was never left lifted, no row changed, the column stays nullable.

**If it times out:**

1. **Nothing is broken, and nothing is urgent.** The application keeps working on the old schema:
   every reader treats NULL and `{}` the same (`brandInScope` and the scope filters), so the only
   effect of waiting is that owners stored NULL still miss the three `resolveRecipients` notices
   (`automation.confirmation_required`, a NOTIFY rule's `automation.notice`,
   `brand_brain.learning_proposed`), as they did before.
2. **Tell Prisma the attempt rolled back** — it records a failed migration and refuses to deploy
   past it:

   ```sh
   pnpm --filter @brandspace/database exec prisma migrate resolve --rolled-back 20261013090000_brand_scope_not_null
   ```

   Run it with `DATABASE_MIGRATION_URL` pointing at the migrator role for that environment, from a
   trusted operator shell. This only updates `_prisma_migrations`; it runs no SQL on the tables.
   It is NOT the replay §6.1 forbids: a timed-out F6 never committed, so nothing of it was applied.
   Confirm that first — `attnotnull` still false and FORCE still on:

   ```sql
   SELECT c.relname, c.relforcerowsecurity, a.attnotnull
     FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'brandScope'
    WHERE c.relname IN ('membership', 'invitation');
   ```

3. **Find what held the lock** before retrying, if it may still be there:

   ```sql
   SELECT pid, state, xact_start, left(query, 80) AS query
     FROM pg_stat_activity
    WHERE xact_start < now() - interval '5 seconds' AND datname = current_database()
    ORDER BY xact_start;
   ```

4. **Redeploy** (the normal release path runs `prisma migrate deploy`). The migration runs from the
   start; it is safe to run again.

Never raise the timeout inside the applied file (§6.1), and never run the statements by hand
outside one transaction: FORCE must never be observable as lifted.

**Rolling the application back after F6** needs no database change. The previous release's inserts
leave the column out and now get `{}`; it reads `{}` exactly as it read NULL. Forward-only (§6): no
down script; NULL cannot be restored and would mean the same thing.

### 6.12 Phase 2B-3 PR 5: M4's index, and rolling the application back (D-445 – D-453)

M4 (`20261014090000_automation_run_awaiting_expiry_index`) only creates one partial index, with
`CREATE INDEX CONCURRENTLY IF NOT EXISTS` as the file's single statement (DATABASE.md §18.14). While
it builds, `automation_run` keeps taking reads and writes; the build waits for transactions already
running on the table.

- **A failed or interrupted build leaves an INVALID index**, maintained on writes but never used.
  Find it with `SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;`, then
  `DROP INDEX CONCURRENTLY IF EXISTS "automation_run_awaiting_expiry_idx";` and deploy again —
  `IF NOT EXISTS` would otherwise skip the rebuild. Never mark it valid by hand.
- **Removing it** (only if it is shown to hurt): the same `DROP INDEX CONCURRENTLY`, one statement,
  outside a transaction. The migration stays recorded as applied (§6.1); the sweep still runs, only
  slower. Put it back with the migration's own statement.
- **Rolling the APPLICATION back from PR 5 needs no database change.** The previous release neither
  reads nor needs the index.
- **What the previous release does with PR 5's rows:** rules with RETRY_PUBLISH or PAUSE_CAMPAIGN stay
  stored; it treats both actions as planned, so it neither creates nor runs them, and a request
  already waiting can no longer be approved there (its confirm route has no retry or pause port) — it
  lapses at its window and is closed by the sweep as before. Decide waiting requests, or let them
  lapse, before rolling back. A campaign already paused stays PAUSED; a job already re-queued
  publishes as any queued job does.

No data is lost or rewritten.

### 6.13 Phase 2B-3 PR 6: M5a/M5b, and never redeploying the previous release (D-458 – D-467)

**M5a** (`20261015090000_automation_ai_execution_status`) adds the run statuses `AWAITING_EXECUTION`
and `EXECUTING`. **M5b** is two files: `20261015091000_automation_ai_execution_lease` adds three
nullable/defaulted columns and three CHECKs to `automation_run` in ONE transaction that starts with
`SET LOCAL lock_timeout = '5s'`; `20261015092000_automation_run_execution_due_index` builds one partial
index with `CREATE INDEX CONCURRENTLY IF NOT EXISTS` (DATABASE.md §18.15). All three are additive and
safe while the previous release is live: it never writes the new statuses, selects only the columns it
knows, and its inserts get NULL, NULL and 0.

**DO NOT REDEPLOY THE PREVIOUS RELEASE ONCE ANY RUN IS IN A NEW STATUS.** PostgreSQL cannot drop an
enum value, §6 forbids a down script, and the previous release's Prisma client cannot decode a row
whose status is `AWAITING_EXECUTION` or `EXECUTING` — every screen and job that reads that run would
fail. Such rows appear only after an owner has set an AI automation cap on a plan (D-458) and a
DRAFT_IDEAS rule has run. To check before any rollback:

```sql
SELECT count(*) FROM "automation_run" WHERE "status" IN ('AWAITING_EXECUTION', 'EXECUTING');
```

Non-zero means fix forward. (Before the first such run, rolling the application back needs no
database change: the columns and the index are inert to it.)

- **If M5b's transaction times out** on its lock: nothing changed. Mark it rolled back
  (`prisma migrate resolve --rolled-back 20261015091000_automation_ai_execution_lease`, migrator role,
  as §6.11), find the long transaction, and deploy again.
- **If the index build fails or is interrupted**, it leaves an INVALID index: find it with
  `SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;`, then
  `DROP INDEX CONCURRENTLY IF EXISTS "automation_run_execution_due_idx";` and deploy again. Never mark
  it valid by hand.
- **A run stuck in EXECUTING** needs nothing: its lease expires (`claimLeaseSeconds`), the executor
  claims it again, and the gateway replays a request that already ran rather than charging it twice. A
  run that used every attempt is finished FAILED by the executor's own sweep.

**Launch checklist — before DRAFT_IDEAS is offered in production (owner decision 13):**

1. In Control Center → AI routing, a rule for `ideas.generate` with **`persistOutput` on** and an
   `outputRetentionDays` set — without it every run ends FAILED `ai_unavailable` and nothing is
   charged, because a run whose save was interrupted could not be replayed.
2. In Control Center → AI credit rules, a credit rule for `ideas.generate` on each model its route
   can use.
3. In Control Center → Plans, the AI automation cap (`automationAiActionsPerMonth`, and the trial
   value) on each plan that should include the action — not set is off. The provisional values are
   in PROTOTYPE-V76-ALIGNMENT §7.3; nothing seeds them.
4. A registered AI provider (D-13); until then runs end FAILED `ai_unavailable`, nothing charged.

**Tracked for the final review (PR 6):**

- The `automation.blocked` notification template is defined and sent by nothing (owner decision 2a).
- The content library's "Search posts" filter label measures 4.26:1 against the shell's gradient in
  LTR on a DRAFT-filtered view (axe `color-contrast`, found by the PR 6 E2E run; not changed here).
- Once, axe caught the library's "Create" button mid-transition on arrival (#9059fc behind white 10 px
  text, 4.11:1). Not a resting colour of any token; worth checking whether that frame can be seen.
- **E2E dates computed from the real clock.** The G6 calendar test recomputed "today + 3 days" apart
  from `seed-calendar-fixture.ts` and failed when #65's run crossed midnight UTC; it now reads the
  day the seed wrote. A search of `tests/e2e` and the seeds found no other seed/spec (or in-spec) pair
  of that kind. A related case remains: specs that compute "today" or "next month" from the real
  clock and compare it with what the app renders (`calendar-seed.ts` `utcDay`/`nextUtcMonth` in the
  drag specs, `phase6-calendar.spec.ts` `nextMonth`, `prototype-v90-phase2b2b.spec.ts` `dayKey`,
  `prototype-v90-phase2c4.spec.ts` `currentSignature`). A run crossing midnight or a month boundary
  between the two could break them; fixing that needs an injected application clock, not a read.

### 6.14 Connectors A: provider handles and subject hashes, and rolling the application back (D-518 – D-530)

**Migration** `20261021090000_connectors_a_handles_and_subjects` adds four nullable text columns —
`publish_job.providerHandle`, `publish_attempt.providerHandle`, `social_connection.providerSubjectHash`,
`social_oauth_state.pendingSubjectHash` — each with a shape CHECK, in ONE transaction that starts with
`SET LOCAL lock_timeout = '5s'` and ends by proving RLS is still enabled and forced on the four tables.
No table, no index, no enum value, no row written. Safe while the previous release is live: its client
neither selects nor writes these columns.

- **If the transaction times out on its lock:** nothing changed. Mark it rolled back
  (`prisma migrate resolve --rolled-back 20261021090000_connectors_a_handles_and_subjects`, migrator
  role, as §6.11), find the long transaction, deploy again.
- **Rolling the APPLICATION back** needs no database change. One thing to know first: a job the new
  release left VERIFICATION_PENDING **with a handle** (a platform that publishes asynchronously, D-521)
  is not polled by the previous release — it waits for a person, exactly like any outcome that cannot
  be confirmed. Nothing is resent. In step A no real platform answers "pending", so the count is zero:

  ```sql
  SELECT count(*) FROM "publish_job" WHERE "status" = 'VERIFICATION_PENDING' AND "providerHandle" IS NOT NULL;
  ```

- **The worker's transactions are now short (D-518).** A slow platform no longer holds a database
  transaction open; a job a worker died holding stays PUBLISHING until its lease
  (`publishing.dispatch.claimLeaseSeconds`) and is then verified, never resent. Keep the lease longer
  than the slowest realistic provider call.

### 6.15 Connectors B: the inbound tables, two concurrent indexes, and inbound retention (D-532)

`20261022090000_connectors_b_inbound_tables` is one short transaction that creates two new,
platform-only tables; nothing existing is touched, so the previous release runs unchanged against it.
`20261022091000_…` and `20261022092000_…` are one `CREATE INDEX CONCURRENTLY IF NOT EXISTS` each;
an interrupted build can leave an INVALID index, found and rebuilt as in §6.10.

**What purges old inbound deliveries.** The API's maintenance scheduler, on the retention cadence
(`retentionPurgeSeconds`) and in every `runOnce`, deletes `social_inbound_event` rows that finished
(`PROCESSED`, `IGNORED`, `FAILED`) more than `publishing.inbound.retentionDays` ago — **default 30 days**,
settable from 1 to 365 in the Control Center's `publishing` document — at most
`publishing.inbound.purgeBatchSize` rows a pass, oldest first. A delivery still `RECEIVED` or
`PROCESSING` is never purged. A data-deletion request is never purged by this sweep; its link to the
delivery becomes NULL.

**What acts on them (D-533).** The same scheduler's `inbound-events` sweep, on the reconcile cadence,
claims RECEIVED deliveries (and PROCESSING ones whose claim is older than
`publishing.dispatch.claimLeaseSeconds`), at most `publishing.inbound.processBatchSize` (50) a pass.
A deauthorize revokes the connections it names, each in its own workspace; a data deletion also
erases Meta's data about them and completes its request; a webhook is set aside (IGNORED). A
delivery whose work throws goes back to RECEIVED and is retried; after
`publishing.inbound.maxAttempts` (10) it is FAILED with `inbound.processing_failed` and stays listed
until the retention purge. To look: `SELECT kind, status, attempts, "failureCode", "receivedAt" FROM
social_inbound_event WHERE status IN ('RECEIVED','PROCESSING','FAILED') ORDER BY "receivedAt";` on
the platform connection — rows hold hashes and connection ids, never a Meta user id or token.

### 6.16 Connected AI apps: the migration, the purge, and turning it on (D-566)

`20261023090000_ai_app_connections` is one short transaction that creates five new tables and two
enums; nothing existing is touched, so the previous release runs unchanged against it.
`20261023091000_ai_app_token_replaced_scoped` (D-568) is a second short transaction on the new
`ai_app_token` table only: one unique index and the rotation key re-created composite on
`workspaceId`. It needs **PostgreSQL 15 or later** (`ON DELETE SET NULL ("replacedById")`).
**Checked (2026-10-19):** staging and production both run the Railway image `postgres-ssl:18`
(PostgreSQL 18), read by the reviewer on Railway; nothing to change before deploying.

**What purges.** The API's maintenance scheduler (`purgeAiApps`, in every `runOnce` and on the retention
cadence) deletes authorization codes an hour after they expired, tokens a day after they expired (a
revoked refresh token is kept until then, so presenting it again is still recognised as reuse and
revokes the connection), rate windows older than a day, and registered apps that never got a connection
`ai-apps.oauth.unusedClientRetentionDays` (default 30) after registration — audited
`ai_app.client.purged` with the count only. Connections are never purged.

**Turning it on (staging, owner answer Q5).** Control Center → Simple → AI apps: "For everyone" on, and
"Plans" → every plan. Production stays off (`docs/production-config/ai-apps.json`) until the owner
decides. Nothing is set on Railway: the API's existing `PUBLIC_API_BASE_URL` and
`PUBLIC_DASHBOARD_BASE_URL` give the MCP address (`{PUBLIC_API_BASE_URL}/mcp`) and the consent screen.

**Stopping it at once.** "For everyone" off answers every app with "AI apps are turned off" at its next
call; connections are kept and work again when it is turned back on. A single customer's app is revoked
by the customer (Settings → Connected AI apps). To look:
`SELECT status, count(*) FROM ai_app_connection GROUP BY status;` on the platform connection — rows hold
hashes, never a token.

## 7. Secret rotation

**Platform capability.** Every provider credential is a REFERENCE in configuration and a row in the
vault, so rotating one is a Control Center action rather than a deploy:

1. Store the new value in **Platform Admin → Secrets**. The write is audited; the value is never
   readable again.
2. **Test Connection** from **Platform Admin → Integrations**, which records the outcome against the
   provider (Phase 10 §10).
3. Activate.

`SECRET_CATEGORY_DEFINITIONS` records, per family, whether zero-downtime rotation is possible — most AI
providers accept several live keys, most payment providers do not. That flag is the difference between
rotating during business hours and needing a window.

**KEK rotation is different and harder.** The three key-encryption keys wrap every data key in the
vault. Rotating one means re-wrapping, which requires both the old and the new key present at once.
`KeyProvider` is the seam that makes this possible without touching any caller — `wrapDataKey` /
`unwrapDataKey` and nothing else — and moving to a cloud KMS is a new implementation of that one file.

**D-574 — the re-wrap command exists.** `<KEK>_PREVIOUS` holds the old key beside the new one (it opens
envelopes, never seals one), and `pnpm secrets:rewrap-kek --domain <domain> --actor <email>` moves every
data key of a domain to the new KEK, verifies each opens with the new key alone, and reports counts
only. The owner's step-by-step procedure, for staging then production, is **`docs/SECRET-ROTATION.md`**.

**Owner decision.** Which KMS, and the rotation cadence it enforces. Until one is chosen,
`LocalDevelopmentKeyProvider` is the only implementation and it refuses to run in production, so this
decision blocks production rather than being silently deferred.

**D-573 — the order after Railway's 2026-10-21 disclosure.** Railway said environment variables may
have leaked, in an attack aimed at AI provider keys. On staging the vault KEK and the database
credentials are treated as exposed until rotated, and so is any AI key saved before the rotation.

1. **Change a KEK only by `docs/SECRET-ROTATION.md` step 1**: the new key beside the old
   (`<KEK>_PREVIOUS`), then the re-wrap command, then remove the old. Changing the variable alone
   leaves every data key wrapped under the old KEK, and every stored secret unreadable. Home → Is
   Brandspace ready says this on the AI row until the rotation is recorded.
2. Rotate the database credentials (`docs/SECRET-ROTATION.md` step 2).
3. Record the day in **Configuration → `operations` → `secretRotation.completedAt`** (`YYYY-MM-DD`).
4. Reissue the AI key at the provider (a project-scoped key for this environment, with a hard monthly
   spending limit), save it in **Integrations → AI**, Test, and revoke the old one at the provider.
   Until then the AI row reads "needs attention" for a key saved before the recorded day.

### 7.1 Rotating the social subject-hash key (D-526)

The key that hashes a platform user's id is a Secret Service record referenced from
`integrations.social-apps.subjectHashKeys`, and every stored hash carries its key's version
(`v<version>:<hex>`). Rotation never breaks a lookup:

1. Store the new key in **Platform Admin → Secrets**.
2. In **Configuration → `integrations.social-apps`**, ADD `{ version: <next>, secretRef: <new ref> }`
   to `subjectHashKeys` and set `subjectHashVersion` to it. Keep the old entry. New connections and
   reconnections now write `v<next>:`; a lookup tries every listed version.
3. Remove the old entry only when no row carries its prefix:

   ```sql
   SELECT count(*) FROM "social_connection" WHERE "providerSubjectHash" LIKE 'v<old>:%';
   ```

   A row still carrying it simply stops being findable by a platform callback until that account is
   reconnected — it is never deleted, and nothing else about the connection changes.

---

## 8. Incident response basics

**Platform capability** — what is already available when something goes wrong:

| Question                                      | Where the answer is                                                                            |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Is the platform serving traffic?              | `/health/ready` — a real probe, with `not_ready` reserved for a required dependency being down |
| What is degraded?                             | The same response's `degradedCapabilities`, and the Control Center health screen               |
| Did a provider stop working?                  | **Integrations**, which records every connection check including the refusals                  |
| Who changed what, and when?                   | The audit log. Every state change writes an `AuditEvent` (CLAUDE.md §5)                        |
| What did this configuration look like before? | Configuration version history, with rollback                                                   |
| Did a customer's payment actually go through? | The billing event inbox, with the reconciled outcome per provider event                        |
| What did this AI request cost?                | The AI usage explorer, per request, with the cost basis it was charged under                   |

### 8.1 The first three actions

1. **Establish whether data is at risk.** If yes, stop the writers before investigating. An hour of
   downtime is recoverable; an hour of corruption may not be.
2. **Capture the evidence before changing anything.** The audit log and the configuration history are
   append-only and will still be there; a process's memory will not.
3. **Say what is happening.** An incident nobody outside the response knows about is two incidents.

### 8.2 Credential compromise

Rotate first, investigate second — §7 makes rotation a minutes-long Control Center action, and a
credential that might be compromised should be treated as compromised.

- **A provider credential**: rotate it, then read the Integrations verification history to see when it
  last worked.
- **A KEK**: this is the severe case. Every secret sealed under it must be re-wrapped
  (`docs/SECRET-ROTATION.md` step 1), and until the command reports every envelope verified the old key
  cannot be removed.
- **A platform user's session**: revoke the session; MFA is mandatory for platform roles (D-27), so a
  password alone does not admit anybody.

---

## 9. RPO and RTO

**Owner decision, and deliberately unfilled.**

| Target                         | Value | Depends on                                                                                                            |
| ------------------------------ | ----- | --------------------------------------------------------------------------------------------------------------------- |
| **RPO** — acceptable data loss | _TBD_ | The hosting provider's PITR granularity, and the commercial answer to "how much billing data may we lose"             |
| **RTO** — acceptable downtime  | _TBD_ | A timed restore drill (§2.1). Until one has been run, any number here would be a guess                                |
| **Backup retention**           | _TBD_ | The longest of: the tax retention obligation in each market sold to, and the contractual commitment made to customers |

**These are blank on purpose.** Writing "RPO: 5 minutes" without a provider that offers it, or "RTO: 1
hour" without having timed a restore, would be the most dangerous kind of documentation: a number a
team plans around that nothing supports.

The first restore drill produces the RTO. The chosen hosting plan produces the RPO. Both belong in
`docs/DECISIONS.md` when they are made.

---

## 10. What Phase 10 deliberately did not build

- **A metrics backend.** Request volume, queue depth over time and latency histograms need a
  time-series store, and choosing one is an owner decision (D-217). The platform emits structured logs
  and spans through a provider-neutral boundary; nothing here is blocked on the choice except the
  charts.
- **An alerting configuration.** Thresholds are a function of the traffic a deployment actually sees.
- **A status page.** It is a public-website feature and an external hosting decision.
- **Automated backup verification.** §2.1 is a procedure a person runs. Automating it needs an
  environment to run in.

---

## 11. CI headroom (D-454)

Two CI limits were raised on measurement. Nothing was skipped, hidden or weakened, and the retries,
workers, sharding, reporter and test selection did not change.

- **Typecheck heap: 4 GB.** `pnpm typecheck` runs in one step of the "Format, lint, typecheck" job,
  now with `NODE_OPTIONS=--max-old-space-size=4096`. The `tests` package alone needs about 2.7 GB on
  staging @ `2672bad` (`tsc --extendedDiagnostics` reports `Memory used: 2,728,528K`), which is at
  the runner's default Node heap. It crashed with `JavaScript heap out of memory` on PR #63, a
  change that did not move the measurement (2,733,768K).
- **Playwright E2E job: 60 → 90 minutes.** A normal run of the 1,041 tests takes about 47 minutes
  for Playwright alone (PR #63, first run on `51642f8`: 47.2 m; the job 50.5 m). A slower runner
  then went past 60 minutes twice with no failure in the code under review: 594 and 647 of 1,041
  tests finished at the cancel, and a full local run of PR #63's head (`d401fb3`) had no failures.

- **Test names in the CI log.** The CI reporters are `dot`, `list`, `html` and `json`; `list` was
  added so a run cancelled before its summary still names each test, its status and its duration.

- **Two E2E shards (D-455), then four (D-593), then five.** The Playwright job runs as five shards, each with
  its own database and seed; the check named "Playwright E2E (RTL/LTR + accessibility)" is an
  aggregate that passes only when every shard passes. `chromium-desktop` is split in half with
  Playwright's own `--shard` (shards 1 and 2); shard 3 is `admin-console`, `owner-simple-mode`,
  `assets` and `brand-brain-visual`; shard 4 is the old shard 2 exactly, because its serial projects
  share the seeded workspace and are proven safe together; shard 5 is `rail-timing`, one spec that
  measures milliseconds and so runs with nothing beside it (owner, 2026-12-27). A coverage step fails a shard if the five lists
  stop covering the whole suite exactly once — a new project must be added to one of them. A project
  that depends on another runs in that project's shard (`phase8-flow` after `brand-brain`, D-457).

- **Caches (D-593).** The pnpm store (`actions/setup-node`, as before), the Playwright browser (by
  Playwright's version; its system libraries are installed every run) and each app's `.next/cache`
  (by lockfile and source, falling back to the last cache for the same lockfile). The repository has
  no Turborepo, so there is no turbo cache to keep.

- **Docs-only pull requests skip the E2E shards (D-593).** A job named "What changed" compares the
  pull request with its base; when every changed file is a Markdown file directly under `docs/`, the
  shards are skipped and the aggregate check passes saying so. Every other change, and every push to
  `main`, runs them.

- **Per-test timeout: 30 → 45 seconds (D-456).** The tests that timed out ran 31–36 s on the slower
  runners. Retries, the `expect` timeout and assertions are unchanged.

**Tracked for the final review:**

- The type-checking cost of the `tests` package, and whether five E2E shards stay enough as the suite
  grows. Raising a ceiling again is not the answer to a suite that keeps growing.
- **`phase8-flow` step 14 should create its own learning candidate.** It now passes only after the
  `brand-brain` project has written knowledge into the shared workspace (declared as a dependency,
  D-457); a test that seeds what it asserts on would not need the other project at all.
- **Production risk — overlapping maintenance sweeps under load.** `MaintenanceScheduler.start()`
  runs each sweep on `setInterval` with `void run()` and no in-flight guard, so a pass slower than its
  interval starts another on top of it and they compete for the database. It is not active in the
  measured runs (about 3 s of database time per 11 minutes of E2E), but under production load a slow
  pass would compound. The proposed fix — skip a tick while the previous pass is still running — is
  deferred by owner decision on #64.

## 12. Launch checklist — what the owner configures before customers arrive (round 5)

Found when the owner tested staging. None of these is code; each is a setting or a decision.

1. **Trial credits.** ~~A new workspace's credits card reads "200 of 500"~~ — fixed in PR F
   (D-514): during a trial, Home reads "n of" the trial grant and shows no reset date. The trial
   grant (200) and the monthly figure (500, confirmed by the owner) are set in Control Center → Plans.
2. **Industries.** Only two industries are configured on staging. PR F's
   `docs/production-config/onboarding.json` carries twelve, for the owner to confirm and activate.
3. **Open question for the owner — the server region.** Staging runs in Amsterdam and the owner
   tested from Egypt; every request pays that distance before any work is done (the server's own
   times were healthy: p50 18 ms). Moving the region closer to the customers, or adding one, is an
   owner decision on hosting, not a code change, and is not made here. PR F still leaves it open:
   the legal text carries it as the `[HOSTING REGION]` placeholder.
4. **Channel post kinds (round 6, D-481).** A new environment ships every channel disabled and
   text-only, so a customer can make only a text Post, and the Control Center shows the warning
   "Publishing is not configured: customers can only make text posts." until this is set. Formats
   follow each channel's `postKinds` alone; `enabled` decides only whether customers can connect
   the channel and publish to it. In the production Control Center:
   1. Configuration → the `publishing` domain (`/en/console/configuration?domain=publishing`). Drafting
      needs `platform.configuration.manage`; activating needs `platform.configuration.activate`.
   2. Type a change reason (8 characters or more), for example "Set channel post kinds for launch",
      and press **Create draft**. The draft is a copy of the active configuration, or of the
      defaults if production has never been set.
   3. In the draft's JSON, under `"providers"`, set only `"postKinds"` for each channel, leaving
      every other field as it is:

      | Channel     | `"postKinds"`                                             |
      | ----------- | --------------------------------------------------------- |
      | `instagram` | `["text", "image", "carousel", "video", "reel", "story"]` |
      | `facebook`  | `["text", "image", "carousel", "video", "reel", "story"]` |
      | `tiktok`    | `["text", "image", "video", "reel"]`                      |
      | `linkedin`  | `["text", "image", "carousel", "video", "article"]`       |
      | `x`         | `["text", "image", "video", "thread"]`                    |

      Post needs `text` or `image`, Carousel `carousel`, Reel `reel`, Story `story`.

   4. **Save**, then **Validate** that version, then tick the high-impact acknowledgement in the
      preview and **Activate**. The warning leaves the Control Center once a channel declares a kind
      beyond text and image and at least one channel is enabled.
   5. **`"enabled": true` in production** needs, for that channel, a real connector registered and
      its app set under `integrations.social-apps` (app id, redirect URI, the client secret in the
      vault). No real connector ships yet, so production stays at `"enabled": false`: customers can
      draft every format the channel carries, and the Studio says "{channel} can't be connected
      yet." On staging, `true` uses the built-in test connector (simulated accounts and publishing).
5. **The mark in emails (batch 7, D-482).** Nothing to do. Transactional emails show the
   Brandspace icon as a PNG served by the customer dashboard itself
   (`apps/dashboard/public/brandspace-icon.png`), at `PUBLIC_DASHBOARD_BASE_URL` — the address
   every email link is already built from. Before this, the mark was an SVG on the marketing site,
   which Gmail does not draw. The old `brandspace-logo.svg` on the landing site is no longer used
   by the product.
6. **One brand per workspace in the beta (D-501).** In Control Center → Plans, the trial plan's
   `quotas.brands` is **1**. With it, a workspace that holds its brand sees the brand as a plain
   card: no brand menu, no "+ Add a brand", no add form on Settings → Brands. Raising the quota
   (or a workspace override of `limit.brands`) brings the brand menu and "+ Add a brand" back on
   the next page, with no release; adding a second brand also needs the multi-brand feature on
   (D-327). PR F sets this in the production values and adds a readiness row for it.
7. **The closed beta's switches (PR F, D-507 to D-513).** Every value is in
   `docs/production-config/` with the Control Center steps in its README, and the release order in
   `docs/GO-LIVE-RUNBOOK.md`:
   - **Payments off** (`commerce.payments.enabled: false`): no price, purchase, invoice or pack is
     shown, the payment routes answer 404, and a trial does not end (D-508, D-509).
   - **AI off** until a provider, model and route are active: every AI control is hidden and
     "AI isn't available yet." stands in its place; activating them in Configuration turns the
     controls on with no release (D-507).
   - **No channel connectable** (`publishing.providers.*.enabled: false`): Schedule and Publish now
     are hidden and refused (D-510).
   - **Scanning off** (`assets.scanning.provider: "none"`): uploads say they are not scanned and are
     served as attachments; Scanii is the production scanner, keyed on the worker (D-511).
   - **Legal pages are drafts** until a lawyer reviews them and `reviewed: true` is set (D-512).
   - The Control Center's readiness page shows each as a row; "Beta only" passes the closed beta
     and never a public launch (D-513).

## 13. Incident log

### 2026-10-06 — a commit reached `staging` without a pull request

**What happened.** Round 5's first fix, `25f37c1` (the Studio under a slow link, D-476), was pushed
straight to `staging`: no pull request, no review, no "Merge approved". Railway deployed it to the
staging dashboard (status "Success"); the other services reported "No deployment needed", and the
`migration-staging` and `staging-owner-bootstrap` jobs ran and succeeded (the commit has no
migration). GitHub Actions CI did not run on it: the workflow runs on pushes to `main` and on pull
requests only. Its first CI run is the next pull request into `staging`, which contains it.

**Cause.** The task branch was recreated from `staging` with
`git checkout -B <task-branch> origin/staging`. That sets `origin/staging` as the branch's upstream,
and the following `git push -u origin <task-branch>` pushed to that upstream — `staging` — rather
than to a branch of the task's name. Git said so (`<task-branch> -> staging`).

**Decision.** The owner kept `25f37c1` on `staging` (no force push, no revert); the rest of round 5
goes through a Draft pull request as usual (D-477).

**Guard.**

1. The task branch has no upstream, and the clone's `push.default` is `nothing`: a `git push`
   without an explicit refspec refuses to run.
2. Every push names its target: `git push origin HEAD:refs/heads/<task-branch>`.
3. A local `pre-push` hook refuses any push to `refs/heads/staging` or `refs/heads/main`.
4. A branch is recreated from `staging` with `--no-track`
   (`git checkout --no-track -B <task-branch> origin/staging`), so it never inherits an upstream.
