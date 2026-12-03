-- MUT-614 (epic MUT-601): the accountant's ask for missing receipts: how many times they asked on this period (at most 2) and how
-- many receipts the last ask names. Existing rows: 0 asks, no count (a MORE_NEEDED row from before reads as one ask in the apps).
-- Additive.

-- AlterTable
ALTER TABLE "vat_period_records" ADD COLUMN     "askedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "missingCount" INTEGER;
