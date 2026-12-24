-- MUT-1780 (MUT-1727, ADR-512): an office's fee matter is found by the client book it is for, not by its name, and the
-- projects list leaves it out. One per office, client book, customer and currency (a relinked client gets another).
-- Rollback: DROP INDEX "projects_organizationId_officeClientId_customerId_currency_key"; ALTER TABLE "projects" DROP COLUMN "officeClientId";

ALTER TABLE "projects" ADD COLUMN "officeClientId" UUID;

-- Backfill. A matter is a project a fee agreement charges on, or one a one-off client charge went to (its audit event
-- names the client; the name check skips a charge the office moved to a project of its own). Where two projects would
-- take the same key, the running fee's wins, then the latest used; the other stays an ordinary project.
WITH "uses" AS (
  SELECT a."organizationId", a."projectId", a."officeClientId" AS "client", (a."status" = 'ACTIVE') AS "running", a."createdAt" AS "at"
    FROM "agreements" a
   WHERE a."officeClientId" IS NOT NULL
  UNION ALL
  SELECT r."organizationId", r."projectId", (e."metadata" ->> 'clientProfileId')::uuid, false, e."createdAt"
    FROM "audit_events" e
    JOIN "receivables" r ON r."id"::text = e."entityId" AND r."organizationId" = e."organizationId"
    JOIN "projects" p ON p."id" = r."projectId" AND p."name" = 'خدمات محاسبة'
   WHERE e."action" = 'income.owed' AND e."entityType" = 'receivable' AND e."metadata" ->> 'via' = 'client_charge'
),
"per_project" AS (
  SELECT DISTINCT ON ("projectId") * FROM "uses" ORDER BY "projectId", "running" DESC, "at" DESC
),
"per_key" AS (
  SELECT DISTINCT ON (u."organizationId", u."client", p."customerId", p."currency") u."projectId", u."client"
    FROM "per_project" u
    JOIN "projects" p ON p."id" = u."projectId" AND p."organizationId" = u."organizationId"
   WHERE p."customerId" IS NOT NULL AND p."currency" IS NOT NULL
   ORDER BY u."organizationId", u."client", p."customerId", p."currency", u."running" DESC, u."at" DESC, u."projectId"
)
UPDATE "projects" p SET "officeClientId" = k."client" FROM "per_key" k WHERE p."id" = k."projectId";

CREATE UNIQUE INDEX "projects_organizationId_officeClientId_customerId_currency_key"
  ON "projects"("organizationId", "officeClientId", "customerId", "currency");
