-- My Space (D-632): pictures on a project, and reminders that repeat.
-- Approved by the owner on 2026-12-29 for local and CI databases; staging gets
-- it when the owner merges the pull request.
--
-- FORWARD-ONLY and ADDITIVE: one new table, and four new, empty columns on
-- personal_note_reminder. Nothing existing is renamed, dropped or rewritten, so
-- the previous release keeps working on it.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. A project's pictures -----------------------------------------------------
-- Only the link to a picture in Media: no file, name or address is copied.
CREATE TABLE "personal_project_picture" (
  "workspaceId" UUID           NOT NULL,
  "ownerUserId" UUID           NOT NULL,
  "projectId"   UUID           NOT NULL,
  "assetId"     UUID           NOT NULL,
  -- The person's own order. 0, 1 and 2 stand on the folder.
  "position"    INTEGER        NOT NULL,
  "createdAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- A picture is on a project once.
  CONSTRAINT "personal_project_picture_pkey"
    PRIMARY KEY ("workspaceId", "ownerUserId", "projectId", "assetId"),
  CONSTRAINT "personal_project_picture_workspace_fkey" FOREIGN KEY ("workspaceId")
    REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- The links go with the person's account.
  CONSTRAINT "personal_project_picture_owner_fkey" FOREIGN KEY ("ownerUserId")
    REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- Only the same person's project, in the same workspace.
  CONSTRAINT "personal_project_picture_project_fkey"
    FOREIGN KEY ("workspaceId", "ownerUserId", "projectId")
    REFERENCES "personal_project"("workspaceId", "ownerUserId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  -- Only a file of the same workspace. The link goes when the file's row goes.
  CONSTRAINT "personal_project_picture_asset_fkey"
    FOREIGN KEY ("workspaceId", "assetId")
    REFERENCES "asset"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  -- Twelve places, each used once: the database itself refuses a thirteenth.
  CONSTRAINT "personal_project_picture_position_range"
    CHECK ("position" BETWEEN 0 AND 11),
  -- Deferrable, so one statement can swap two pictures' places: the places are
  -- checked when the statement ends, not row by row.
  CONSTRAINT "personal_project_picture_position_key"
    UNIQUE ("workspaceId", "ownerUserId", "projectId", "position")
    DEFERRABLE INITIALLY IMMEDIATE
);
CREATE INDEX "personal_project_picture_ownerUserId_idx"
  ON "personal_project_picture" ("ownerUserId");
CREATE INDEX "personal_project_picture_asset_idx"
  ON "personal_project_picture" ("workspaceId", "assetId");

ALTER TABLE "personal_project_picture" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_project_picture" FORCE  ROW LEVEL SECURITY;
CREATE POLICY personal_owner ON "personal_project_picture" TO brandspace_app
  USING ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id())
  WITH CHECK ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON "personal_project_picture" TO brandspace_app;
-- The schema's default privileges give the platform role every new table.
REVOKE ALL ON "personal_project_picture" FROM brandspace_platform;

-- 2. Reminders that repeat ----------------------------------------------------
-- Null for every row there is, and for every row the previous release writes.
ALTER TABLE "personal_note_reminder"
  ADD COLUMN "repeat"       TEXT,
  -- The first date and time as the person typed them, with no zone. Every later
  -- time is worked out from these in "timeZone", never from the one before it:
  -- the 31st is the 28th in February and the 31st again in March, and 09:00
  -- stays 09:00 when the clocks change.
  ADD COLUMN "repeatDate"   DATE,
  ADD COLUMN "repeatMinute" INTEGER,
  -- The next time after the one in "remindAt". Snooze moves "remindAt" only.
  ADD COLUMN "nextAt"       TIMESTAMPTZ(6),
  ADD CONSTRAINT "personal_note_reminder_repeat_known"
    CHECK ("repeat" IN ('DAILY', 'WEEKLY', 'MONTHLY')),
  ADD CONSTRAINT "personal_note_reminder_repeat_minute_range"
    CHECK ("repeatMinute" BETWEEN 0 AND 1439),
  -- All four, or none.
  ADD CONSTRAINT "personal_note_reminder_repeat_whole"
    CHECK (num_nulls("repeat", "repeatDate", "repeatMinute", "nextAt") IN (0, 4));
-- The sweep: which repeating reminders have reached their next time.
CREATE INDEX "personal_note_reminder_next_idx"
  ON "personal_note_reminder" ("nextAt") WHERE "nextAt" IS NOT NULL;

-- 3. Proof --------------------------------------------------------------------
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class
           WHERE oid = 'public.personal_project_picture'::regclass) THEN
    RAISE EXCEPTION 'personal_project_picture must have RLS enabled and forced';
  END IF;
  IF (SELECT array_agg(policyname::text) FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'personal_project_picture')
     IS DISTINCT FROM ARRAY['personal_owner'] THEN
    RAISE EXCEPTION 'personal_project_picture must carry the personal_owner policy and no other';
  END IF;
  IF has_table_privilege('brandspace_platform', 'public.personal_project_picture',
       'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
    RAISE EXCEPTION 'brandspace_platform must have no privilege on personal_project_picture';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'personal_project_picture_position_key'
       AND conrelid = 'public.personal_project_picture'::regclass
       AND condeferrable AND NOT condeferred) THEN
    RAISE EXCEPTION 'personal_project_picture_position_key must be deferrable, initially immediate';
  END IF;
END $$;

COMMIT;
