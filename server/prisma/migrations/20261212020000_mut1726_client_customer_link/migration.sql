-- MUT-1726 (epic MUT-1368, ADR-512, design §17.1): each office client book is linked to one customer on the office's
-- books. Additive; dark until ACCOUNTANT_OFFICE is on. No SQL backfill: matching by ID number needs the session pepper,
-- so the server links an office's clients when the office is set up (PUT /v1/accountant-office) and at each accept.
-- Rollback: DROP INDEX "accountant_client_records_officeOrganizationId_customerId_key"; ALTER TABLE "accountant_client_records" DROP COLUMN "customerLinkedAt", DROP COLUMN "customerId";

ALTER TABLE "accountant_client_records" ADD COLUMN "customerId" UUID, ADD COLUMN "customerLinkedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "accountant_client_records_officeOrganizationId_customerId_key" ON "accountant_client_records"("officeOrganizationId", "customerId");

ALTER TABLE "accountant_client_records" ADD CONSTRAINT "accountant_client_records_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
