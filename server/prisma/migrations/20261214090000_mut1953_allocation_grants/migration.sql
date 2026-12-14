-- MUT-1953 (ADR-556): the allocation number the Tax Authority granted, kept before the issue's transaction can fail, keyed by the
-- issue's Idempotency-Key. Additive: one new table, no foreign keys, never updated (a trigger refuses it). The older revision
-- never reads it. Rollback: DROP TABLE "allocation_grants";

CREATE TABLE "allocation_grants" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "requestKey" VARCHAR(128) NOT NULL,
    "invoiceId" VARCHAR(50) NOT NULL,
    "docType" VARCHAR(32) NOT NULL,
    "documentNumber" INTEGER NOT NULL,
    "number" VARCHAR(9) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "allocation_grants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "allocation_grants_organizationId_requestKey_key" ON "allocation_grants"("organizationId", "requestKey");
CREATE INDEX "allocation_grants_createdAt_idx" ON "allocation_grants"("createdAt");

CREATE TRIGGER "allocation_grants_immutable" BEFORE UPDATE ON "allocation_grants" FOR EACH ROW EXECUTE FUNCTION "issuing_refuse_change"();
