-- MUT-2689 (ADR-802): an office's saved document lists, and its batches (one ask sent to many clients). Additive.
CREATE TABLE "document_request_lists" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "nameKey" VARCHAR(120) NOT NULL,
    "documents" JSONB NOT NULL,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "document_request_lists_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "document_request_lists_organizationId_nameKey_key" ON "document_request_lists"("organizationId", "nameKey");
ALTER TABLE "document_request_lists" ADD CONSTRAINT "document_request_lists_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "document_request_batches" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(60),
    "documents" JSONB NOT NULL,
    "dueOn" VARCHAR(10),
    "heldReason" VARCHAR(24),
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "document_request_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "document_request_batches_heldReason_check" CHECK ("heldReason" IN ('MONTHLY_LIMIT', 'MAKHZAN_UNAVAILABLE', 'REQUESTS_OFF'))
);
CREATE INDEX "document_request_batches_organizationId_createdAt_idx" ON "document_request_batches"("organizationId", "createdAt");
ALTER TABLE "document_request_batches" ADD CONSTRAINT "document_request_batches_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "document_request_batch_clients" (
    "batchId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "language" VARCHAR(2) NOT NULL,
    "state" VARCHAR(8) NOT NULL,
    "reason" VARCHAR(24),
    "requestId" UUID NOT NULL,
    "userId" UUID,
    CONSTRAINT "document_request_batch_clients_pkey" PRIMARY KEY ("batchId", "organizationId"),
    CONSTRAINT "document_request_batch_clients_state_check" CHECK ("state" IN ('WAITING', 'ASKED', 'NOT_SENT'))
);
CREATE UNIQUE INDEX "document_request_batch_clients_requestId_key" ON "document_request_batch_clients"("requestId");
CREATE INDEX "document_request_batch_clients_organizationId_idx" ON "document_request_batch_clients"("organizationId");
ALTER TABLE "document_request_batch_clients" ADD CONSTRAINT "document_request_batch_clients_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "document_request_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_request_batch_clients" ADD CONSTRAINT "document_request_batch_clients_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
