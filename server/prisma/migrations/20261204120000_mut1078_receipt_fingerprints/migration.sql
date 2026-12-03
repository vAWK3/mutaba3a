-- MUT-1078 (epic MUT-1067): the layout fingerprint on a receipt. Additive: two nullable columns and an index.
-- Rollback: DROP INDEX "expense_receipts_organizationId_fingerprintDomain_layoutHash_idx"; ALTER TABLE "expense_receipts" DROP COLUMN "fingerprintDomain", DROP COLUMN "layoutHash";

ALTER TABLE "expense_receipts" ADD COLUMN "fingerprintDomain" VARCHAR(120),
ADD COLUMN "layoutHash" CHAR(64);

CREATE INDEX "expense_receipts_organizationId_fingerprintDomain_layoutHash_idx" ON "expense_receipts"("organizationId", "fingerprintDomain", "layoutHash");
