-- MUT-725 (epic MUT-713, ADR-513 d4): the matter (project) an issued document is for, so a Malafat firm's documents are
-- listed by matter (MUT-1739). Additive: one nullable column (catalog-only, no rewrite, no backfill; the immutability
-- trigger refuses only UPDATE and DELETE) and one index. No foreign key, like "creditId": issued documents are
-- insert-only and are kept 7 years, longer than anything they name. Documents issued before it read null.
ALTER TABLE "issued_documents" ADD COLUMN IF NOT EXISTS "projectId" UUID;
CREATE INDEX IF NOT EXISTS "issued_documents_organizationId_projectId_issuedAt_idx" ON "issued_documents"("organizationId", "projectId", "issuedAt");
