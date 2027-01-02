-- PR 4 (D-635) — the Brand kit and Generate. SQL approved by the owner on
-- 2027-01-02 ("SQL approved for local and CI databases"; staging applies it
-- when the PR is merged).
--
-- SCHEMA ONLY, ADDITIVE. Nothing is backfilled: every existing brand has every
-- photo style on and no image rules, and every existing image job keeps NULL
-- in the new columns. No RLS change: "brand" and "creative_generation_job"
-- keep their tenant_isolation / platform_access policies (FORCE RLS), which
-- cover every column of the row.
--
-- ROLLBACK: a previous release ignores the new columns.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Brand kit: the photo styles this brand turned OFF (a new style starts on).
ALTER TABLE "brand" ADD COLUMN "photoStylesOff" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE "brand" ADD CONSTRAINT "brand_photoStylesOff_valid" CHECK (
  cardinality("photoStylesOff") <= 30
  AND array_position("photoStylesOff", NULL) IS NULL
  AND array_to_string("photoStylesOff", ',') ~ '^([a-z0-9-]{1,40}(,[a-z0-9-]{1,40})*)?$');

-- 2. Brand kit: the image rules sent with every image (at most 10).
ALTER TABLE "brand" ADD COLUMN "imageRules" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE "brand" ADD CONSTRAINT "brand_imageRules_valid" CHECK (
  cardinality("imageRules") <= 10
  AND array_position("imageRules", NULL) IS NULL
  AND array_position("imageRules", '') IS NULL
  AND char_length(array_to_string("imageRules", '')) <= 2000);

ALTER TABLE "creative_generation_job"
  -- 3. What was chosen in Generate. Empty for images asked for elsewhere.
  ADD COLUMN "mode"      TEXT,
  ADD COLUMN "product"   TEXT,
  ADD COLUMN "styleKey"  TEXT,
  ADD COLUMN "layoutKey" TEXT,
  ADD COLUMN "badge"     TEXT,
  -- 4. The 1, 2 or 4 images of one press share this, so they show as one group.
  ADD COLUMN "batchId"   UUID,
  -- 5. What was measured while the logo and headline were placed.
  ADD COLUMN "brandCheck" JSONB,
  -- 6. Credits given back when an image was charged and then lost.
  ADD COLUMN "refundState"          TEXT,
  ADD COLUMN "creditsRefundedMilli" BIGINT,
  ADD CONSTRAINT "creative_generation_job_mode_known" CHECK (
    "mode" IS NULL OR "mode" IN ('product', 'offer', 'words')),
  ADD CONSTRAINT "creative_generation_job_product_length" CHECK (
    "product" IS NULL OR char_length("product") BETWEEN 1 AND 120),
  ADD CONSTRAINT "creative_generation_job_style_shape" CHECK (
    "styleKey" IS NULL OR "styleKey" ~ '^[a-z0-9-]{1,40}$'),
  ADD CONSTRAINT "creative_generation_job_layout_shape" CHECK (
    "layoutKey" IS NULL OR "layoutKey" ~ '^[a-z0-9-]{1,40}$'),
  ADD CONSTRAINT "creative_generation_job_badge_length" CHECK (
    "badge" IS NULL OR char_length("badge") BETWEEN 1 AND 24),
  ADD CONSTRAINT "creative_generation_job_brandCheck_object" CHECK (
    "brandCheck" IS NULL OR jsonb_typeof("brandCheck") = 'object'),
  -- Only a failed image is refunded; "DONE" always says how much.
  ADD CONSTRAINT "creative_generation_job_refund_valid" CHECK (
    ("refundState" IS NULL OR ("refundState" IN ('DUE', 'DONE') AND "status" = 'FAILED'))
    AND ("creditsRefundedMilli" IS NOT NULL) = ("refundState" IS NOT DISTINCT FROM 'DONE')
    AND ("creditsRefundedMilli" IS NULL OR "creditsRefundedMilli" >= 0));

-- 7. Finds refunds still owed, so one interrupted by a restart is finished.
CREATE INDEX "creative_generation_job_refund_due_idx"
  ON "creative_generation_job" ("completedAt") WHERE "refundState" = 'DUE';

COMMIT;
