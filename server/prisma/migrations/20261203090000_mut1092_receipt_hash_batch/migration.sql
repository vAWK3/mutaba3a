-- MUT-1092 (epic MUT-1055): a receipt's content hash and its upload batch id. Additive: two nullable columns and two
-- indexes on expense_receipts. Old code ignores them. `contentSha256` is the column MUT-1067 plans too: whichever
-- migration lands second must drop that column's line (IF NOT EXISTS keeps a re-run safe).
-- Rollback: DROP INDEX "expense_receipts_organizationId_uploadBatchId_idx"; DROP INDEX "expense_receipts_organizationId_contentSha256_idx"; ALTER TABLE "expense_receipts" DROP COLUMN "uploadBatchId", DROP COLUMN "contentSha256";

-- AlterTable
ALTER TABLE "expense_receipts" ADD COLUMN IF NOT EXISTS "contentSha256" CHAR(64),
ADD COLUMN IF NOT EXISTS "uploadBatchId" UUID;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "expense_receipts_organizationId_contentSha256_idx" ON "expense_receipts"("organizationId", "contentSha256");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "expense_receipts_organizationId_uploadBatchId_idx" ON "expense_receipts"("organizationId", "uploadBatchId");
