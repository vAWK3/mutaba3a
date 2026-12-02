-- MUT-85 (ADR-372): when one transfer pays several Owed entries, each entry's share gets its own document, linked to the
-- payment. shareReceivableId names the Owed whose share a document covers; null on every other document. Additive and
-- nullable: old code ignores it. The partial unique index keeps one document per share.
-- Rollback: DROP INDEX "issued_documents_one_per_share"; ALTER TABLE "issued_documents" DROP COLUMN "shareReceivableId";

-- AlterTable
ALTER TABLE "issued_documents" ADD COLUMN "shareReceivableId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "issued_documents_one_per_share" ON "issued_documents"("organizationId", "paymentId", "shareReceivableId") WHERE "shareReceivableId" IS NOT NULL;
