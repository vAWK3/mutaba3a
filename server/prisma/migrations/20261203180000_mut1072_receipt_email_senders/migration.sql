-- MUT-1072 (epic MUT-1067): receipts-by-email senders. Additive: one new table. Old code ignores it.
-- The plan-limit field emailReceiptsPerMonth and the usage meter EMAIL_RECEIPTS need no change here: both are closed
-- vocabularies in code (plan_limit_changes.field and usage_counters.meter are plain text).
-- Rollback: DROP TABLE "receipt_email_senders";

-- CreateTable
CREATE TABLE "receipt_email_senders" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "emailKey" VARCHAR(320) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "disabledReason" VARCHAR(16),
    "tokenDigest" VARCHAR(64),
    "tokenExpiresAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "isAccountEmail" BOOLEAN NOT NULL DEFAULT false,
    "locale" VARCHAR(5) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "receipt_email_senders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "receipt_email_senders_status_check" CHECK ("status" IN ('PENDING', 'VERIFIED', 'DISABLED')),
    CONSTRAINT "receipt_email_senders_disabled_reason_check" CHECK (("status" = 'DISABLED') = ("disabledReason" IS NOT NULL))
);

-- CreateIndex
CREATE UNIQUE INDEX "receipt_email_senders_tokenDigest_key" ON "receipt_email_senders"("tokenDigest");
CREATE INDEX "receipt_email_senders_userId_idx" ON "receipt_email_senders"("userId");
CREATE INDEX "receipt_email_senders_organizationId_idx" ON "receipt_email_senders"("organizationId");
CREATE INDEX "receipt_email_senders_emailKey_idx" ON "receipt_email_senders"("emailKey");

-- One address belongs to one account: a key is VERIFIED on at most one row, whichever account (plan D4, spike §9).
-- PENDING rows don't hold the key, so nobody can squat someone else's address by adding it and never confirming.
CREATE UNIQUE INDEX "receipt_email_senders_one_verified_key" ON "receipt_email_senders"("emailKey") WHERE "status" = 'VERIFIED';

-- An account lists an address once among its live senders.
CREATE UNIQUE INDEX "receipt_email_senders_one_live_per_account" ON "receipt_email_senders"("userId", "emailKey") WHERE "status" <> 'DISABLED';

-- AddForeignKey
ALTER TABLE "receipt_email_senders" ADD CONSTRAINT "receipt_email_senders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_email_senders" ADD CONSTRAINT "receipt_email_senders_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
