-- MUT-924 (TD-351, ADR-552): the tax authority's clearance of an issued document, as a row of its own. Additive: one new
-- table (INSERT-only like every issuing table, no foreign keys, kept 7 years with its document, MUT-644) and a backfill
-- that derives Israel's clearance (IL_ALLOCATION) from each document's allocationNumber. `issued_documents.allocationNumber`
-- stays untouched and is still what readers use. The backfill is safe to re-run (ON CONFLICT DO NOTHING); post-roll runs
-- it again after every deploy, so a document the old revision issued meanwhile (or after a rollback) gets its row.
-- Rollback: DROP TABLE "issued_document_clearances"; (the older revision never reads it).

CREATE TABLE "issued_document_clearances" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "jurisdiction" VARCHAR(2) NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "reference" VARCHAR(64) NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "issued_document_clearances_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "issued_document_clearances_documentId_kind_key" ON "issued_document_clearances"("documentId", "kind");
CREATE INDEX "issued_document_clearances_organizationId_documentId_idx" ON "issued_document_clearances"("organizationId", "documentId");

CREATE TRIGGER "issued_document_clearances_immutable" BEFORE UPDATE OR DELETE ON "issued_document_clearances" FOR EACH ROW EXECUTE FUNCTION "issuing_refuse_change"();
CREATE TRIGGER "issued_document_clearances_no_truncate" BEFORE TRUNCATE ON "issued_document_clearances" FOR EACH STATEMENT EXECUTE FUNCTION "issuing_refuse_change"();

-- Backfill: one IL_ALLOCATION row per Israeli document that carries an allocation number. The source is the document's own
-- (API or MANUAL), DERIVED when it has none; the row is dated the document's issue.
INSERT INTO "issued_document_clearances" ("id", "organizationId", "documentId", "jurisdiction", "kind", "reference", "source", "createdAt")
SELECT gen_random_uuid(), d."organizationId", d."id", d."jurisdiction", 'IL_ALLOCATION', d."allocationNumber", COALESCE(d."allocationSource", 'DERIVED'), d."issuedAt"
FROM "issued_documents" d
WHERE d."allocationNumber" IS NOT NULL AND d."jurisdiction" = 'IL'
ON CONFLICT ("documentId", "kind") DO NOTHING;
