-- MUT-1563 (epic MUT-1561, ADR-747): document inquiries, a question about one record on the support thread model.
-- Additive: every existing thread and message reads exactly as before.
--
--   support_threads    + closedByUserId, reasons, subjectLabel (closedAt is there already); one open inquiry per record
--   support_messages   + reasons (the ones that message added), answerCode, filedReceiptId
--
-- Rollback: DELETE FROM "support_threads" WHERE "kind" = 'document_inquiry'; drop the index, the CHECK and the columns.

-- AlterTable
ALTER TABLE "support_threads" ADD COLUMN "closedByUserId" UUID,
ADD COLUMN "reasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "subjectLabel" JSONB;

-- AlterTable
ALTER TABLE "support_messages" ADD COLUMN "answerCode" VARCHAR(24),
ADD COLUMN "filedReceiptId" UUID,
ADD COLUMN "reasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- An inquiry is always about a record. NOT VALID: rows from before this ticket (none in production) are not re-read.
ALTER TABLE "support_threads" ADD CONSTRAINT "support_threads_inquiry_subject_check" CHECK ("kind" <> 'document_inquiry' OR ("subjectType" IS NOT NULL AND "subjectId" IS NOT NULL)) NOT VALID;

-- One open inquiry per record (ADR-747 d3); also the lookup of a page of records' open inquiries.
CREATE UNIQUE INDEX "support_threads_open_inquiry_key" ON "support_threads"("organizationId", "subjectType", "subjectId") WHERE "kind" = 'document_inquiry' AND "closedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "support_threads" ADD CONSTRAINT "support_threads_closedByUserId_fkey" FOREIGN KEY ("closedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
