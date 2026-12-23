-- MUT-2323 (epic MUT-2321): the collection file (code: "case"). Additive: two new empty tables and one enum value on
-- AttachmentKind; no backfill. The older revision never reads them, and no row it writes uses the new kind.
-- Rollback: DROP TABLE "case_evidence"; DROP TABLE "collection_cases"; (the enum value stays: Postgres cannot drop one,
--           and nothing older writes it).

ALTER TYPE "AttachmentKind" ADD VALUE 'CASE_EVIDENCE';

CREATE TABLE "collection_cases" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "dismissedAt" TIMESTAMP(3),
    "dismissedUntil" VARCHAR(10),
    "dismissedByUserId" UUID,
    "actedAt" TIMESTAMP(3),
    "actedByUserId" UUID,
    "lastExportedAt" TIMESTAMP(3),
    "readyNotedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collection_cases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "collection_cases_organizationId_customerId_currency_key" ON "collection_cases"("organizationId", "customerId", "currency");

ALTER TABLE "collection_cases" ADD CONSTRAINT "collection_cases_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "case_evidence" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "currency" VARCHAR(3),
    "kind" VARCHAR(16) NOT NULL,
    "attachmentId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "createdByUserId" UUID,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "case_evidence_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "case_evidence_kind_check" CHECK ("kind" IN ('AGREEMENT', 'SERVICE_PROOF', 'CORRESPONDENCE', 'POSTAL_RECEIPT', 'OTHER'))
);

CREATE UNIQUE INDEX "case_evidence_attachmentId_key" ON "case_evidence"("attachmentId");
CREATE INDEX "case_evidence_organizationId_customerId_idx" ON "case_evidence"("organizationId", "customerId");
CREATE INDEX "case_evidence_deletedAt_idx" ON "case_evidence"("deletedAt");

ALTER TABLE "case_evidence" ADD CONSTRAINT "case_evidence_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
