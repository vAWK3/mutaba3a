-- MUT-574 phase 2 (ADR-622): an expense keeps its last allocation-number check, so a problem line ("Doesn't match:
-- amount", "Couldn't check") shows on lists and to the accountant without asking the Tax Authority again.
-- Additive: four columns, all null or empty on existing rows; the older revision never reads them. No number, VAT
-- number or amount is stored: only the outcome, the reason and the names of the fields that differ.
-- Rollback: ALTER TABLE "expenses" DROP CONSTRAINT "expenses_allocationCheck_check", DROP COLUMN "allocationCheckStatus", DROP COLUMN "allocationCheckReason", DROP COLUMN "allocationCheckFields", DROP COLUMN "allocationCheckedAt";

ALTER TABLE "expenses" ADD COLUMN "allocationCheckStatus" VARCHAR(16),
ADD COLUMN "allocationCheckReason" VARCHAR(16),
ADD COLUMN "allocationCheckFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "allocationCheckedAt" TIMESTAMP(3);

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_allocationCheck_check" CHECK (
  ("allocationCheckStatus" IS NULL AND "allocationCheckReason" IS NULL AND "allocationCheckedAt" IS NULL AND cardinality("allocationCheckFields") = 0)
  OR ("allocationCheckStatus" IN ('checked', 'mismatch', 'couldnt_check') AND "allocationCheckedAt" IS NOT NULL
      AND ("allocationCheckReason" IS NULL OR "allocationCheckStatus" = 'couldnt_check')
      AND (cardinality("allocationCheckFields") = 0 OR "allocationCheckStatus" = 'mismatch')
      AND "allocationCheckFields" <@ ARRAY['issuer', 'amount', 'vat', 'date']::TEXT[])
);
