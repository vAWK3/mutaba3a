-- MUT-787 (account roles): `businessAt` (the person chose "a business" or created a business profile) and
-- `accountantAt` (the operator's accountant role). Additive: nothing reads them until /v1/me's roles ship, so old and
-- new code run together. The backfill gives every approved accountant the role on day one.
-- Rollback: ALTER TABLE "users" DROP COLUMN "accountantAt", DROP COLUMN "businessAt";

-- AlterTable
ALTER TABLE "users" ADD COLUMN "businessAt" TIMESTAMP(3),
ADD COLUMN "accountantAt" TIMESTAMP(3);

-- Backfill: approved accountants keep the role they already have.
UPDATE "users" SET "accountantAt" = "accountantProvisioningEnabledAt" WHERE "accountantProvisioningEnabledAt" IS NOT NULL;
