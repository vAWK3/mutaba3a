-- MUT-1406 (epic MUT-1400, ADR-474): a business profile's tax identity. Additive: old code never reads the table.
-- To revert: DROP TABLE "profile_tax_identities"; DROP TYPE "IncomeTaxTrack"; DROP TYPE "BusinessType";
-- (issuer_details is untouched: it keeps its own legal name and dealer type).

-- CreateEnum
CREATE TYPE "BusinessType" AS ENUM ('LICENSED', 'EXEMPT', 'COMPANY', 'PARTNERSHIP', 'NONPROFIT');

-- CreateEnum
CREATE TYPE "IncomeTaxTrack" AS ENUM ('REGULAR', 'SMALL_BUSINESS', 'COMPANY');

-- CreateTable
CREATE TABLE "profile_tax_identities" (
    "organizationId" UUID NOT NULL,
    "legalName" VARCHAR(200),
    "tradeName" VARCHAR(200),
    "businessType" "BusinessType",
    "incomeTaxTrack" "IncomeTaxTrack",
    "companyNumber" VARCHAR(9),
    "idNumberSealed" TEXT,
    "idNumberDigest" VARCHAR(64),
    "idNumberLast4" VARCHAR(4),
    "withholdingFileNumber" VARCHAR(9),
    "vatFileNumber" VARCHAR(9),
    "fieldChanges" JSONB NOT NULL DEFAULT '{}',
    "answeredAt" TIMESTAMP(3),
    "answeredByUserId" UUID,
    "laterAt" TIMESTAMP(3),
    "ownerSeenAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profile_tax_identities_pkey" PRIMARY KEY ("organizationId")
);

-- CreateIndex
CREATE INDEX "profile_tax_identities_idNumberDigest_idx" ON "profile_tax_identities"("idNumberDigest");

-- AddForeignKey
ALTER TABLE "profile_tax_identities" ADD CONSTRAINT "profile_tax_identities_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill (ADR-474 d2): one row per live business profile with issuer details. The legal name and business type come
-- from the issuer details; a company or nonprofit number (51, 52, 58 prefixes) is the company number. Any other
-- number is a person's ID: it is sealed by the one-off job POST /jobs/v1/tax-identity/backfill-ids (SQL can't seal).
INSERT INTO "profile_tax_identities" ("organizationId", "legalName", "businessType", "incomeTaxTrack", "companyNumber", "fieldChanges", "answeredAt", "version", "createdAt", "updatedAt")
SELECT i."organizationId",
       LEFT(i."legalName", 200),
       i."dealerType"::text::"BusinessType",
       CASE WHEN i."dealerType" = 'COMPANY' THEN 'COMPANY'::"IncomeTaxTrack" ELSE NULL END,
       CASE WHEN i."vatId" ~ '^5[128][0-9]{7}$' THEN i."vatId" ELSE NULL END,
       '{}'::jsonb,
       i."createdAt",
       1,
       NOW(),
       NOW()
FROM "issuer_details" i
JOIN "organizations" o ON o."id" = i."organizationId"
WHERE o."personalOwnerUserId" IS NULL AND (o."profileType" IS NULL OR o."profileType" <> 'PERSONAL')
ON CONFLICT ("organizationId") DO NOTHING;
