-- MUT-1727: an accountant office bills its client books from its own books.
-- A fee is a RECURRING agreement charged every 1, 2 or 12 months, marked with the client book it bills.
-- Rollback: DROP INDEX "agreements_organizationId_officeClientId_idx";
--           ALTER TABLE "agreements" DROP CONSTRAINT "agreements_intervalMonths_check", DROP COLUMN "officeClientId", DROP COLUMN "intervalMonths";

ALTER TABLE "agreements" ADD COLUMN "intervalMonths" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "agreements" ADD COLUMN "officeClientId" UUID;
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_intervalMonths_check" CHECK ("intervalMonths" IN (1, 2, 12));

CREATE INDEX "agreements_organizationId_officeClientId_idx" ON "agreements"("organizationId", "officeClientId");
