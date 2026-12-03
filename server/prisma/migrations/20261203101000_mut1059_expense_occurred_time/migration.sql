-- MUT-1059 (epic MUT-1055): the time a receipt printed, kept on the expense it was approved into. Additive: one nullable
-- column and a CHECK on its shape (NULL passes). A revision from before it neither reads nor writes the column.
-- Rollback: ALTER TABLE "expenses" DROP CONSTRAINT "expenses_occurred_time_hhmm"; ALTER TABLE "expenses" DROP COLUMN "occurredTime";

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "occurredTime" VARCHAR(5);

-- AddConstraint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_occurred_time_hhmm" CHECK ("occurredTime" IS NULL OR "occurredTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
