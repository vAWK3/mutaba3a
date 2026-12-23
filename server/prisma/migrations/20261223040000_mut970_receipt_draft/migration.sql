-- MUT-970: additive, nullable.
ALTER TABLE "expense_receipts" ADD COLUMN "draft" JSONB;
