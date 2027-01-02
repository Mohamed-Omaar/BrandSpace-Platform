import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXPECTED_MIGRATIONS } from '../../packages/database/src/migration-manifest';

/**
 * BATCH 7 PR C (B1.0, Option B, D-487/D-489) — WHEN A POST GOES OUT, IN ONE
 * ADDITIVE, FORWARD-ONLY, SHORT-LOCKED MIGRATION.
 *
 * The proposed time, the PublishChoice type, the choice column (NOT NULL
 * DEFAULT 'NONE') and both CHECKs, in that order, in one transaction with a
 * lock timeout. No UPDATE and no RLS lift: the time column is added in the
 * same transaction, so every existing row is ('NONE', NULL) and satisfies the
 * CHECKs. RLS is proven enabled and forced before COMMIT. Both CHECKs are
 * proven against real PostgreSQL in tests/isolation/b7-proposed-local-time.test.ts.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NAME = '20261016090000_content_item_publish_time';
const sql = readFileSync(
  path.join(root, 'packages/database/prisma/migrations', NAME, 'migration.sql'),
  'utf8',
);
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n')
  .replace(/DO \$\$[\s\S]*?\$\$;/, () => 'DO $$ … $$;')
  .split(';')
  .map((statement) => statement.replace(/\s+/g, ' ').trim())
  .filter((statement) => statement.length > 0);

describe('B1.0 + Option B — when a post goes out', () => {
  it('is one transaction: the lock timeout, then the five changes in order, then the proof', () => {
    expect(statements).toEqual([
      'BEGIN',
      `SET LOCAL lock_timeout = '5s'`,
      `ALTER TABLE "content_item" ADD COLUMN "proposedLocalTime" TEXT`,
      `CREATE TYPE "PublishChoice" AS ENUM ('NONE', 'PICK', 'AFTER_APPROVAL')`,
      `ALTER TABLE "content_item" ADD COLUMN "publishChoice" "PublishChoice" NOT NULL DEFAULT 'NONE'`,
      `ALTER TABLE "content_item" ADD CONSTRAINT "content_item_proposed_local_time_shape" CHECK ( "proposedLocalTime" IS NULL OR "proposedLocalTime" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' )`,
      `ALTER TABLE "content_item" ADD CONSTRAINT "content_item_publish_choice_time" CHECK (("publishChoice" = 'PICK') = ("proposedLocalTime" IS NOT NULL))`,
      'DO $$ … $$',
      'COMMIT',
    ]);
  });

  it('proves RLS enabled and forced before it commits', () => {
    expect(sql).toMatch(/relrowsecurity/);
    expect(sql).toMatch(/relforcerowsecurity/);
    expect(sql).toMatch(/RAISE EXCEPTION/);
  });

  it('never rewrites a row, lifts RLS, drops anything or touches a policy', () => {
    const upper = statements.join(' ').toUpperCase();
    for (const word of ['UPDATE ', 'DELETE ', 'DROP ', 'NO FORCE', 'POLICY', 'GRANT', 'REVOKE']) {
      expect(upper, word).not.toContain(word);
    }
  });

  it('comes directly after PR 6, and directly before PR E (then connectors A and B, then the AI apps migrations)', () => {
    expect(EXPECTED_MIGRATIONS.slice(-28)).toEqual([
      '20261015092000_automation_run_execution_due_index',
      NAME,
      '20261020090000_group_b_fields',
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
  });
});
