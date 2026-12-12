-- MUT-1799 (epic MUT-1402): a supplier's credit note is a document kind. Widens the closed set of "documentKind" by one
-- value, CREDIT_NOTE. No new column, no backfill: existing rows keep their kind (or none). An old revision (rolling deploy)
-- never writes the new value; a new one only writes it after this has run.
--
-- Rollback: first set the rows back (UPDATE "expense_receipts" SET "documentKind" = NULL, "documentKindSource" = NULL
-- WHERE "documentKind" = 'CREDIT_NOTE'), then re-add the previous constraint.

ALTER TABLE "expense_receipts" DROP CONSTRAINT IF EXISTS "expense_receipts_document_kind_check";
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_document_kind_check"
  CHECK ("documentKind" IS NULL OR "documentKind" IN ('RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'CREDIT_NOTE', 'OTHER'));
