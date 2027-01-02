-- MUT-2890: a supplier's country. Adds one nullable column: no backfill, no default, no table rewrite.
-- To go back: ALTER TABLE "vendors" DROP COLUMN "country"; (after the API that reads it has no traffic).
ALTER TABLE "vendors" ADD COLUMN "country" VARCHAR(2);
