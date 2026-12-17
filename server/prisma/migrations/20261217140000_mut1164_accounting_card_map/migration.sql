-- MUT-1164 (epic MUT-1162): a business profile's accounting-export card map. Additive: old code never reads the tables, no data step.
-- To revert: DROP TABLE "accounting_cards"; DROP TABLE "accounting_card_maps"; DROP TYPE "AccountingTemplate";

-- CreateEnum
CREATE TYPE "AccountingTemplate" AS ENUM ('DOUBLE', 'ONE_SIDED');

-- CreateTable
CREATE TABLE "accounting_card_maps" (
    "organizationId" UUID NOT NULL,
    "templateOverride" "AccountingTemplate",
    "movementTypes" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounting_card_maps_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "accounting_cards" (
    "organizationId" UUID NOT NULL,
    "accountKey" VARCHAR(64) NOT NULL,
    "cardCode" VARCHAR(15) NOT NULL,
    "updatedBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounting_cards_pkey" PRIMARY KEY ("organizationId","accountKey")
);

-- AddForeignKey
ALTER TABLE "accounting_card_maps" ADD CONSTRAINT "accounting_card_maps_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_cards" ADD CONSTRAINT "accounting_cards_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
