-- MUT-2136 (ADR-647, epic MUT-1402): category groups and icons, and whether the person reviewed their categories.
-- Additive: three nullable columns (metadata-only, no rewrite, no backfill). Existing categories keep NULL and resolve
-- their group from the preset entry their name is, else Other; existing profiles read as not reviewed.
ALTER TABLE "expense_categories" ADD COLUMN IF NOT EXISTS "groupKey" VARCHAR(20);
ALTER TABLE "expense_categories" ADD COLUMN IF NOT EXISTS "iconKey" VARCHAR(40);
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "categoriesReviewedAt" TIMESTAMP(3);
