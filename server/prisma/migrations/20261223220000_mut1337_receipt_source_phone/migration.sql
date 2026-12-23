-- MUT-1337: a receipt the phone started is stored with source PHONE. The check from MUT-1073 allowed UPLOAD and EMAIL
-- only, so every phone upload was refused. Widening only: every row already there passes.
-- Rollback: UPDATE "expense_receipts" SET "source" = 'UPLOAD' WHERE "source" = 'PHONE'; then the check as it was.
ALTER TABLE "expense_receipts" DROP CONSTRAINT "expense_receipts_source_check";
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_source_check" CHECK ("source" IN ('UPLOAD', 'EMAIL', 'PHONE'));
