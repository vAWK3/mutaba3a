-- MUT-981 (epic MUT-977): accountant messages: sends, the messages clients read, their per-channel deliveries, and mutes.
-- Additive: four new tables, and plan_limit_changes.field widened from 24 to 40 characters (a metadata-only change in
-- Postgres) for the new limit `accountantMessagesPerMonth`. The usage meter ACCT_MESSAGES and kind ACCOUNTANT_MESSAGE
-- need no change: closed vocabularies in code. Old code ignores all of it.
-- Rollback: DROP TABLE "accountant_message_deliveries"; DROP TABLE "accountant_messages"; DROP TABLE "accountant_message_sends";
--           DROP TABLE "accountant_message_mutes"; (leave plan_limit_changes.field at 40: shrinking it could fail on stored rows)

-- AlterTable
ALTER TABLE "plan_limit_changes" ALTER COLUMN "field" TYPE VARCHAR(40);

-- CreateTable
CREATE TABLE "accountant_message_sends" (
    "id" UUID NOT NULL,
    "accountantUserId" UUID NOT NULL,
    "templateId" UUID,
    "templateVersion" INTEGER,
    "bodies" JSONB NOT NULL,
    "filter" JSONB NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "failedReason" VARCHAR(32),
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "whatsapp" BOOLEAN NOT NULL DEFAULT false,
    "recipientProfileIds" UUID[],
    "recipientCount" INTEGER NOT NULL,
    "idempotencyKeyDigest" VARCHAR(64) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "materializedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "accountant_message_sends_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "accountant_message_sends_status_check" CHECK ("status" IN ('SCHEDULED', 'SENDING', 'SENT', 'CANCELLED', 'FAILED')),
    CONSTRAINT "accountant_message_sends_count_check" CHECK ("recipientCount" >= 0)
);

-- CreateTable
CREATE TABLE "accountant_messages" (
    "id" UUID NOT NULL,
    "sendId" UUID,
    "organizationId" UUID NOT NULL,
    "recipientUserId" UUID NOT NULL,
    "accountantUserId" UUID,
    "accountantName" VARCHAR(120) NOT NULL,
    "locale" VARCHAR(5) NOT NULL,
    "body" VARCHAR(1200) NOT NULL,
    "missingVars" TEXT[],
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accountant_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "accountant_messages_locale_check" CHECK ("locale" IN ('ar', 'en', 'he'))
);

-- CreateTable
CREATE TABLE "accountant_message_deliveries" (
    "messageId" UUID NOT NULL,
    "channel" VARCHAR(10) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "reason" VARCHAR(32),
    "notBefore" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "providerRef" VARCHAR(128),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accountant_message_deliveries_pkey" PRIMARY KEY ("messageId", "channel"),
    CONSTRAINT "accountant_message_deliveries_channel_check" CHECK ("channel" IN ('APP', 'PUSH', 'EMAIL', 'WHATSAPP')),
    CONSTRAINT "accountant_message_deliveries_status_check" CHECK ("status" IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED'))
);

-- CreateTable
CREATE TABLE "accountant_message_mutes" (
    "recipientUserId" UUID NOT NULL,
    "accountantUserId" UUID NOT NULL,
    "source" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accountant_message_mutes_pkey" PRIMARY KEY ("recipientUserId", "accountantUserId"),
    CONSTRAINT "accountant_message_mutes_source_check" CHECK ("source" IN ('SETTINGS', 'EMAIL'))
);

-- CreateIndex
CREATE UNIQUE INDEX "accountant_message_sends_idempotencyKeyDigest_key" ON "accountant_message_sends"("idempotencyKeyDigest");
CREATE INDEX "accountant_message_sends_status_scheduledFor_idx" ON "accountant_message_sends"("status", "scheduledFor");
CREATE INDEX "accountant_message_sends_accountantUserId_createdAt_idx" ON "accountant_message_sends"("accountantUserId", "createdAt");
CREATE UNIQUE INDEX "accountant_messages_sendId_organizationId_recipientUserId_key" ON "accountant_messages"("sendId", "organizationId", "recipientUserId");
CREATE INDEX "accountant_messages_recipientUserId_createdAt_idx" ON "accountant_messages"("recipientUserId", "createdAt");
CREATE INDEX "accountant_messages_accountantUserId_organizationId_createdAt_idx" ON "accountant_messages"("accountantUserId", "organizationId", "createdAt");
CREATE INDEX "accountant_message_deliveries_status_notBefore_idx" ON "accountant_message_deliveries"("status", "notBefore");

-- AddForeignKey
ALTER TABLE "accountant_message_sends" ADD CONSTRAINT "accountant_message_sends_accountantUserId_fkey" FOREIGN KEY ("accountantUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accountant_messages" ADD CONSTRAINT "accountant_messages_sendId_fkey" FOREIGN KEY ("sendId") REFERENCES "accountant_message_sends"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "accountant_messages" ADD CONSTRAINT "accountant_messages_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accountant_messages" ADD CONSTRAINT "accountant_messages_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accountant_messages" ADD CONSTRAINT "accountant_messages_accountantUserId_fkey" FOREIGN KEY ("accountantUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "accountant_message_deliveries" ADD CONSTRAINT "accountant_message_deliveries_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "accountant_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accountant_message_mutes" ADD CONSTRAINT "accountant_message_mutes_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accountant_message_mutes" ADD CONSTRAINT "accountant_message_mutes_accountantUserId_fkey" FOREIGN KEY ("accountantUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
