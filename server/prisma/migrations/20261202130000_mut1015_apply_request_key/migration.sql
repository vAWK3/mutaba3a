-- MUT-1015 (ADR-373): a person applies money they logged as Received to their Owed entries. The rows an apply writes
-- carry its request key, so a retry after a 5xx answers with them instead of applying the money twice. Additive and
-- nullable: old code ignores it.
-- Rollback: DROP INDEX "payment_allocations_organizationId_clientRequestKey_idx"; ALTER TABLE "payment_allocations" DROP COLUMN "clientRequestKey";

-- AlterTable
ALTER TABLE "payment_allocations" ADD COLUMN "clientRequestKey" VARCHAR(64);

-- CreateIndex
CREATE INDEX "payment_allocations_organizationId_clientRequestKey_idx" ON "payment_allocations"("organizationId", "clientRequestKey");
