-- MUT-1240 (epic MUT-1238, ADR-470): the support desk. Additive: seven enums, five tables and one nullable users column;
-- nothing existing changes and old code ignores them. The person-facing routes stay dark behind SUPPORT_DESK_ENABLED
-- (default false). Threads cascade with the account and the profile (the existing purge path); a signed-out ask
-- (requesterEmail, no user) stays until the retention sweep (MUT-1374).
-- Rollback: DROP TABLE "support_messages", "support_threads", "support_saved_replies", "support_settings", "support_thread_views";
--   ALTER TABLE "users" DROP COLUMN "supportName"; DROP TYPE the seven "Support*" enums.

-- CreateEnum
CREATE TYPE "SupportCategory" AS ENUM ('signin', 'money', 'tax_authority', 'security', 'how_to', 'billing', 'idea', 'other');

-- CreateEnum
CREATE TYPE "SupportPriority" AS ENUM ('P1', 'P2', 'P3');

-- CreateEnum
CREATE TYPE "SupportStatus" AS ENUM ('open', 'waiting_on_person', 'closed');

-- CreateEnum
CREATE TYPE "SupportOutcome" AS ENUM ('product_fix', 'guide', 'answer');

-- CreateEnum
CREATE TYPE "SupportChannel" AS ENUM ('web', 'ios', 'android', 'email');

-- CreateEnum
CREATE TYPE "SupportAuthorKind" AS ENUM ('person', 'staff', 'system');

-- CreateEnum
CREATE TYPE "SupportMessageKind" AS ENUM ('message', 'reply', 'note');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "supportName" VARCHAR(80);

-- CreateTable
CREATE TABLE "support_threads" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "organizationId" UUID,
    "requesterEmail" VARCHAR(254),
    "locale" VARCHAR(5) NOT NULL DEFAULT 'ar',
    "category" "SupportCategory" NOT NULL,
    "priority" "SupportPriority" NOT NULL,
    "status" "SupportStatus" NOT NULL DEFAULT 'open',
    "outcome" "SupportOutcome",
    "ownerId" UUID,
    "channel" "SupportChannel" NOT NULL,
    "context" JSONB,
    "replyBy" TIMESTAMP(3) NOT NULL,
    "firstReplyAt" TIMESTAMP(3),
    "lastMessageAt" TIMESTAMP(3) NOT NULL,
    "personSeenAt" TIMESTAMP(3),
    "nudgedAt" TIMESTAMP(3),
    "lateNudgedAt" TIMESTAMP(3),
    "replyTokenHash" VARCHAR(64),
    "incidentLink" VARCHAR(300),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_messages" (
    "id" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "authorKind" "SupportAuthorKind" NOT NULL,
    "authorUserId" UUID,
    "kind" "SupportMessageKind" NOT NULL,
    "body" TEXT NOT NULL,
    "draftUsed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_thread_views" (
    "threadId" UUID NOT NULL,
    "operatorUserId" UUID NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_thread_views_pkey" PRIMARY KEY ("threadId","operatorUserId")
);

-- CreateTable
CREATE TABLE "support_saved_replies" (
    "id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "body" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_saved_replies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "timezone" VARCHAR(64) NOT NULL,
    "workingDays" INTEGER[],
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "holidays" TEXT[],
    "replyName" VARCHAR(16) NOT NULL,
    "retentionMonths" INTEGER NOT NULL,
    "screenshotRetentionMonths" INTEGER NOT NULL DEFAULT 12,
    "hourlyCostMinor" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "support_threads_replyTokenHash_key" ON "support_threads"("replyTokenHash");

-- CreateIndex
CREATE INDEX "support_threads_status_replyBy_idx" ON "support_threads"("status", "replyBy");

-- CreateIndex
CREATE INDEX "support_threads_ownerId_status_idx" ON "support_threads"("ownerId", "status");

-- CreateIndex
CREATE INDEX "support_threads_userId_lastMessageAt_idx" ON "support_threads"("userId", "lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "support_messages_threadId_createdAt_idx" ON "support_messages"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "support_thread_views_operatorUserId_idx" ON "support_thread_views"("operatorUserId");

-- AddForeignKey
ALTER TABLE "support_threads" ADD CONSTRAINT "support_threads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_threads" ADD CONSTRAINT "support_threads_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_threads" ADD CONSTRAINT "support_threads_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "support_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_thread_views" ADD CONSTRAINT "support_thread_views_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "support_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_thread_views" ADD CONSTRAINT "support_thread_views_operatorUserId_fkey" FOREIGN KEY ("operatorUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

