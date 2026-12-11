-- MUT-1547 (ADR-512, accountant office 1): an accountant's grants, client records and numbering ranges belong to an
-- office, the accountant's own Business profile (organizations."accountantOfficeAt"). The old keys ("accountantUserId")
-- stay and keep being written; reads move to the office key only while ACCOUNTANT_OFFICE is on. The old keys are dropped
-- one release later. Basel 2026-12-11 (MUT-1547, A): each accountant with an ACTIVE grant, or an unexpired PENDING invite
-- to their address, gets an office: their oldest owned Business profile (never a Malafat one), else a new Business
-- profile named from their accountant set-up's office name (the message settings' office name, else their name).
-- Idempotent: a person who already has an office keeps it; rows that already name an office are left alone.
-- Rollback: DROP INDEX IF EXISTS "accountant_numbering_ranges_officeOrganizationId_category_key"; DROP INDEX IF EXISTS "accountant_client_records_office_number_key"; DROP INDEX IF EXISTS "accountant_client_records_officeOrganizationId_organization_key"; DROP INDEX IF EXISTS "accountant_grants_officeOrganizationId_status_idx"; ALTER TABLE "accountant_numbering_ranges" DROP COLUMN IF EXISTS "officeOrganizationId"; ALTER TABLE "accountant_client_records" DROP COLUMN IF EXISTS "officeOrganizationId"; ALTER TABLE "accountant_grants" DROP COLUMN IF EXISTS "officeOrganizationId"; ALTER TABLE "organizations" DROP COLUMN IF EXISTS "accountantOfficeAt";

-- Schema (additive). SET NULL: losing an office never deletes what its accountant keeps under the old key.
ALTER TABLE "organizations" ADD COLUMN "accountantOfficeAt" TIMESTAMP(3);
ALTER TABLE "accountant_grants" ADD COLUMN "officeOrganizationId" UUID;
ALTER TABLE "accountant_client_records" ADD COLUMN "officeOrganizationId" UUID;
ALTER TABLE "accountant_numbering_ranges" ADD COLUMN "officeOrganizationId" UUID;

ALTER TABLE "accountant_grants" ADD CONSTRAINT "accountant_grants_officeOrganizationId_fkey" FOREIGN KEY ("officeOrganizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "accountant_client_records" ADD CONSTRAINT "accountant_client_records_officeOrganizationId_fkey" FOREIGN KEY ("officeOrganizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "accountant_numbering_ranges" ADD CONSTRAINT "accountant_numbering_ranges_officeOrganizationId_fkey" FOREIGN KEY ("officeOrganizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "accountant_grants_officeOrganizationId_status_idx" ON "accountant_grants"("officeOrganizationId", "status");
CREATE UNIQUE INDEX "accountant_client_records_officeOrganizationId_organization_key" ON "accountant_client_records"("officeOrganizationId", "organizationId");
-- A client number is unique per office (the per-accountant index stays until the old keys go).
CREATE UNIQUE INDEX "accountant_client_records_office_number_key" ON "accountant_client_records"("officeOrganizationId", "clientNumber") WHERE "clientNumber" IS NOT NULL AND "officeOrganizationId" IS NOT NULL;
CREATE UNIQUE INDEX "accountant_numbering_ranges_officeOrganizationId_category_key" ON "accountant_numbering_ranges"("officeOrganizationId", "category");

-- 1. Accountants with an owned Business profile and no office: the oldest one becomes the office.
WITH accountants AS (
  SELECT "accountantUserId" AS "userId" FROM "accountant_grants" WHERE "status" = 'ACTIVE' AND "accountantUserId" IS NOT NULL
  UNION
  SELECT u."id" FROM "accountant_grants" g JOIN "users" u ON u."email" = g."inviteEmail" WHERE g."status" = 'PENDING' AND g."inviteExpiresAt" > NOW()
), picked AS (
  SELECT DISTINCT ON (o."ownerUserId") o."id"
  FROM "organizations" o
  JOIN accountants a ON a."userId" = o."ownerUserId"
  WHERE o."personalOwnerUserId" IS NULL
    AND o."profileType" = 'BUSINESS'
    AND o."memberSyncAt" IS NULL
    AND NOT EXISTS (SELECT 1 FROM "organizations" x WHERE x."ownerUserId" = o."ownerUserId" AND x."accountantOfficeAt" IS NOT NULL)
  ORDER BY o."ownerUserId", o."createdAt", o."id"
)
UPDATE "organizations" SET "accountantOfficeAt" = NOW() WHERE "id" IN (SELECT "id" FROM picked);

-- 2. The rest: a new Business profile, its owner's membership, and its creation in the audit log.
WITH accountants AS (
  SELECT "accountantUserId" AS "userId" FROM "accountant_grants" WHERE "status" = 'ACTIVE' AND "accountantUserId" IS NOT NULL
  UNION
  SELECT u."id" FROM "accountant_grants" g JOIN "users" u ON u."email" = g."inviteEmail" WHERE g."status" = 'PENDING' AND g."inviteExpiresAt" > NOW()
), missing AS (
  SELECT a."userId",
         gen_random_uuid() AS "id",
         LEFT(COALESCE(NULLIF(BTRIM(s."officeName"), ''), NULLIF(BTRIM(u."displayName"), ''), 'Office'), 120) AS "name",
         COALESCE(p."defaultCurrency", 'ILS') AS "currency",
         COALESCE(p."timezone", 'Asia/Jerusalem') AS "timezone"
  FROM accountants a
  JOIN "users" u ON u."id" = a."userId"
  LEFT JOIN "accountant_message_settings" s ON s."accountantUserId" = a."userId"
  LEFT JOIN "organizations" p ON p."personalOwnerUserId" = a."userId"
  WHERE NOT EXISTS (SELECT 1 FROM "organizations" x WHERE x."ownerUserId" = a."userId" AND x."accountantOfficeAt" IS NOT NULL)
), made AS (
  INSERT INTO "organizations" ("id", "name", "slug", "defaultCurrency", "timezone", "ownerUserId", "profileType", "accountantOfficeAt", "createdAt", "updatedAt")
  SELECT "id", "name", 'p-' || "id"::text, "currency", "timezone", "userId", 'BUSINESS', NOW(), NOW(), NOW() FROM missing
  RETURNING "id", "ownerUserId"
), members AS (
  INSERT INTO "memberships" ("userId", "organizationId", "role", "createdAt")
  SELECT "ownerUserId", "id", 'OWNER', NOW() FROM made
  RETURNING "organizationId"
)
INSERT INTO "audit_events" ("id", "organizationId", "actorType", "actorId", "action", "entityType", "entityId", "metadata", "createdAt")
SELECT gen_random_uuid(), m."organizationId", 'SYSTEM', NULL, 'organization.created', 'organization', m."organizationId"::text,
       jsonb_build_object('owned', true, 'profileType', 'BUSINESS', 'accountantOffice', true, 'source', 'migration:mut1547'), NOW()
FROM members m;

-- 3. Every grant the accountant accepted (any status: ended clients stay on the desk), and every unexpired invite to
--    their address, names the office.
UPDATE "accountant_grants" g SET "officeOrganizationId" = o."id"
FROM "organizations" o
WHERE g."officeOrganizationId" IS NULL AND g."accountantUserId" IS NOT NULL
  AND o."ownerUserId" = g."accountantUserId" AND o."accountantOfficeAt" IS NOT NULL;

UPDATE "accountant_grants" g SET "officeOrganizationId" = o."id"
FROM "users" u JOIN "organizations" o ON o."ownerUserId" = u."id" AND o."accountantOfficeAt" IS NOT NULL
WHERE g."officeOrganizationId" IS NULL AND g."accountantUserId" IS NULL AND g."status" = 'PENDING'
  AND u."email" = g."inviteEmail";

-- 4. Client records and numbering ranges are copied to the office key (same rows, a second key).
UPDATE "accountant_client_records" r SET "officeOrganizationId" = o."id"
FROM "organizations" o
WHERE r."officeOrganizationId" IS NULL AND o."ownerUserId" = r."accountantUserId" AND o."accountantOfficeAt" IS NOT NULL;

UPDATE "accountant_numbering_ranges" n SET "officeOrganizationId" = o."id"
FROM "organizations" o
WHERE n."officeOrganizationId" IS NULL AND o."ownerUserId" = n."accountantUserId" AND o."accountantOfficeAt" IS NOT NULL;
