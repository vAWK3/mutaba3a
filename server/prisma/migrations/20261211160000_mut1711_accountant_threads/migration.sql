-- MUT-1711 (MUT-1427 S1, epic MUT-1403, ADR-508): accountant-client conversations are thread kinds on the support
-- thread model. Expand step only: every existing support row reads exactly as before (kind defaults to `support`, and the
-- desk's queries filter on it). The data moves in the next migration (..._backfill).
--
--   support_threads    + kind, counterpartyUserId, subjectType, subjectId, parentThreadId; replyBy nullable with CHECKs
--   support_messages   + authorName, sendId; authorKind += accountant; kind += card (reserved for MUT-1426)
--   support_thread_reads (new): per-person seen state for the non-support kinds (co-owners each have their own unread)
--   accountant_message_mutes + blockedAt; source += BLOCK
--   accountant_message_deliveries: + recipientUserId (filled from the message's reader), + legacyMessageId; the key becomes
--     (messageId, recipientUserId, channel) because one thread message reaches every owner of a profile; the foreign key to
--     accountant_messages is dropped (messageId names the thread message once backfilled). The foreign key to
--     support_messages comes with the contract step (MUT-1715), when accountant_messages goes.
--
-- Rollback (before MUT-1715): DELETE FROM "support_threads" WHERE "kind" <> 'support'; DROP TABLE "support_thread_reads";
--   restore the deliveries' messageId from legacyMessageId (UPDATE ... SET "messageId" = "legacyMessageId" WHERE
--   "legacyMessageId" IS NOT NULL; DELETE the rows with none), drop the two delivery columns and restore the old key and
--   foreign key; drop the new support columns, CHECKs and indexes, and SET NOT NULL on replyBy. Enum values stay.

-- CreateEnum
CREATE TYPE "SupportThreadKind" AS ENUM ('support', 'accountant', 'document_inquiry', 'access_request');

-- AlterEnum
ALTER TYPE "SupportAuthorKind" ADD VALUE 'accountant';

-- AlterEnum
ALTER TYPE "SupportMessageKind" ADD VALUE 'card';

-- Deliveries: name the reader on each row, then re-key.
ALTER TABLE "accountant_message_deliveries" DROP CONSTRAINT "accountant_message_deliveries_messageId_fkey";
ALTER TABLE "accountant_message_deliveries" ADD COLUMN "legacyMessageId" UUID, ADD COLUMN "recipientUserId" UUID;
UPDATE "accountant_message_deliveries" d
SET "recipientUserId" = m."recipientUserId", "legacyMessageId" = m."id"
FROM "accountant_messages" m
WHERE m."id" = d."messageId";
-- The old foreign key made a row without its message impossible; none is left behind.
DELETE FROM "accountant_message_deliveries" WHERE "recipientUserId" IS NULL;
ALTER TABLE "accountant_message_deliveries" ALTER COLUMN "recipientUserId" SET NOT NULL;
ALTER TABLE "accountant_message_deliveries" DROP CONSTRAINT "accountant_message_deliveries_pkey",
ADD CONSTRAINT "accountant_message_deliveries_pkey" PRIMARY KEY ("messageId", "recipientUserId", "channel");

-- AlterTable
ALTER TABLE "accountant_message_mutes" ADD COLUMN "blockedAt" TIMESTAMP(3);
ALTER TABLE "accountant_message_mutes" DROP CONSTRAINT "accountant_message_mutes_source_check",
ADD CONSTRAINT "accountant_message_mutes_source_check" CHECK ("source" IN ('SETTINGS', 'EMAIL', 'BLOCK'));

-- AlterTable
ALTER TABLE "support_threads" ADD COLUMN     "counterpartyUserId" UUID,
ADD COLUMN     "kind" "SupportThreadKind" NOT NULL DEFAULT 'support',
ADD COLUMN     "parentThreadId" UUID,
ADD COLUMN     "subjectId" UUID,
ADD COLUMN     "subjectType" VARCHAR(24),
ALTER COLUMN "replyBy" DROP NOT NULL;

-- A support thread keeps its promise; a conversation has none, belongs to a profile and to no one person.
ALTER TABLE "support_threads"
ADD CONSTRAINT "support_threads_reply_by_kind_check" CHECK (("kind" = 'support') = ("replyBy" IS NOT NULL)),
ADD CONSTRAINT "support_threads_profile_kind_check" CHECK ("kind" = 'support' OR "organizationId" IS NOT NULL),
ADD CONSTRAINT "support_threads_person_kind_check" CHECK ("kind" = 'support' OR "userId" IS NULL);

-- AlterTable
ALTER TABLE "support_messages" ADD COLUMN     "authorName" VARCHAR(120),
ADD COLUMN     "sendId" UUID;

-- CreateTable
CREATE TABLE "support_thread_reads" (
    "threadId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_thread_reads_pkey" PRIMARY KEY ("threadId","userId")
);

-- CreateIndex
CREATE INDEX "support_thread_reads_userId_idx" ON "support_thread_reads"("userId");

-- CreateIndex
CREATE INDEX "accountant_message_deliveries_recipientUserId_channel_statu_idx" ON "accountant_message_deliveries"("recipientUserId", "channel", "status");

-- CreateIndex
CREATE INDEX "accountant_message_deliveries_legacyMessageId_idx" ON "accountant_message_deliveries"("legacyMessageId");

-- CreateIndex
CREATE INDEX "support_threads_organizationId_kind_lastMessageAt_idx" ON "support_threads"("organizationId", "kind", "lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "support_threads_counterpartyUserId_kind_lastMessageAt_idx" ON "support_threads"("counterpartyUserId", "kind", "lastMessageAt" DESC);

-- One conversation per accountant and client profile (a partial index Prisma cannot declare).
CREATE UNIQUE INDEX "support_threads_one_accountant_pair" ON "support_threads"("organizationId", "counterpartyUserId") WHERE "kind" = 'accountant';

-- CreateIndex
CREATE INDEX "support_messages_sendId_idx" ON "support_messages"("sendId");

-- AddForeignKey
ALTER TABLE "accountant_message_deliveries" ADD CONSTRAINT "accountant_message_deliveries_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_threads" ADD CONSTRAINT "support_threads_counterpartyUserId_fkey" FOREIGN KEY ("counterpartyUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_threads" ADD CONSTRAINT "support_threads_parentThreadId_fkey" FOREIGN KEY ("parentThreadId") REFERENCES "support_threads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_sendId_fkey" FOREIGN KEY ("sendId") REFERENCES "accountant_message_sends"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_thread_reads" ADD CONSTRAINT "support_thread_reads_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "support_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_thread_reads" ADD CONSTRAINT "support_thread_reads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
