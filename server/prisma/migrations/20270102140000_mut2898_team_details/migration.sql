-- MUT-2898: a business added from the Team service whose details there (BAR-379) MTB3A has not taken yet; the row goes
-- when it has. Names of fields only, never a value. Additive: an empty table and two nullable columns, which the server
-- before this one neither reads nor writes. Safe to run twice.
-- Rollback: DROP TABLE "team_details_carries"; ALTER TABLE "organizations" DROP COLUMN "heldDocumentStyle", DROP COLUMN "heldSignerName";
CREATE TABLE IF NOT EXISTS "team_details_carries" (
  "organizationId" UUID NOT NULL,
  "savedAs" VARCHAR(96),
  "fields" VARCHAR(32)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(32)[],
  "identityVersion" INTEGER,
  "claimedUntil" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "team_details_carries_pkey" PRIMARY KEY ("organizationId"),
  CONSTRAINT "team_details_carries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- The letterhead's style and signer of a business with no invoicing details yet, held as its contacts are (MUT-2791).
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "heldDocumentStyle" VARCHAR(32), ADD COLUMN IF NOT EXISTS "heldSignerName" VARCHAR(80);
