-- MUT-1184 (§18ב): digital-document consent per customer contact. Additive: one new table and two nullable columns on
-- issued_document_copies (metadata-only, no rewrite, no backfill). The rows are INSERT-only like the issued documents
-- (the same trigger function; the MUT-644 sweep deletes them with the profile's last document).

CREATE TABLE "digital_document_consents" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "customerId" UUID,
  "contactKind" VARCHAR(8) NOT NULL,
  "contact" VARCHAR(254) NOT NULL,
  "state" VARCHAR(10) NOT NULL,
  "givenAt" TIMESTAMP(3) NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "method" VARCHAR(12) NOT NULL,
  "wordingVersion" VARCHAR(32) NOT NULL,
  "source" VARCHAR(16) NOT NULL,
  "recordedByUserId" UUID,
  "requestKey" VARCHAR(128) NOT NULL,
  CONSTRAINT "digital_document_consents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "digital_document_consents_kind" CHECK ("contactKind" IN ('PHONE', 'EMAIL')),
  CONSTRAINT "digital_document_consents_state" CHECK ("state" IN ('GIVEN', 'WITHDRAWN')),
  CONSTRAINT "digital_document_consents_method" CHECK ("method" IN ('ELECTRONIC', 'WRITTEN'))
);

CREATE UNIQUE INDEX "digital_document_consents_organizationId_requestKey_key" ON "digital_document_consents"("organizationId", "requestKey");
CREATE INDEX "digital_document_consents_organizationId_contactKind_contact_recordedAt_idx" ON "digital_document_consents"("organizationId", "contactKind", "contact", "recordedAt");
CREATE INDEX "digital_document_consents_organizationId_customerId_idx" ON "digital_document_consents"("organizationId", "customerId");

CREATE TRIGGER "digital_document_consents_immutable" BEFORE UPDATE OR DELETE ON "digital_document_consents" FOR EACH ROW EXECUTE FUNCTION "issuing_refuse_change"();
CREATE TRIGGER "digital_document_consents_no_truncate" BEFORE TRUNCATE ON "digital_document_consents" FOR EACH STATEMENT EXECUTE FUNCTION "issuing_refuse_change"();

ALTER TABLE "issued_document_copies" ADD COLUMN "recipient" VARCHAR(254);
ALTER TABLE "issued_document_copies" ADD COLUMN "consentId" UUID;
