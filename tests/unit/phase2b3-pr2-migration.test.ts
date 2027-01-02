import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PublishAttemptOutcome } from '@prisma/client';
import { EXPECTED_MIGRATIONS as MIGRATIONS } from '../../packages/database/src/migration-manifest';

/**
 * PHASE 2B-3, PR 2 — M2, the one migration this PR carries.
 *
 * One enum value, in a migration of its own (the D-379 pattern), and nothing
 * else: no table, no column, no index, no row written.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const NAME = '20261011090000_publish_attempt_preflight_refused';
const sql = readFileSync(
  path.join(root, 'packages/database/prisma/migrations', NAME, 'migration.sql'),
  'utf8',
);
const statements = sql
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n')
  .split(';')
  .map((statement) => statement.trim())
  .filter((statement) => statement.length > 0);

describe('M2 — PREFLIGHT_REFUSED on PublishAttemptOutcome', () => {
  it('is exactly one ALTER TYPE … ADD VALUE IF NOT EXISTS, alone in its file', () => {
    expect(statements).toEqual([
      `ALTER TYPE "PublishAttemptOutcome" ADD VALUE IF NOT EXISTS 'PREFLIGHT_REFUSED'`,
    ]);
  });

  it('writes no row and changes no table', () => {
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
    expect(sql).not.toMatch(/\b(CREATE|ALTER) TABLE\b/);
    expect(sql).not.toMatch(/\bCREATE (UNIQUE )?INDEX\b/);
  });

  it('comes directly after M1c, and only the PR 4 M3 indexes, F6, the PR 5 M4 index and PR 6 M5a/M5b follow it', () => {
    const at = MIGRATIONS.indexOf(NAME);
    expect(MIGRATIONS[at - 1]).toBe('20261010092000_automation_g13_checks_and_state');
    // Phase 2B-3 PR 4 — M3, three concurrent index builds, come after M2;
    // then F6, brandScope never NULL; then PR 5's M4 expiry index; then PR 6's
    // M5a run statuses and M5b lease (with its index).
    expect(MIGRATIONS.slice(at + 1)).toEqual([
      '20261012090000_metric_observation_brand_window_index',
      '20261012091000_metric_observation_item_pooling_index',
      '20261012092000_publish_job_published_population_index',
      '20261013090000_brand_scope_not_null',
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
  });

  it('the Prisma enum agrees, and keeps every earlier value', () => {
    expect(Object.values(PublishAttemptOutcome).sort()).toEqual(
      [
        'INDETERMINATE',
        'PERMANENT_FAILURE',
        'PREFLIGHT_REFUSED',
        'RETRYABLE_FAILURE',
        'SUCCEEDED',
      ].sort(),
    );
  });
});
