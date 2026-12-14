-- MUT-1714 (epic MUT-1403, ADR-508 amendment): the file on a conversation message. Additive: one new table; the older
-- revision never reads it. One file per message (messageId unique, null until the message is sent).
-- Rollback: DROP TABLE "support_message_files";

CREATE TABLE "support_message_files" (
    "id" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "messageId" UUID,
    "uploadedByUserId" UUID,
    "filename" VARCHAR(200) NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "status" "AttachmentStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "scanStatus" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "objectGeneration" TEXT,
    "scanAttempts" INTEGER NOT NULL DEFAULT 0,
    "scanLeaseUntil" TIMESTAMP(3),
    "scanQueuedAt" TIMESTAMP(3),
    "scannedAt" TIMESTAMP(3),
    "scanEngine" VARCHAR(80),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "support_message_files_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "support_message_files_messageId_key" ON "support_message_files"("messageId");
CREATE INDEX "support_message_files_threadId_idx" ON "support_message_files"("threadId");
CREATE INDEX "support_message_files_status_createdAt_idx" ON "support_message_files"("status", "createdAt");
CREATE INDEX "support_message_files_scanStatus_scanQueuedAt_idx" ON "support_message_files"("scanStatus", "scanQueuedAt");

ALTER TABLE "support_message_files" ADD CONSTRAINT "support_message_files_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "support_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "support_message_files" ADD CONSTRAINT "support_message_files_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "support_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "support_message_files" ADD CONSTRAINT "support_message_files_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
