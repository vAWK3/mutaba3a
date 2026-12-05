-- MUT-1094 (epic MUT-1055, ADR-422): a receipt the books check deleted keeps its file for 30 days (Undo). Additive: one
-- nullable column and a partial index; old code ignores both.
-- Rollback: DROP INDEX "expense_receipts_purgeAfter_idx"; ALTER TABLE "expense_receipts" DROP COLUMN "purgeAfter";

-- AlterTable
ALTER TABLE "expense_receipts" ADD COLUMN "purgeAfter" TIMESTAMP(3);

-- The daily prune's scan: only rows waiting for their file to go.
CREATE INDEX "expense_receipts_purgeAfter_idx" ON "expense_receipts"("purgeAfter") WHERE "purgeAfter" IS NOT NULL;
