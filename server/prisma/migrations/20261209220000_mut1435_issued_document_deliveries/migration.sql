-- MUT-1435: the delivery state of a SEND copy that MTB3A emailed. Additive: one new table, no backfill. Mutable on purpose
-- (issued_document_copies is INSERT-only); the MUT-644 sweep deletes a document's rows with the document.

CREATE TABLE "issued_document_deliveries" (
  "documentId" UUID NOT NULL,
  "copyIndex" INTEGER NOT NULL,
  "organizationId" UUID NOT NULL,
  "state" VARCHAR(10) NOT NULL,
  "providerMessageId" VARCHAR(128),
  "attempts" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "issued_document_deliveries_pkey" PRIMARY KEY ("documentId", "copyIndex"),
  CONSTRAINT "issued_document_deliveries_state" CHECK ("state" IN ('PENDING', 'SENT', 'DELIVERED', 'BOUNCED', 'FAILED'))
);

CREATE INDEX "issued_document_deliveries_providerMessageId_idx" ON "issued_document_deliveries"("providerMessageId");
CREATE INDEX "issued_document_deliveries_organizationId_idx" ON "issued_document_deliveries"("organizationId");
