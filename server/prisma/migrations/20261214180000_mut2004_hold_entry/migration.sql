-- MUT-2004 (ADR-560 amendment, ADR-566): a held issue knows the entry it was for, so the documents-due list, Issue all, the
-- issue drawer and the accountant's desk find it again. Additive: three nullable columns (holds written before keep null)
-- and one index; the older revision never reads them.
-- Rollback: DROP INDEX "allocation_holds_organizationId_entryId_idx"; ALTER TABLE "allocation_holds" DROP COLUMN "entryKind", DROP COLUMN "entryId", DROP COLUMN "shareOf";

ALTER TABLE "allocation_holds" ADD COLUMN "entryKind" VARCHAR(16),
ADD COLUMN "entryId" UUID,
ADD COLUMN "shareOf" UUID;

CREATE INDEX "allocation_holds_organizationId_entryId_idx" ON "allocation_holds"("organizationId", "entryId");
