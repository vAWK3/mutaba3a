-- MUT-1804: the check on "trigger" gains ON_FILING (one run when a receipt is filed to To review alone), which the code has
-- written since BOOKS_RECONCILE_ENABLED and Postgres refused, so that run never started. No new column, no backfill: no row
-- can hold the value yet. The table is small (tens of rows).
--
-- Rollback: first DELETE FROM "books_check_runs" WHERE "trigger" = 'ON_FILING', then re-add MUT-1060's constraint.

ALTER TABLE "books_check_runs" DROP CONSTRAINT IF EXISTS "books_check_runs_trigger_check";
ALTER TABLE "books_check_runs" ADD CONSTRAINT "books_check_runs_trigger_check" CHECK ("trigger" IN ('BATCH', 'ON_DEMAND', 'MONTH_CLOSE', 'ON_FILING'));
