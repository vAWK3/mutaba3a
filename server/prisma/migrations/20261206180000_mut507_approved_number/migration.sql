-- MUT-507 review (epic MUT-1294, ADR-448 decision 18): the number an inbox item was approved with. A credit note writes
-- no link, so a later approval of the same credit note number is found by (organizationId, approvedNumber). Additive:
-- one nullable column and its index; old code never reads them.
-- Rollback: DROP INDEX "income_invoices_organizationId_approvedNumber_idx"; ALTER TABLE "income_invoices" DROP COLUMN "approvedNumber";

ALTER TABLE "income_invoices" ADD COLUMN "approvedNumber" VARCHAR(64);

CREATE INDEX "income_invoices_organizationId_approvedNumber_idx" ON "income_invoices"("organizationId", "approvedNumber");
