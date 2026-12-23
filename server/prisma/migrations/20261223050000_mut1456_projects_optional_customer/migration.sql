-- MUT-1456 (ADR-475): a project's customer and currency become optional, and the names of active projects with no
-- customer are unique per profile, case-insensitive. No row changes: every project on file has both, and nothing makes
-- one without them while PROJECTS_V2 is off. The expense groups become projects in a step of its own, run right after
-- the switch (prisma/sql/mut1456_groups_to_projects.sql, `npm run projects:migrate-groups`), so a group edited or an
-- expense logged before the switch is never missed.
ALTER TABLE "projects" ALTER COLUMN "customerId" DROP NOT NULL;
ALTER TABLE "projects" ALTER COLUMN "currency" DROP NOT NULL;

-- A project with a customer is not here: Malafat names its own matters, and the route checks a person's.
CREATE UNIQUE INDEX "projects_no_customer_name_key" ON "projects" ("organizationId", lower("name")) WHERE "customerId" IS NULL AND "archivedAt" IS NULL;
