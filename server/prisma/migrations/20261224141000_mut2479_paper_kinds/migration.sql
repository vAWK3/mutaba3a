-- MUT-2479 (MUT-2177, ADR-643): the check on "documentKind" gains DELIVERY_NOTE and ORDER, which the code has written since
-- API 0.37.0 and Postgres refused (23514). No new column, no backfill: no row can hold either value yet.
--
-- Rollback: first set the rows back (UPDATE "expense_receipts" SET "documentKind" = NULL, "documentKindSource" = NULL
-- WHERE "documentKind" IN ('DELIVERY_NOTE', 'ORDER')), then re-add MUT-1799's constraint.

ALTER TABLE "expense_receipts" DROP CONSTRAINT IF EXISTS "expense_receipts_document_kind_check";
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_document_kind_check"
  CHECK ("documentKind" IS NULL OR "documentKind" IN ('RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'CREDIT_NOTE', 'DELIVERY_NOTE', 'ORDER', 'OTHER'));
