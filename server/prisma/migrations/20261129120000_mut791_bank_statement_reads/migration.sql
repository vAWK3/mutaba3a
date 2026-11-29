-- MUT-791: bank and card statements read into transactions. Additive: a new table nothing reads until
-- BANK_STATEMENTS is on, so old and new code run together.
-- Rollback: DROP TABLE "bank_statement_reads";

-- CreateTable
CREATE TABLE "bank_statement_reads" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "uploadedByUserId" UUID,
    "storageKey" TEXT,
    "fileSha256" CHAR(64) NOT NULL,
    "mimeType" VARCHAR(64) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "failReason" VARCHAR(32),
    "pagesTotal" INTEGER,
    "pagesDone" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "firstClaimedAt" TIMESTAMP(3),
    "windows" JSONB NOT NULL DEFAULT '[]',
    "result" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_statement_reads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bank_statement_reads_organizationId_fileSha256_idx" ON "bank_statement_reads"("organizationId", "fileSha256");

-- CreateIndex
CREATE INDEX "bank_statement_reads_status_leaseUntil_idx" ON "bank_statement_reads"("status", "leaseUntil");

-- CreateIndex
CREATE INDEX "bank_statement_reads_expiresAt_idx" ON "bank_statement_reads"("expiresAt");

-- AddForeignKey
ALTER TABLE "bank_statement_reads" ADD CONSTRAINT "bank_statement_reads_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_reads" ADD CONSTRAINT "bank_statement_reads_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
