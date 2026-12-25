-- My Space, stage 1 (D-628): a person's own tasks and events, and their page
-- layout. Approved by the owner on 2026-12-25 for local test and CI databases;
-- staging and production each need the owner's own go-ahead.
--
-- FORWARD-ONLY and ADDITIVE: two new tables. No existing table, row, policy or
-- grant changes. Both follow personal_note (D-609): readable and writable only
-- by their owner, in one workspace; no platform policy and no platform grant.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Tasks and events ---------------------------------------------------------
CREATE TABLE "personal_item" (
  "id"              UUID           NOT NULL,
  "workspaceId"     UUID           NOT NULL,
  "ownerUserId"     UUID           NOT NULL,
  "kind"            TEXT           NOT NULL,
  -- CUSTOMER CONTENT, private to the owner.
  "title"           TEXT           NOT NULL,
  -- The date and time the person typed, with no zone: 09:00 stays 09:00
  -- wherever they are. No date = "Later"; a date with no time = any time.
  "localDate"       DATE,
  "startMinute"     INTEGER,
  "durationMinutes" INTEGER,
  "important"       BOOLEAN        NOT NULL DEFAULT false,
  "doneAt"          TIMESTAMPTZ(6),
  "createdAt"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "personal_item_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "personal_item_workspace_fkey" FOREIGN KEY ("workspaceId")
    REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- The person's items go with the person.
  CONSTRAINT "personal_item_owner_fkey" FOREIGN KEY ("ownerUserId")
    REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_item_kind_known" CHECK ("kind" IN ('TASK', 'EVENT')),
  CONSTRAINT "personal_item_title_length"
    -- At least one visible character: tabs and line breaks alone are refused.
    CHECK ("title" ~ '\S' AND char_length("title") <= 200),
  CONSTRAINT "personal_item_start_range"
    CHECK ("startMinute" IS NULL OR "startMinute" BETWEEN 0 AND 1439),
  CONSTRAINT "personal_item_time_needs_date"
    CHECK ("startMinute" IS NULL OR "localDate" IS NOT NULL),
  -- An event has a date; its length exists exactly when it has a time.
  CONSTRAINT "personal_item_event_shape" CHECK (
    "kind" <> 'EVENT' OR (
      "localDate" IS NOT NULL
      AND ("durationMinutes" IS NULL) = ("startMinute" IS NULL)
      AND "important" = false AND "doneAt" IS NULL)),
  CONSTRAINT "personal_item_task_shape"
    CHECK ("kind" <> 'TASK' OR "durationMinutes" IS NULL),
  CONSTRAINT "personal_item_duration_range"
    CHECK ("durationMinutes" IS NULL OR "durationMinutes" BETWEEN 5 AND 1440)
);
-- One day of the timeline, and the checklist's dated tasks.
CREATE INDEX "personal_item_owner_day_idx"
  ON "personal_item" ("workspaceId", "ownerUserId", "localDate", "startMinute");
CREATE INDEX "personal_item_ownerUserId_idx" ON "personal_item" ("ownerUserId");

ALTER TABLE "personal_item" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_item" FORCE  ROW LEVEL SECURITY;

CREATE POLICY personal_owner ON "personal_item" TO brandspace_app
  USING ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id())
  WITH CHECK ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON "personal_item" TO brandspace_app;
-- The schema's default privileges give the platform role every new table.
REVOKE ALL ON "personal_item" FROM brandspace_platform;

-- 2. The page's layout --------------------------------------------------------
-- One row per person per workspace: which widgets are shown, and where, at each
-- of the three widths. Ids, numbers and flags only; the service validates it.
CREATE TABLE "personal_space_layout" (
  "id"          UUID           NOT NULL,
  "workspaceId" UUID           NOT NULL,
  "ownerUserId" UUID           NOT NULL,
  "layout"      JSONB          NOT NULL,
  "createdAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "personal_space_layout_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "personal_space_layout_workspace_fkey" FOREIGN KEY ("workspaceId")
    REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_space_layout_owner_fkey" FOREIGN KEY ("ownerUserId")
    REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "personal_space_layout_shape" CHECK (
    jsonb_typeof("layout") = 'object' AND octet_length("layout"::text) <= 16384)
);
CREATE UNIQUE INDEX "personal_space_layout_workspaceId_ownerUserId_key"
  ON "personal_space_layout" ("workspaceId", "ownerUserId");
CREATE INDEX "personal_space_layout_ownerUserId_idx"
  ON "personal_space_layout" ("ownerUserId");

ALTER TABLE "personal_space_layout" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "personal_space_layout" FORCE  ROW LEVEL SECURITY;

CREATE POLICY personal_owner ON "personal_space_layout" TO brandspace_app
  USING ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id())
  WITH CHECK ("workspaceId" = app.current_workspace_id() AND "ownerUserId" = app.current_user_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON "personal_space_layout" TO brandspace_app;
REVOKE ALL ON "personal_space_layout" FROM brandspace_platform;

-- 3. Proof --------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['personal_item', 'personal_space_layout'] LOOP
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
END $$;

COMMIT;
