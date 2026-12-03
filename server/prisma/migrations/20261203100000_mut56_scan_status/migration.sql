-- MUT-56 (epic MUT-25): the malware scan state of every stored file, apart from `status`, append-only.
-- Additive: one enum, seven columns on each of two tables, one index each. Old code ignores them (rolling deploy safe).
-- Every live row starts PENDING; while ATTACHMENT_SCAN is on a row is not downloadable until the sweep has scanned it (the backfill). Off, the column is ignored.
-- Rollback: DROP INDEX ...; ALTER TABLE ... DROP COLUMN ...; DROP TYPE "ScanStatus";

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('PENDING', 'CLEAN', 'INFECTED', 'FAILED');

-- AlterTable
ALTER TABLE "attachments"
    ADD COLUMN "scanStatus" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "objectGeneration" TEXT,
    ADD COLUMN "scanAttempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "scanLeaseUntil" TIMESTAMP(3),
    ADD COLUMN "scanQueuedAt" TIMESTAMP(3),
    ADD COLUMN "scannedAt" TIMESTAMP(3),
    ADD COLUMN "scanEngine" VARCHAR(80);

ALTER TABLE "expense_receipts"
    ADD COLUMN "scanStatus" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "objectGeneration" TEXT,
    ADD COLUMN "scanAttempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "scanLeaseUntil" TIMESTAMP(3),
    ADD COLUMN "scanQueuedAt" TIMESTAMP(3),
    ADD COLUMN "scannedAt" TIMESTAMP(3),
    ADD COLUMN "scanEngine" VARCHAR(80);

-- Backfill: the scan clock (scanQueuedAt) stays NULL and starts at a row's first claim, so enabling ATTACHMENT_SCAN weeks after this
-- migration does not find every row "too old" (age is never measured from createdAt). A deleted row is terminal and left out of the report.
UPDATE "attachments" SET "scanStatus" = 'FAILED' WHERE "deletedAt" IS NOT NULL;
UPDATE "expense_receipts" SET "scanStatus" = 'FAILED' WHERE "deletedAt" IS NOT NULL;

-- CreateIndex
CREATE INDEX "attachments_scanStatus_scanQueuedAt_idx" ON "attachments"("scanStatus", "scanQueuedAt");
CREATE INDEX "expense_receipts_scanStatus_scanQueuedAt_idx" ON "expense_receipts"("scanStatus", "scanQueuedAt");
