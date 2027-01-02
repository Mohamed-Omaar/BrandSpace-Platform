import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXPECTED_MIGRATIONS } from '../../packages/database/src/migration-manifest';

/**
 * PHASE 2B-3 PR 5 — M4 IS ONE PARTIAL INDEX, BUILT WITHOUT BLOCKING WRITES.
 *
 * One `CREATE INDEX CONCURRENTLY IF NOT EXISTS` statement and nothing else, so
 * Prisma runs it outside a transaction block and inserts and updates keep
 * flowing while it builds (SHARE UPDATE EXCLUSIVE). The lapse sweep that reads
 * it is proven against real PostgreSQL in tests/isolation/phase2b3-pr5-*.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const M4 = '20261014090000_automation_run_awaiting_expiry_index';

const statements = readFileSync(
  path.join(root, 'packages/database/prisma/migrations', M4, 'migration.sql'),
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n')
  .split(';')
  .map((statement) => statement.replace(/\s+/g, ' ').trim())
  .filter((statement) => statement.length > 0);

describe('M4 — the asks-first expiry index', () => {
  it('is exactly one CREATE INDEX CONCURRENTLY IF NOT EXISTS, partial on the waiting runs', () => {
    expect(statements).toEqual([
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS "automation_run_awaiting_expiry_idx" ON "automation_run" ("confirmationExpiresAt") WHERE "status" = 'AWAITING_CONFIRMATION'`,
    ]);
  });

  it('drops, alters, rewrites, locks or grants nothing', () => {
    const sql = statements.join(' ').toUpperCase();
    for (const forbidden of [
      'DROP',
      'ALTER',
      'UPDATE ',
      'INSERT',
      'DELETE',
      'LOCK',
      'GRANT',
      'POLICY',
      'BEGIN',
      'COMMIT',
    ]) {
      expect(sql, forbidden).not.toContain(forbidden);
    }
  });

  it('comes directly after F6, and only PR 6 M5a/M5b follow it', () => {
    const at = EXPECTED_MIGRATIONS.indexOf(M4);
    expect(EXPECTED_MIGRATIONS.slice(at + 1)).toEqual([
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
    expect(EXPECTED_MIGRATIONS[at - 1]).toBe('20261013090000_brand_scope_not_null');
  });

  it('the schema points at it from the model it indexes', () => {
    const schema = readFileSync(path.join(root, 'packages/database/prisma/schema.prisma'), 'utf8');
    expect(schema).toContain('`automation_run_awaiting_expiry_idx` on (confirmationExpiresAt)');
  });
});
