-- MUT-1297 (epic MUT-1294, ADR-458): invoice copies by email. Additive: two new tables and three nullable columns on
-- income_invoices (no backfill; old code never reads them).
-- Rollback: DROP TABLE "invoice_copy_emails"; DROP TABLE "invoice_copy_addresses";
--           ALTER TABLE "income_invoices" DROP COLUMN "copyEmailId", DROP COLUMN "readNumber", DROP COLUMN "discardReason";

-- A Business profile's address for invoice copies. REPLACED rows stay, so a local part is never issued twice.
CREATE TABLE "invoice_copy_addresses" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "localPart" VARCHAR(32) NOT NULL,
    "status" VARCHAR(8) NOT NULL,
    "ownerUserId" UUID,
    "replacedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoice_copy_addresses_pkey" PRIMARY KEY ("id")
);

-- One email to a copies address that got past the door. Kept 30 days.
CREATE TABLE "invoice_copy_emails" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "addressId" UUID NOT NULL,
    "messageIdHash" CHAR(64) NOT NULL,
    "dedupeKey" CHAR(64),
    "subjectKey" VARCHAR(80) NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "subject" VARCHAR(80),
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "ignoredCount" INTEGER NOT NULL DEFAULT 0,
    "rawStorageKey" TEXT,
    "heldUntil" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoice_copy_emails_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "income_invoices" ADD COLUMN "copyEmailId" UUID,
ADD COLUMN "readNumber" VARCHAR(64),
ADD COLUMN "discardReason" VARCHAR(16);

CREATE UNIQUE INDEX "invoice_copy_addresses_localPart_key" ON "invoice_copy_addresses"("localPart");
CREATE INDEX "invoice_copy_addresses_organizationId_idx" ON "invoice_copy_addresses"("organizationId");
-- One live (ON or OFF) address per profile; Prisma can't express a partial index (as external_invoices' one-live index).
CREATE UNIQUE INDEX "invoice_copy_addresses_one_live" ON "invoice_copy_addresses"("organizationId") WHERE "status" <> 'REPLACED';

CREATE UNIQUE INDEX "invoice_copy_emails_one_message_per_address" ON "invoice_copy_emails"("addressId", "dedupeKey");
CREATE INDEX "invoice_copy_emails_organizationId_receivedAt_idx" ON "invoice_copy_emails"("organizationId", "receivedAt" DESC);
CREATE INDEX "invoice_copy_emails_addressId_receivedAt_idx" ON "invoice_copy_emails"("addressId", "receivedAt");
CREATE INDEX "invoice_copy_emails_outcome_heldUntil_idx" ON "invoice_copy_emails"("outcome", "heldUntil");
CREATE INDEX "invoice_copy_emails_subjectKey_outcome_idx" ON "invoice_copy_emails"("subjectKey", "outcome");

CREATE INDEX "income_invoices_copyEmailId_idx" ON "income_invoices"("copyEmailId");
CREATE INDEX "income_invoices_organizationId_readNumber_idx" ON "income_invoices"("organizationId", "readNumber");

ALTER TABLE "invoice_copy_addresses" ADD CONSTRAINT "invoice_copy_addresses_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invoice_copy_addresses" ADD CONSTRAINT "invoice_copy_addresses_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "invoice_copy_emails" ADD CONSTRAINT "invoice_copy_emails_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invoice_copy_emails" ADD CONSTRAINT "invoice_copy_emails_addressId_fkey" FOREIGN KEY ("addressId") REFERENCES "invoice_copy_addresses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "income_invoices" ADD CONSTRAINT "income_invoices_copyEmailId_fkey" FOREIGN KEY ("copyEmailId") REFERENCES "invoice_copy_emails"("id") ON DELETE SET NULL ON UPDATE CASCADE;
