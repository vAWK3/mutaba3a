-- MUT-2800: certified copies, and originals that never arrived. Additive: the revision before reads neither.
-- Rollback: DROP TABLE "issued_document_original_undelivered"; ALTER TABLE "issued_document_copies" DROP COLUMN "mark";
ALTER TABLE "issued_document_copies" ADD COLUMN "mark" VARCHAR(16);

CREATE TABLE "issued_document_original_undelivered" (
    "documentId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issued_document_original_undelivered_pkey" PRIMARY KEY ("documentId")
);

CREATE INDEX "issued_document_original_undelivered_organizationId_idx" ON "issued_document_original_undelivered"("organizationId");
