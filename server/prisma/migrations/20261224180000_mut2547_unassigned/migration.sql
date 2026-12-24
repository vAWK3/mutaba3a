-- MUT-2547 (ADR-762): when a person said they don't know this file. It stays To review (it counts nowhere) and shows in
-- Unassigned instead of Waiting for you. Additive: one nullable column on each table with no default (no table rewrite, no
-- row changed), and partial indexes over the marked rows only, empty when they are made.
ALTER TABLE "expense_receipts" ADD COLUMN "unknownAt" TIMESTAMP(3);
ALTER TABLE "income_invoices" ADD COLUMN "unknownAt" TIMESTAMP(3);
CREATE INDEX "expense_receipts_unknown_idx" ON "expense_receipts"("organizationId", "createdAt" DESC) WHERE "unknownAt" IS NOT NULL;
CREATE INDEX "income_invoices_unknown_idx" ON "income_invoices"("organizationId", "createdAt" DESC) WHERE "unknownAt" IS NOT NULL;
