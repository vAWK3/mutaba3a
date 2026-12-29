-- MUT-2418 (ADR-785): each business's own billing address, whose country is its jurisdiction. Additive: one empty table. Safe to run twice.
CREATE TABLE IF NOT EXISTS "organization_billing_details" (
  "organizationId" UUID NOT NULL,
  "legalName" VARCHAR(200),
  "addressLine1" VARCHAR(200),
  "city" VARCHAR(100),
  "postalCode" VARCHAR(20),
  "country" VARCHAR(2),
  "taxNumber" VARCHAR(32),
  "confirmedAt" TIMESTAMP(3),
  "confirmedByUserId" UUID,
  "countryLockedAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "organization_billing_details_pkey" PRIMARY KEY ("organizationId"),
  CONSTRAINT "organization_billing_details_confirmed_check" CHECK ("confirmedAt" IS NULL OR ("legalName" IS NOT NULL AND "addressLine1" IS NOT NULL AND "city" IS NOT NULL AND "country" IS NOT NULL)),
  CONSTRAINT "organization_billing_details_locked_check" CHECK ("countryLockedAt" IS NULL OR "confirmedAt" IS NOT NULL),
  CONSTRAINT "organization_billing_details_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
