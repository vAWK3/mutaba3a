-- MUT-1245 (S6, epic MUT-1238, ADR-498): escalate a support thread to a call. Additive: two enums, `support_calls`
-- (cascades with its thread; the offering operator and the offer message are SET NULL) and the desk's calls a quarter per
-- plan in `support_settings.callAllowance` (data, never a plan limit). Old revisions of a rolling deploy name neither.

-- CreateEnum
CREATE TYPE "SupportCallKind" AS ENUM ('online', 'callback', 'onsite');

-- CreateEnum
CREATE TYPE "SupportCallStatus" AS ENUM ('offered', 'booked', 'held', 'no_show', 'cancelled');

-- AlterTable
ALTER TABLE "support_settings" ADD COLUMN     "callAllowance" JSONB NOT NULL DEFAULT '{"starter":0,"solo":null,"business":1,"firm":4}';

-- CreateTable
CREATE TABLE "support_calls" (
    "id" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "messageId" UUID,
    "kind" "SupportCallKind" NOT NULL,
    "status" "SupportCallStatus" NOT NULL DEFAULT 'offered',
    "link" VARCHAR(500),
    "slots" TIMESTAMP(3)[],
    "pickedAt" TIMESTAMP(3),
    "slotAt" TIMESTAMP(3),
    "phone" VARCHAR(20),
    "quoteMinor" INTEGER,
    "quoteCurrency" VARCHAR(3),
    "outcomeNote" TEXT,
    "exception" BOOLEAN NOT NULL DEFAULT false,
    "offeredByUserId" UUID,
    "remindedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "support_calls_messageId_key" ON "support_calls"("messageId");

-- CreateIndex
CREATE INDEX "support_calls_threadId_createdAt_idx" ON "support_calls"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "support_calls_status_slotAt_idx" ON "support_calls"("status", "slotAt");

-- AddForeignKey
ALTER TABLE "support_calls" ADD CONSTRAINT "support_calls_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "support_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_calls" ADD CONSTRAINT "support_calls_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "support_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_calls" ADD CONSTRAINT "support_calls_offeredByUserId_fkey" FOREIGN KEY ("offeredByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

