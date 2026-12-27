-- My Space, stage 2 (D-629): a person's own projects, their links, and habits.
-- Approved by the owner on 2026-12-27 for local test and CI databases; staging
-- and production each need the owner's own go-ahead.
--
-- FORWARD-ONLY and ADDITIVE: four new tables, and one new, empty column on
-- personal_item. Nothing existing is renamed, dropped or rewritten, so the
-- previous release keeps working on it. Every new table follows personal_item
-- (D-628): readable and writable only by its owner, in one workspace; no
-- platform policy and no platform grant.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Projects -----------------------------------------------------------------
CREATE TABLE "personal_project" (
  "id"          UUID           NOT NULL,
  "workspaceId" UUID           NOT NULL,
  "ownerUserId" UUID           NOT NULL,
  -- CUSTOMER CONTENT, private to the owner.
  "name"        TEXT           NOT NULL,
  "goal"        TEXT           NOT NULL DEFAULT '',
  -- The day the person typed, with no zone, as personal_item."localDate".
  "goalDate"    DATE,
  -- A name, never a colour value: the page maps it to a design token.
  "colour"      TEXT           NOT NULL DEFAULT 'purple',
  "createdAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "personal_project_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "personal_project_workspace_fkey" FOREIGN KEY ("workspaceId")
    REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_project_owner_fkey" FOREIGN KEY ("ownerUserId")
    REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_project_name_length"
    CHECK ("name" ~ '\S' AND char_length("name") <= 120),
  CONSTRAINT "personal_project_goal_length" CHECK (char_length("goal") <= 500),
  CONSTRAINT "personal_project_colour_known"
    CHECK ("colour" IN ('purple', 'yellow', 'blue', 'green', 'red', 'grey'))
);
-- What a task and a link point at: the project AND its workspace AND its owner.
CREATE UNIQUE INDEX "personal_project_workspaceId_ownerUserId_id_key"
  ON "personal_project" ("workspaceId", "ownerUserId", "id");
CREATE INDEX "personal_project_ownerUserId_idx" ON "personal_project" ("ownerUserId");

-- 2. A project's links --------------------------------------------------------
CREATE TABLE "personal_project_link" (
  "id"          UUID           NOT NULL,
  "workspaceId" UUID           NOT NULL,
  "ownerUserId" UUID           NOT NULL,
  "projectId"   UUID           NOT NULL,
  -- CUSTOMER CONTENT, private to the owner. No name = the address is shown.
  "name"        TEXT           NOT NULL DEFAULT '',
  "url"         TEXT           NOT NULL,
  -- The person's own order. Ties are possible and harmless: "id" breaks them.
  "position"    INTEGER        NOT NULL,
  "createdAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "personal_project_link_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "personal_project_link_workspace_fkey" FOREIGN KEY ("workspaceId")
    REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_project_link_owner_fkey" FOREIGN KEY ("ownerUserId")
    REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- Only the same person's project, in the same workspace. Links go with it.
  CONSTRAINT "personal_project_link_project_fkey"
    FOREIGN KEY ("workspaceId", "ownerUserId", "projectId")
    REFERENCES "personal_project"("workspaceId", "ownerUserId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT "personal_project_link_name_length" CHECK (char_length("name") <= 120),
  -- http and https only: "javascript:", "data:" and the rest are refused here too.
  CONSTRAINT "personal_project_link_url_web"
    CHECK ("url" ~* '^https?://[^\s/?#]\S*$' AND char_length("url") <= 2048),
  CONSTRAINT "personal_project_link_position_range" CHECK ("position" >= 0)
);
CREATE INDEX "personal_project_link_order_idx"
  ON "personal_project_link" ("workspaceId", "ownerUserId", "projectId", "position");
CREATE INDEX "personal_project_link_ownerUserId_idx"
  ON "personal_project_link" ("ownerUserId");

-- 3. A task's project ---------------------------------------------------------
-- Null for every row there is, and for every row the previous release writes.
ALTER TABLE "personal_item"
  ADD COLUMN "projectId" UUID,
  -- An event never has a project.
  ADD CONSTRAINT "personal_item_project_task_only"
    CHECK ("projectId" IS NULL OR "kind" = 'TASK'),
  -- The database itself refuses another person's project, or one in another
  -- workspace. Deleting a project clears ONLY "projectId": the task keeps its
  -- workspace and its owner.
  ADD CONSTRAINT "personal_item_project_fkey"
    FOREIGN KEY ("workspaceId", "ownerUserId", "projectId")
    REFERENCES "personal_project"("workspaceId", "ownerUserId", "id")
    ON DELETE SET NULL ("projectId") ON UPDATE NO ACTION;
CREATE INDEX "personal_item_project_idx"
  ON "personal_item" ("workspaceId", "ownerUserId", "projectId");

-- 4. Habits -------------------------------------------------------------------
CREATE TABLE "personal_habit" (
  "id"          UUID           NOT NULL,
  "workspaceId" UUID           NOT NULL,
  "ownerUserId" UUID           NOT NULL,
  -- CUSTOMER CONTENT, private to the owner.
  "name"        TEXT           NOT NULL,
  "createdAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "personal_habit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "personal_habit_workspace_fkey" FOREIGN KEY ("workspaceId")
    REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_habit_owner_fkey" FOREIGN KEY ("ownerUserId")
    REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_habit_name_length"
    CHECK ("name" ~ '\S' AND char_length("name") <= 120)
);
CREATE UNIQUE INDEX "personal_habit_workspaceId_ownerUserId_id_key"
  ON "personal_habit" ("workspaceId", "ownerUserId", "id");
CREATE INDEX "personal_habit_ownerUserId_idx" ON "personal_habit" ("ownerUserId");

-- One row is one day the habit was done; unmarking the day deletes it. The key
-- starts with the workspace and the person, so one day can be marked only once
-- and nobody can meet another person's row.
CREATE TABLE "personal_habit_day" (
  "workspaceId" UUID           NOT NULL,
  "ownerUserId" UUID           NOT NULL,
  "habitId"     UUID           NOT NULL,
  -- The person's own calendar day, with no zone.
  "localDate"   DATE           NOT NULL,
  "createdAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "personal_habit_day_pkey"
    PRIMARY KEY ("workspaceId", "ownerUserId", "habitId", "localDate"),
  CONSTRAINT "personal_habit_day_workspace_fkey" FOREIGN KEY ("workspaceId")
    REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_habit_day_owner_fkey" FOREIGN KEY ("ownerUserId")
    REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_habit_day_habit_fkey"
    FOREIGN KEY ("workspaceId", "ownerUserId", "habitId")
    REFERENCES "personal_habit"("workspaceId", "ownerUserId", "id")
    ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "personal_habit_day_ownerUserId_idx" ON "personal_habit_day" ("ownerUserId");

-- 5. Privacy, the same on all four --------------------------------------------
ALTER TABLE "personal_project" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_project" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "personal_project_link" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_project_link" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "personal_habit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_habit" FORCE  ROW LEVEL SECURITY;
ALTER TABLE "personal_habit_day" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_habit_day" FORCE  ROW LEVEL SECURITY;

CREATE POLICY personal_owner ON "personal_project" TO brandspace_app
  USING ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id())
  WITH CHECK ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id());
CREATE POLICY personal_owner ON "personal_project_link" TO brandspace_app
  USING ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id())
  WITH CHECK ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id());
CREATE POLICY personal_owner ON "personal_habit" TO brandspace_app
  USING ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id())
  WITH CHECK ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id());
CREATE POLICY personal_owner ON "personal_habit_day" TO brandspace_app
  USING ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id())
  WITH CHECK ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON "personal_project" TO brandspace_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "personal_project_link" TO brandspace_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "personal_habit" TO brandspace_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "personal_habit_day" TO brandspace_app;
-- The schema's default privileges give the platform role every new table.
REVOKE ALL ON "personal_project" FROM brandspace_platform;
REVOKE ALL ON "personal_project_link" FROM brandspace_platform;
REVOKE ALL ON "personal_habit" FROM brandspace_platform;
REVOKE ALL ON "personal_habit_day" FROM brandspace_platform;

-- 6. Proof --------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['personal_item', 'personal_project', 'personal_project_link',
                           'personal_habit', 'personal_habit_day'] LOOP
    IF NOT (SELECT relrowsecurity AND relforcerowsecurity
              FROM pg_class WHERE oid = to_regclass(format('public.%I', t))) THEN
      RAISE EXCEPTION '% must have RLS enabled and forced', t;
    END IF;
    IF (SELECT array_agg(policyname::text) FROM pg_policies
         WHERE schemaname = 'public' AND tablename = t)
       IS DISTINCT FROM ARRAY['personal_owner'] THEN
      RAISE EXCEPTION '% must carry the personal_owner policy and no other', t;
    END IF;
    IF has_table_privilege('brandspace_platform', format('public.%I', t),
         'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
      RAISE EXCEPTION 'brandspace_platform must have no privilege on %', t;
    END IF;
  END LOOP;
  -- Deleting a project clears the task's project and nothing else.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'projectId'
     WHERE c.conname = 'personal_item_project_fkey'
       AND c.conrelid = 'public.personal_item'::regclass
       AND c.confdeltype = 'n' AND cardinality(c.conkey) = 3
       AND c.confdelsetcols = ARRAY[a.attnum]) THEN
    RAISE EXCEPTION 'deleting a project must clear only "projectId"';
  END IF;
END $$;

COMMIT;
