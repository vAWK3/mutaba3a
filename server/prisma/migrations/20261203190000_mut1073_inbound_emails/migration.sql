-- MUT-1073 (epic MUT-1067, ADR-390): receipts by email, the intake. Additive: one new table and two columns on
-- expense_receipts (`contentSha256` is MUT-1092's, already added by 20261203090000). Old code ignores all of it.
-- `source` backfills to UPLOAD through its default (a constant default: no table rewrite on Postgres 11+).
-- Rollback: ALTER TABLE "expense_receipts" DROP COLUMN "inboundEmailId", DROP COLUMN "source"; DROP TABLE "inbound_emails";

-- CreateTable
CREATE TABLE "inbound_emails" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "senderId" UUID,
    "messageIdHash" CHAR(64) NOT NULL,
    "dedupeKey" CHAR(64),
    "subjectKey" VARCHAR(80) NOT NULL,
    "outcome" VARCHAR(20) NOT NULL,
    "mode" VARCHAR(6) NOT NULL,
    "subject" VARCHAR(80),
    "originalDate" TIMESTAMP(3),
    "receiptCount" INTEGER NOT NULL DEFAULT 0,
    "ignoredCount" INTEGER NOT NULL DEFAULT 0,
    "rawStorageKey" TEXT,
    "heldUntil" TIMESTAMP(3),
    "filedAt" TIMESTAMP(3),
    "shop" VARCHAR(40),
    "orderRefHash" CHAR(64),
    "gmailConfirmUrlEnc" TEXT,
    "expiresAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inbound_emails_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inbound_emails_outcome_check" CHECK ("outcome" IN ('RECEIVED', 'FILED', 'DUPLICATE', 'OVER_CAP', 'EXPIRED', 'NOT_A_PURCHASE', 'GMAIL_CONFIRMATION', 'NO_RECEIPT')),
    CONSTRAINT "inbound_emails_mode_check" CHECK ("mode" IN ('MANUAL', 'AUTO')),
    CONSTRAINT "inbound_emails_held_check" CHECK (("outcome" = 'OVER_CAP') = ("heldUntil" IS NOT NULL))
);

-- CreateIndex
CREATE INDEX "inbound_emails_userId_receivedAt_idx" ON "inbound_emails"("userId", "receivedAt");
CREATE INDEX "inbound_emails_organizationId_idx" ON "inbound_emails"("organizationId");
CREATE INDEX "inbound_emails_outcome_heldUntil_idx" ON "inbound_emails"("outcome", "heldUntil");
CREATE INDEX "inbound_emails_subjectKey_outcome_idx" ON "inbound_emails"("subjectKey", "outcome");

-- A provider retry (same Message-ID, same profile) files once; a DUPLICATE row has no dedupeKey and is never in the way.
CREATE UNIQUE INDEX "inbound_emails_one_message_per_profile" ON "inbound_emails"("organizationId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "inbound_emails" ADD CONSTRAINT "inbound_emails_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inbound_emails" ADD CONSTRAINT "inbound_emails_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "expense_receipts" ADD COLUMN "source" VARCHAR(8) NOT NULL DEFAULT 'UPLOAD',
ADD COLUMN "inboundEmailId" UUID;
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_source_check" CHECK ("source" IN ('UPLOAD', 'EMAIL'));

-- CreateIndex
CREATE INDEX "expense_receipts_inboundEmailId_idx" ON "expense_receipts"("inboundEmailId");

-- AddForeignKey
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_inboundEmailId_fkey" FOREIGN KEY ("inboundEmailId") REFERENCES "inbound_emails"("id") ON DELETE SET NULL ON UPDATE CASCADE;
