-- MUT-1599 (epic MUT-1586): internal notes on issued documents. Additive, no backfill, safe on live data. No foreign keys
-- (kept with the issued documents; the retention sweep deletes them with their document). Rollback:
-- DROP TABLE "issued_document_notes";

CREATE TABLE "issued_document_notes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "createdByUserId" UUID,
    "requestKey" VARCHAR(128) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "issued_document_notes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "issued_document_notes_documentId_requestKey_key" ON "issued_document_notes"("documentId", "requestKey");
CREATE INDEX "issued_document_notes_organizationId_documentId_createdAt_idx" ON "issued_document_notes"("organizationId", "documentId", "createdAt");
