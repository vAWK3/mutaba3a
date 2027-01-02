-- MUT-2898: digests of what was saved from Team, so a newer value there is not deleted unsaved. Never a value.
-- Additive: one nullable column. Safe to run twice.
-- Rollback: ALTER TABLE "team_details_carries" DROP COLUMN "supplied";
ALTER TABLE "team_details_carries" ADD COLUMN IF NOT EXISTS "supplied" JSONB;
