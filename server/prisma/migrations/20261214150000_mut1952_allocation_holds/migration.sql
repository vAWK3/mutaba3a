-- MUT-1952 (ADR-560): an issue the Tax Authority held for its allocation number, kept so the profile's accountant can decide on it
-- (issue without a number, cancel, ask for a review). Additive: one new table, no foreign keys; the older revision never reads it.
-- Rollback: DROP TABLE "allocation_holds";

CREATE TABLE "allocation_holds" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "requestKey" VARCHAR(128) NOT NULL,
    "docType" VARCHAR(32) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "documentDate" VARCHAR(10) NOT NULL,
    "grossMinor" BIGINT NOT NULL,
    "customerName" VARCHAR(200),
    "message" VARCHAR(2000),
    "status" VARCHAR(24) NOT NULL,
    "requestedByUserId" UUID,
    "decidedByUserId" UUID,
    "decidedVia" VARCHAR(12),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "allocation_holds_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "allocation_holds_organizationId_requestKey_key" ON "allocation_holds"("organizationId", "requestKey");
CREATE INDEX "allocation_holds_organizationId_status_createdAt_idx" ON "allocation_holds"("organizationId", "status", "createdAt");
