-- 4b (D-627) — brand colour balance. SQL approved by the owner on 2026-12-05
-- ("SQL approved 4b").
--
-- SCHEMA ONLY, ADDITIVE. Nothing is backfilled; every existing row gets NULL.
-- No RLS change: "brand" and "creative_generation_job" keep their existing
-- tenant_isolation / platform_access policies (FORCE RLS), which cover every
-- column of the row.
--
-- WHAT IT HOLDS.
--   "brand"."colourBalance": the brand's own default split of its first three
--     palette colours (main / second / accent), in percent. NULL: the platform
--     default from the `content` configuration domain applies. The CHECK holds
--     the same rule as the application's schema: exactly the three keys, each
--     a multiple of 5 between 0 and 100, adding up to 100.
--   "creative_generation_job"."colourBalance": the split the person asked for
--     on this image (NULL: none was sent).
--   "creative_generation_job"."colourBalanceMeasured": the split measured on
--     the made image before the logo and headline are put on it (NULL: not
--     measured, or no coloured pixels). A measurement, not a choice, so it is
--     not constrained to multiples of 5.
--
-- ROLLBACK: a previous release ignores the three columns.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "brand" ADD COLUMN "colourBalance" JSONB;
ALTER TABLE "brand" ADD CONSTRAINT "brand_colourBalance_valid" CHECK (
  "colourBalance" IS NULL OR (
        jsonb_typeof("colourBalance") = 'object'
    -- All three keys present: a missing key would make the conditions below NULL,
    -- and a CHECK that is NULL passes (owner amendment, 2026-12-05).
    AND "colourBalance" ?& ARRAY['main', 'second', 'accent']
    AND ("colourBalance" - 'main' - 'second' - 'accent') = '{}'::jsonb
    AND jsonb_typeof("colourBalance"->'main')   = 'number'
    AND jsonb_typeof("colourBalance"->'second') = 'number'
    AND jsonb_typeof("colourBalance"->'accent') = 'number'
    AND ("colourBalance"->>'main')::numeric   BETWEEN 0 AND 100
    AND ("colourBalance"->>'second')::numeric BETWEEN 0 AND 100
    AND ("colourBalance"->>'accent')::numeric BETWEEN 0 AND 100
    AND ("colourBalance"->>'main')::numeric % 5 = 0
    AND ("colourBalance"->>'second')::numeric % 5 = 0
    AND ("colourBalance"->>'accent')::numeric % 5 = 0
    AND ("colourBalance"->>'main')::numeric + ("colourBalance"->>'second')::numeric
      + ("colourBalance"->>'accent')::numeric = 100));
ALTER TABLE "creative_generation_job"
  ADD COLUMN "colourBalance"         JSONB,
  ADD COLUMN "colourBalanceMeasured" JSONB;

COMMIT;
