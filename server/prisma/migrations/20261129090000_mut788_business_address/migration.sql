-- MUT-788 (business address at signup): the full business address on an organization, set when a BUSINESS profile is
-- created with one. Additive and nullable: nothing reads them until POST /v1/profiles and /v1/me ship them, so old and
-- new code run together. No backfill: existing profiles keep null.
-- Rollback: ALTER TABLE "organizations" DROP COLUMN "addressCountry", DROP COLUMN "postalCode", DROP COLUMN "city", DROP COLUMN "addressLine1";

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN "addressLine1" TEXT,
ADD COLUMN "city" TEXT,
ADD COLUMN "postalCode" TEXT,
ADD COLUMN "addressCountry" VARCHAR(2);
