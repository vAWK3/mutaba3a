-- MUT-507 (epic MUT-1294, ADR-448): the invoice inbox. Copies of invoices a business issued in its own POS/ERP wait in
-- "income_invoices" as To review until a person approves them into income. Additive: one new table, two columns with a
-- default or nullable on "external_invoices", and indexes; old code ignores them. Nothing writes them until
-- INVOICE_INBOX is on.
-- "external_invoices"."part" lets a daily total keep every original behind one entry, so the one-live-per-entry index
-- now covers part = false only (amends ADR-267 decision 1). Every existing row is part = false, so the narrowed index
-- holds exactly the rows the old one did.
-- Rollback: DROP TABLE "income_invoices"; DROP INDEX "external_invoices_number_live_idx"; DROP INDEX
-- "customers_organizationId_taxId_idx"; recreate "external_invoices_one_live_per_entry" WHERE "removedAt" IS NULL
-- (only while no two live part rows share an entry); then drop the columns "part" and "docType".

-- AlterTable
ALTER TABLE "external_invoices" ADD COLUMN     "docType" VARCHAR(16),
ADD COLUMN     "part" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "income_invoices" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "attachmentId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mimeType" VARCHAR(64) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "uploadBatchId" UUID,
    "source" VARCHAR(8) NOT NULL DEFAULT 'UPLOAD',
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING_UPLOAD',
    "uploadedByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "scanStatus" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "objectGeneration" TEXT,
    "scanAttempts" INTEGER NOT NULL DEFAULT 0,
    "scanLeaseUntil" TIMESTAMP(3),
    "scanQueuedAt" TIMESTAMP(3),
    "scannedAt" TIMESTAMP(3),
    "scanEngine" VARCHAR(80),
    "readStatus" VARCHAR(8) NOT NULL DEFAULT 'NONE',
    "readAttempts" INTEGER NOT NULL DEFAULT 0,
    "readLeaseUntil" TIMESTAMP(3),
    "readRequestedAt" TIMESTAMP(3),
    "readFirstClaimedAt" TIMESTAMP(3),
    "readFailReason" VARCHAR(40),
    "readerVersion" VARCHAR(40),
    "read" JSONB,
    "aiReadStatus" VARCHAR(8) NOT NULL DEFAULT 'NONE',
    "aiReadAttempts" INTEGER NOT NULL DEFAULT 0,
    "aiReadLeaseUntil" TIMESTAMP(3),
    "aiReadRequestedAt" TIMESTAMP(3),
    "aiReadFailReason" VARCHAR(40),
    "docType" VARCHAR(16),
    "billToYou" BOOLEAN NOT NULL DEFAULT false,
    "edited" JSONB,
    "suggestion" JSONB,
    "outcome" JSONB,
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" UUID,
    "discardedAt" TIMESTAMP(3),
    "purgeAfter" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "income_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "income_invoices_attachmentId_key" ON "income_invoices"("attachmentId");

-- CreateIndex
CREATE INDEX "income_invoices_organizationId_status_createdAt_idx" ON "income_invoices"("organizationId", "status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "income_invoices_organizationId_contentSha256_idx" ON "income_invoices"("organizationId", "contentSha256");

-- CreateIndex
CREATE INDEX "income_invoices_scanStatus_scanQueuedAt_idx" ON "income_invoices"("scanStatus", "scanQueuedAt");

-- CreateIndex
CREATE INDEX "income_invoices_status_createdAt_idx" ON "income_invoices"("status", "createdAt");

-- CreateIndex
CREATE INDEX "customers_organizationId_taxId_idx" ON "customers"("organizationId", "taxId");

-- AddForeignKey
ALTER TABLE "income_invoices" ADD CONSTRAINT "income_invoices_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_invoices" ADD CONSTRAINT "income_invoices_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_invoices" ADD CONSTRAINT "income_invoices_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- The read sweep's work: PENDING items whose lease is free (Prisma can't express a partial index).
CREATE INDEX "income_invoices_read_pending_idx" ON "income_invoices"("readStatus", "readLeaseUntil") WHERE "readStatus" = 'PENDING';

-- One live, whole (not part) invoice per entry; a daily total's part rows sit beside each other.
DROP INDEX "external_invoices_one_live_per_entry";
CREATE UNIQUE INDEX "external_invoices_one_live_per_entry" ON "external_invoices"("organizationId", "entryKind", "entryId") WHERE "removedAt" IS NULL AND "part" = false;

-- The inbox's duplicate check: a live link with the same document number on the profile.
CREATE INDEX "external_invoices_number_live_idx" ON "external_invoices"("organizationId", "number") WHERE "removedAt" IS NULL;
