-- MUT-1456 (ADR-475, partial): additive only. A project gains informational dates and notes; the table that will say
-- which project each expense group became (empty until the projects_v2 data migration, on branch
-- feature/mut-1456-projects-full); the active projects list index. No existing row or constraint changes.
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "startOn" VARCHAR(10);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "endOn" VARCHAR(10);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "notes" TEXT;

CREATE TABLE IF NOT EXISTS "mut1456_group_project_map" (
    "groupId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "migratedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mut1456_group_project_map_pkey" PRIMARY KEY ("groupId")
);
CREATE INDEX IF NOT EXISTS "mut1456_group_project_map_organizationId_idx" ON "mut1456_group_project_map"("organizationId");

CREATE INDEX IF NOT EXISTS "projects_active_list_idx" ON "projects" ("organizationId", "createdAt" DESC, "id" DESC) WHERE "archivedAt" IS NULL;
