-- MUT-1725 (epic MUT-1368, ADR-512 d5): the office writes in its clients' books. Additive; dark until ACCOUNTANT_WRITE is on.
-- accountant_grants."canWrite": new invites default on, and every existing grant becomes writing (Basel 2026-12-11), so
-- the column's default fills them. office_entries: the writer of record for what an office wrote (one row per entity).
-- Rollback: DROP TABLE IF EXISTS "office_entries"; ALTER TABLE "accountant_grants" DROP COLUMN IF EXISTS "canWrite";

ALTER TABLE "accountant_grants" ADD COLUMN "canWrite" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "office_entries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "entityType" VARCHAR(16) NOT NULL,
    "entityId" UUID NOT NULL,
    "officeOrganizationId" UUID,
    "createdByUserId" UUID,
    "updatedByUserId" UUID,
    "recordedAt" TIMESTAMP(3),
    "amendedAt" TIMESTAMP(3),
    CONSTRAINT "office_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "office_entries_entityType_check" CHECK ("entityType" IN ('expense', 'payment', 'receivable', 'customer', 'receipt'))
);

CREATE UNIQUE INDEX "office_entries_entityType_entityId_key" ON "office_entries"("entityType", "entityId");
CREATE INDEX "office_entries_organizationId_entityType_idx" ON "office_entries"("organizationId", "entityType");

ALTER TABLE "office_entries" ADD CONSTRAINT "office_entries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "office_entries" ADD CONSTRAINT "office_entries_officeOrganizationId_fkey" FOREIGN KEY ("officeOrganizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "office_entries" ADD CONSTRAINT "office_entries_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "office_entries" ADD CONSTRAINT "office_entries_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
