-- MUT-2898: the details MTB3A refused, so Team is not told to delete them. Names and digests only, never a value.
-- Additive: one nullable column. Safe to run twice.
-- Rollback: ALTER TABLE "team_details_carries" DROP COLUMN "refused";
ALTER TABLE "team_details_carries" ADD COLUMN IF NOT EXISTS "refused" JSONB;
