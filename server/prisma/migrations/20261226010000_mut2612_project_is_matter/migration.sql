-- MUT-2612 (ADR-792): Malafat's matters are kept apart from projects. Safe to run twice.
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "isMatter" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "integrations" ADD COLUMN IF NOT EXISTS "matterUrlTemplate" VARCHAR(2048);

-- Backfill: a project Malafat names, or one it was told of as `matter.created`, is a matter. Only the flag changes.
UPDATE "projects" p SET "isMatter" = true
WHERE p."isMatter" = false
  AND (
    EXISTS (SELECT 1 FROM "external_references" r WHERE r."organizationId" = p."organizationId" AND r."entityType" = 'PROJECT' AND r."entityId" = p."id" AND r."provider" = 'MALAFAT')
    OR EXISTS (SELECT 1 FROM "partner_events" e WHERE e."organizationId" = p."organizationId" AND e."type" = 'matter.created' AND e."entityId" = p."id")
  );
