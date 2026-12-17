-- MUT-2176 (ADR-643, epic MUT-2175): papers from outside MTB3A linked to an issued document. Additive: four nullable
-- columns on "attachments" (metadata-only, no rewrite, no backfill), one foreign key and one index. Issued documents are
-- never deleted, so the key restricts. Existing rows keep NULL in every column and read as before.
ALTER TABLE "attachments" ADD COLUMN IF NOT EXISTS "issuedDocumentId" UUID;
ALTER TABLE "attachments" ADD COLUMN IF NOT EXISTS "paperKind" VARCHAR(20);
ALTER TABLE "attachments" ADD COLUMN IF NOT EXISTS "linkedAt" TIMESTAMP(3);
ALTER TABLE "attachments" ADD COLUMN IF NOT EXISTS "linkedByUserId" UUID;

ALTER TABLE "attachments" ADD CONSTRAINT "attachments_issuedDocumentId_fkey" FOREIGN KEY ("issuedDocumentId") REFERENCES "issued_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "attachments_organizationId_issuedDocumentId_linkedAt_idx" ON "attachments" ("organizationId", "issuedDocumentId", "linkedAt");
