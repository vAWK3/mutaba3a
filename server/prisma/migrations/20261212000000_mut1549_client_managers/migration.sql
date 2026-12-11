-- MUT-1549 (epic MUT-1368, ADR-512 d4, design §15): an account manager per client, and an owner's "all clients" for a
-- staff member. Additive; dark until ACCOUNTANT_OFFICE is on. Nothing to backfill: no client has a manager yet, so only
-- the office's owners open it.
-- Rollback: DROP TABLE "office_member_scopes"; DROP INDEX "accountant_client_records_officeOrganizationId_managerUserI_idx"; ALTER TABLE "accountant_client_records" DROP COLUMN "managerUserId";

ALTER TABLE "accountant_client_records" ADD COLUMN "managerUserId" UUID;

CREATE TABLE "office_member_scopes" (
    "officeOrganizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "allClients" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "office_member_scopes_pkey" PRIMARY KEY ("officeOrganizationId","userId")
);

CREATE INDEX "accountant_client_records_officeOrganizationId_managerUserI_idx" ON "accountant_client_records"("officeOrganizationId", "managerUserId");

ALTER TABLE "accountant_client_records" ADD CONSTRAINT "accountant_client_records_managerUserId_fkey" FOREIGN KEY ("managerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "office_member_scopes" ADD CONSTRAINT "office_member_scopes_officeOrganizationId_fkey" FOREIGN KEY ("officeOrganizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "office_member_scopes" ADD CONSTRAINT "office_member_scopes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
