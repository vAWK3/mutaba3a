-- MUT-1009 (epic MUT-1006): the AI fallback's read of a receipt, a second phase after the OCR read, with its own
-- state, lease, attempts and fail-reason code, and the totals re-check's amounts (no receipt text). Additive only: every
-- existing row reads as NONE, 0 attempts, no lease, no re-check, so old and new code run together.
-- Rollback: DROP INDEX "expense_receipts_ai_read_pending_idx";
--   ALTER TABLE "expense_receipts" DROP COLUMN "aiReadStatus", DROP COLUMN "aiReadAttempts", DROP COLUMN "aiReadLeaseUntil",
--   DROP COLUMN "aiReadRequestedAt", DROP COLUMN "aiReadFailReason", DROP COLUMN "aiRecheck";

-- AlterTable
ALTER TABLE "expense_receipts" ADD COLUMN     "aiReadAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "aiReadFailReason" VARCHAR(40),
ADD COLUMN     "aiReadLeaseUntil" TIMESTAMP(3),
ADD COLUMN     "aiReadRequestedAt" TIMESTAMP(3),
ADD COLUMN     "aiReadStatus" "ReceiptReadStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "aiRecheck" JSONB;

-- The AI sweep's scan, as the OCR read's (MUT-441): only the few PENDING rows are indexed.
CREATE INDEX "expense_receipts_ai_read_pending_idx" ON "expense_receipts"("aiReadStatus", "aiReadLeaseUntil") WHERE "aiReadStatus" = 'PENDING';
