-- MUT-1421 (epic MUT-1402): what kind of document a scanned receipt is. Additive: two nullable columns, no backfill (old rows
-- stay null = not read); an old revision (rolling deploy) neither reads nor writes them.
--
-- "documentKind"       RECEIPT | BILL | TAX_INVOICE | TAX_INVOICE_RECEIPT | CARD_SLIP | OTHER (closed in code); NULL = not read
-- "documentKindSource" READER | PERSON; a PERSON value is never overwritten by a read
--
-- Rollback: DROP the two columns.

ALTER TABLE "expense_receipts" ADD COLUMN IF NOT EXISTS "documentKind" VARCHAR(20);
ALTER TABLE "expense_receipts" ADD COLUMN IF NOT EXISTS "documentKindSource" VARCHAR(8);

ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_document_kind_check"
  CHECK ("documentKind" IS NULL OR "documentKind" IN ('RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'OTHER'));
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_document_kind_source_check"
  CHECK (("documentKind" IS NULL AND "documentKindSource" IS NULL) OR ("documentKind" IS NOT NULL AND "documentKindSource" IN ('READER', 'PERSON')));
