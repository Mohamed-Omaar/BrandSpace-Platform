import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXPECTED_MIGRATIONS } from '../../packages/database/src/migration-manifest';

/**
 * F6 — `brandScope` NEVER NULL: ONE ATOMIC MIGRATION, IN D-112's ORDER.
 *
 * What is pinned here is the SHAPE, because the shape is the safety: one
 * explicit transaction, a lock timeout before the first lock (owner decision
 * D1), FORCE lifted only for the backfill and restored — and proved restored —
 * before COMMIT. Its behaviour against real PostgreSQL, under FORCE and with
 * the NOBYPASSRLS migrator, is tests/isolation/f6-brand-scope-migration.test.ts.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NAME = '20261013090000_brand_scope_not_null';
const sql = readFileSync(
  path.join(root, 'packages/database/prisma/migrations', NAME, 'migration.sql'),
  'utf8',
);
const code = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const [beforeCheck = '', check = ''] = code.split(/\bDO \$\$/);
const statements = beforeCheck
  .split(';')
  .map((statement) => statement.replace(/\s+/g, ' ').trim())
  .filter((statement) => statement.length > 0);

describe('F6 — the brandScope migration', () => {
  it('runs these statements, in this order, in one explicit transaction', () => {
    expect(statements).toEqual([
      'BEGIN',
      "SET LOCAL lock_timeout = '5s'",
      'ALTER TABLE "membership" NO FORCE ROW LEVEL SECURITY',
      'ALTER TABLE "invitation" NO FORCE ROW LEVEL SECURITY',
      'ALTER TABLE "membership" ALTER COLUMN "brandScope" SET DEFAULT ARRAY[]::UUID[]',
      'ALTER TABLE "invitation" ALTER COLUMN "brandScope" SET DEFAULT ARRAY[]::UUID[]',
      'UPDATE "membership" SET "brandScope" = ARRAY[]::UUID[] WHERE "brandScope" IS NULL',
      'UPDATE "invitation" SET "brandScope" = ARRAY[]::UUID[] WHERE "brandScope" IS NULL',
      'ALTER TABLE "membership" ALTER COLUMN "brandScope" SET NOT NULL',
      'ALTER TABLE "invitation" ALTER COLUMN "brandScope" SET NOT NULL',
      'ALTER TABLE "membership" FORCE ROW LEVEL SECURITY',
      'ALTER TABLE "invitation" FORCE ROW LEVEL SECURITY',
    ]);
    expect(code.trim().endsWith('COMMIT;')).toBe(true);
  });

  it('proves FORCE and NOT NULL on both tables before COMMIT, or aborts', () => {
    expect(check).toMatch(/relrowsecurity AND c\.relforcerowsecurity AND a\.attnotnull/);
    expect(check).toMatch(/RAISE EXCEPTION/);
    expect(check).toMatch(/'membership', 'invitation'/);
  });

  it('touches only NULL scopes: no restricted scope is rewritten, nothing is deleted', () => {
    for (const update of statements.filter((statement) => statement.startsWith('UPDATE'))) {
      expect(update).toMatch(/WHERE "brandScope" IS NULL$/);
    }
    expect(code).not.toMatch(/\b(DELETE|DROP|TRUNCATE|INSERT)\b/);
  });

  it('comes directly after M3, and only the PR 5 M4 index and PR 6 M5a/M5b follow it', () => {
    const at = EXPECTED_MIGRATIONS.indexOf(NAME);
    expect(EXPECTED_MIGRATIONS.slice(at + 1)).toEqual([
      '20261014090000_automation_run_awaiting_expiry_index',
      '20261015090000_automation_ai_execution_status',
      '20261015091000_automation_ai_execution_lease',
      '20261015092000_automation_run_execution_due_index',
      // Batch 7 PR C: when a post goes out (the proposed time and the publish choice).
      '20261016090000_content_item_publish_time',
      // PR E: the Group B fields (planned posts, AI drafts to review, insight snooze).
      '20261020090000_group_b_fields',
      // Connectors A: provider handles (W5) and versioned subject hashes (W10).
      '20261021090000_connectors_a_handles_and_subjects',
      // Connectors B: the inbound-event and data-deletion tables, then two lookup indexes.
      '20261022090000_connectors_b_inbound_tables',
      '20261022091000_social_connection_subject_lookup_index',
      '20261022092000_publish_job_handle_lookup_index',
      // D-566: Connected AI apps (the remote MCP server).
      '20261023090000_ai_app_connections',
      // D-568: the rotation link made composite on the workspace (D-112).
      '20261023091000_ai_app_token_replaced_scoped',
      // D-573: the platform AI ceiling's in-flight estimate.
      '20261027100000_ai_platform_spend_ceiling',
      // D-574: the KEK re-wrap may replace a version's wrapped data key.
      '20261028090000_secret_version_kek_rewrap',
      // PR A: the AI output failure classes and the operator's failure detail.
      '20261101090000_ai_output_failure_classes',
      // P1: each person's light / dark / device choice (D-592).
      '20261102090000_user_colour_scheme',
      // PERF A: the three D-595 indexes (CONCURRENTLY).
      '20261103090000_calendar_slot_workspace_status_index',
      '20261103090100_audit_event_workspace_action_index',
      '20261103090200_audit_event_workspace_actor_action_index',
      // PR B: one Copilot conversation per person per brand (D-594).
      '20261103120000_one_assistant',
      // PR 1 (D-597): image generation as a background job.
      '20261104090000_creative_generation_job',
      // PR A (D-605): the Copilot's "worked on" and images on a message.
      '20261111090000_copilot_message_activity',
      '20261114090000_creative_job_composition',
      // PR D (D-609): personal notes and reminders, avatars, the workspace logo.
      '20261114120000_personal_notes_avatars_workspace_logo',
      '20261114120100_note_reminder_email_preference',
      // F-110: a secret version is never deleted.
      '20261205120000_secret_version_no_delete',
      // 4b (D-627): the brand colour balance and the job's target and measurement.
      '20261205130000_colour_balance',
      // My Space (D-628): a person's own items and layout.
      '20261225090000_my_space',
      // My Space, stage 2 (D-629): projects, links and habits.
      '20261227090000_my_space_projects_habits',
      // My Space (D-632): project pictures and repeating reminders.
      '20261229090000_my_space_pictures_repeats',
      // PR 4 (D-635): the Brand kit and Generate.
      '20261230090000_brand_kit_generate',
    ]);
    expect(EXPECTED_MIGRATIONS[at - 1]).toBe(
      '20261012092000_publish_job_published_population_index',
    );
  });

  it('the schema carries the same default on both fields, so there is no drift', () => {
    const schema = readFileSync(path.join(root, 'packages/database/prisma/schema.prisma'), 'utf8');
    expect(schema.match(/^ {2}brandScope String\[\] @default\(\[\]\) @db\.Uuid$/gm)).toHaveLength(
      2,
    );
    expect(schema).not.toMatch(/^ {2}brandScope String\[\] @db\.Uuid$/m);
  });
});

describe('F6 D2 — the member picker filters by scope in SQL', () => {
  it('asks the database for an empty-or-this-brand scope, with no scan limit left', () => {
    const source = readFileSync(
      path.join(root, 'packages/automation/src/condition-values.ts'),
      'utf8',
    );
    expect(source).toContain(
      'OR: [{ brandScope: { isEmpty: true } }, { brandScope: { has: input.brandId } }]',
    );
    expect(source).not.toMatch(/MEMBER_SCAN_LIMIT|2_000/);
  });
});
