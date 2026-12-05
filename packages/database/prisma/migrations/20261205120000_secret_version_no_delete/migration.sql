-- F-110 — A SECRET VERSION IS NEVER DELETED (owner, 2026-12-05; the strict reading).
--
-- Rotating a secret creates a new version and retires the old one; revoking
-- marks it REVOKED. Nothing in the product deletes a version, but until now the
-- database allowed it: the platform role held DELETE on both secret tables and
-- deleting a secret_record cascaded to its versions. A deleted ACTIVE version
-- leaves the secret with no value, and every provider using it fails until a new
-- key is saved. Audit history is a separate, append-only table and was never at
-- risk.
--
-- After this migration:
--   * the platform role (the API, the worker, the Control Center) cannot delete
--     a secret_record or a secret_version at all;
--   * a trigger refuses every secret_version delete, for every role, unless the
--     same transaction has set app.secret_purge = 'on';
--   * so a secret_record with any version cannot be deleted either (its cascade
--     hits the trigger); revoke it instead. A record that never received a value
--     can still be removed by the table owner;
--   * no policy changes: both tables keep their single platform-only policy
--     (the D-29 gate). Test cleanup purges as the table owner, which inside one
--     transaction lifts FORCE ROW LEVEL SECURITY, turns the switch on, deletes,
--     and restores FORCE before it commits (tests/support/secret-fixtures.ts).
--
-- Forward-only.

REVOKE DELETE ON "secret_version" FROM brandspace_platform;
REVOKE DELETE ON "secret_record"  FROM brandspace_platform;

CREATE OR REPLACE FUNCTION app.reject_secret_version_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF coalesce(current_setting('app.secret_purge', true), '') <> 'on' THEN
    RAISE EXCEPTION 'secret_version rows are never deleted; revoke the secret instead'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER secret_version_no_delete
  BEFORE DELETE ON "secret_version"
  FOR EACH ROW EXECUTE FUNCTION app.reject_secret_version_delete();

-- Proof.
DO $$ BEGIN
  IF has_table_privilege('brandspace_platform', 'secret_version', 'DELETE')
     OR has_table_privilege('brandspace_platform', 'secret_record', 'DELETE') THEN
    RAISE EXCEPTION 'F-110: the platform role still holds DELETE on a secret table';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgname = 'secret_version_no_delete'
                    AND tgrelid = '"secret_version"'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'F-110: the delete guard on secret_version is missing';
  END IF;
END $$;
