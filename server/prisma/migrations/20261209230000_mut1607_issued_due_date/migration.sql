-- MUT-1607 (epic MUT-566, plan mut-1580-1578): the due date a tax invoice or payment request printed, kept on the
-- document. Additive: one nullable column (metadata-only, no rewrite, no backfill; the immutability trigger only
-- refuses UPDATE and DELETE). Documents issued before it read null and the suggestion falls back to their Owed.
ALTER TABLE "issued_documents" ADD COLUMN IF NOT EXISTS "dueDate" VARCHAR(10);
