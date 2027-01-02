import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXPECTED_MIGRATIONS } from '../../packages/database/src/migration-manifest';

/**
 * D-568 — THE ROTATION LINK STAYS INSIDE ONE WORKSPACE (D-112).
 *
 * `ai_app_token.replacedById` pointed at its successor with a plain
 * single-column key; the platform-wide D-112 invariant
 * (tests/isolation/d112-platform-wide-invariant.test.ts) refuses that between
 * tenant-owned rows. This forward migration makes the key composite on
 * "workspaceId", exactly as reviewed and approved as sent (2026-10-19, D-568): one transaction, the unique
 * index the key needs, drop and re-add the key with `SET NULL ("replacedById")`,
 * and a proof. Nothing else changes.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NAME = '20261023091000_ai_app_token_replaced_scoped';
const sql = readFileSync(
  path.join(root, 'packages/database/prisma/migrations', NAME, 'migration.sql'),
  'utf8',
);
const statements = sql
  .split('\n')
  .map((line) => line.replace(/\s*--.*$/, ''))
  .join('\n')
  .replace(/DO \$\$[\s\S]*?END \$\$;/, () => 'DO $$ … $$;')
  .split(';')
  .map((statement) => statement.replace(/\s+/g, ' ').trim())
  .filter((statement) => statement.length > 0);

describe('D-568 · the AI apps token key, scoped to the workspace', () => {
  it('is exactly the statements reviewed and approved as sent (2026-10-19), in one transaction, ending in the proof', () => {
    expect(statements).toEqual([
      'BEGIN',
      `SET LOCAL lock_timeout = '5s'`,
      'CREATE UNIQUE INDEX "ai_app_token_workspaceId_id_key" ON "ai_app_token" ("workspaceId", "id")',
      'ALTER TABLE "ai_app_token" DROP CONSTRAINT "ai_app_token_replaced_fkey"',
      'ALTER TABLE "ai_app_token" ADD CONSTRAINT "ai_app_token_replaced_fkey" FOREIGN KEY ("workspaceId", "replacedById") REFERENCES "ai_app_token"("workspaceId", "id") ON DELETE SET NULL ("replacedById") ON UPDATE CASCADE',
      'DO $$ … $$',
      'COMMIT',
    ]);
  });

  it('proves the key is composite and RLS is still forced before committing', () => {
    expect(sql).toMatch(/array_length\(conkey, 1\) = 2/);
    expect(sql).toMatch(/relrowsecurity AND relforcerowsecurity/);
  });

  it('touches no row, policy or grant', () => {
    const upper = statements.join(' ').toUpperCase();
    for (const word of [
      'UPDATE "',
      'DELETE FROM',
      'INSERT ',
      'POLICY',
      'GRANT',
      'REVOKE',
      'DROP TABLE',
    ]) {
      expect(upper, word).not.toContain(word);
    }
  });

  it('comes directly after the AI apps migration, and only the D-573 platform ceiling follows', () => {
    expect(EXPECTED_MIGRATIONS.slice(-20)).toEqual([
      '20261023090000_ai_app_connections',
      NAME,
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
