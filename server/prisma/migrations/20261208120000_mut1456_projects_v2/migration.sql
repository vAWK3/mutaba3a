-- MUT-1456 (ADR-475): projects without a customer; expense groups become projects.
-- 1. A project's customer and currency become optional; it gains informational dates and notes.
ALTER TABLE "projects" ALTER COLUMN "customerId" DROP NOT NULL;
ALTER TABLE "projects" ALTER COLUMN "currency" DROP NOT NULL;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "startOn" VARCHAR(10);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "endOn" VARCHAR(10);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "notes" TEXT;

-- 2. Which project each group became (the 410 answer of /v1/expense-groups*; dropped with the groups by MUT-1460).
CREATE TABLE IF NOT EXISTS "mut1456_group_project_map" (
    "groupId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "migratedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mut1456_group_project_map_pkey" PRIMARY KEY ("groupId")
);
CREATE INDEX IF NOT EXISTS "mut1456_group_project_map_organizationId_idx" ON "mut1456_group_project_map"("organizationId");

-- 3. The groups (the same file `npm run projects:migrate-groups` runs; a test keeps the two identical).
-- MUT-1456 (ADR-475): every live expense group becomes a project with no customer, and its members join it.
-- Idempotent: a group already in mut1456_group_project_map is skipped, and an expense that already has a project
-- keeps it (a matter beats a group). Run inside the migration 20261208120000_mut1456_projects_v2 and again, as is,
-- by `npm run projects:migrate-groups` for groups made after that migration while PROJECTS_V2 was still off.
-- Membership mirrors server/src/expenses/groups.ts: kept ('included') always, left out ('excluded') never, otherwise
-- dated from startOn to endOn (or 365 days after startOn while still going). An expense in two groups goes to the
-- group with the shorter window; on a tie, the newer group.
DO $$
DECLARE
  g RECORD;
  base_name TEXT;
  candidate TEXT;
  n INTEGER;
  new_id UUID;
  member_count INTEGER;
  groups_done INTEGER := 0;
  renamed INTEGER := 0;
  joined INTEGER := 0;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS mut1456_new_groups ("groupId" UUID PRIMARY KEY) ON COMMIT DROP;
  DELETE FROM mut1456_new_groups;

  FOR g IN
    SELECT eg.* FROM expense_groups eg
    WHERE eg."deletedAt" IS NULL
      AND NOT EXISTS (SELECT 1 FROM mut1456_group_project_map m WHERE m."groupId" = eg.id)
    ORDER BY eg."organizationId", eg."createdAt", eg.id
  LOOP
    base_name := btrim(g.name);
    candidate := base_name;
    n := 1;
    WHILE EXISTS (
      SELECT 1 FROM projects p
      WHERE p."organizationId" = g."organizationId" AND p."customerId" IS NULL AND p."archivedAt" IS NULL
        AND lower(p.name) = lower(candidate)
    ) LOOP
      n := n + 1;
      candidate := base_name || ' (' || n || ')';
    END LOOP;
    IF n > 1 THEN renamed := renamed + 1; END IF;

    new_id := gen_random_uuid();
    INSERT INTO projects (id, "organizationId", "customerId", name, currency, "vatTreatment", status, "archivedAt", "startOn", "endOn", notes, version, "createdAt", "updatedAt")
    VALUES (new_id, g."organizationId", NULL, candidate, NULL, NULL, 'ACTIVE', NULL, g."startOn", g."endOn", g.notes, 1, g."createdAt", CURRENT_TIMESTAMP);
    INSERT INTO mut1456_group_project_map ("groupId", "projectId", "organizationId", "migratedAt")
    VALUES (g.id, new_id, g."organizationId", CURRENT_TIMESTAMP);
    INSERT INTO mut1456_new_groups ("groupId") VALUES (g.id);

    SELECT count(*) INTO member_count FROM expenses e
    LEFT JOIN expense_group_overrides o ON o."groupId" = g.id AND o."expenseId" = e.id
    WHERE e."organizationId" = g."organizationId"
      AND (o.mode = 'included' OR (o.mode IS NULL AND e."occurredOn" >= g."startOn"
           AND e."occurredOn" <= COALESCE(g."endOn", to_char(g."startOn"::date + 365, 'YYYY-MM-DD'))));

    INSERT INTO audit_events (id, "organizationId", "actorType", "actorId", action, "entityType", "entityId", metadata, "requestId", "createdAt")
    VALUES (gen_random_uuid(), g."organizationId", 'SYSTEM'::"AuditActorType", NULL, 'project.migrated_from_group', 'project', new_id::text,
      jsonb_strip_nulls(jsonb_build_object('ticket', 'MUT-1456', 'groupId', g.id, 'createdByUserId', g."createdByUserId", 'renamed', n > 1, 'members', member_count)),
      NULL, CURRENT_TIMESTAMP);
    groups_done := groups_done + 1;
  END LOOP;

  WITH candidates AS (
    SELECT e.id AS "expenseId", m."projectId",
      row_number() OVER (
        PARTITION BY e.id
        ORDER BY (COALESCE(eg."endOn", to_char(eg."startOn"::date + 365, 'YYYY-MM-DD'))::date - eg."startOn"::date) ASC,
                 eg."createdAt" DESC, eg.id DESC
      ) AS rank
    FROM expense_groups eg
    JOIN mut1456_new_groups ng ON ng."groupId" = eg.id
    JOIN mut1456_group_project_map m ON m."groupId" = eg.id
    JOIN expenses e ON e."organizationId" = eg."organizationId"
    LEFT JOIN expense_group_overrides o ON o."groupId" = eg.id AND o."expenseId" = e.id
    WHERE e."projectId" IS NULL
      AND (o.mode = 'included' OR (o.mode IS NULL AND e."occurredOn" >= eg."startOn"
           AND e."occurredOn" <= COALESCE(eg."endOn", to_char(eg."startOn"::date + 365, 'YYYY-MM-DD'))))
  )
  UPDATE expenses e SET "projectId" = c."projectId", version = e.version + 1, "updatedAt" = CURRENT_TIMESTAMP
  FROM candidates c
  WHERE c."expenseId" = e.id AND c.rank = 1;
  GET DIAGNOSTICS joined = ROW_COUNT;

  RAISE NOTICE 'MUT-1456 groups to projects: % groups became projects (% renamed), % expenses joined a project', groups_done, renamed, joined;
END
$$;

-- 4. Active no-customer projects have names unique per profile, case-insensitive (after step 3, which renamed clashes).
-- A matter keeps Malafat's names: projects with a customer are checked by the service for people, never here.
CREATE UNIQUE INDEX IF NOT EXISTS "projects_no_customer_name_key" ON "projects" ("organizationId", lower("name")) WHERE "customerId" IS NULL AND "archivedAt" IS NULL;
-- 5. The projects list: newest first among active projects.
CREATE INDEX IF NOT EXISTS "projects_active_list_idx" ON "projects" ("organizationId", "createdAt" DESC, "id" DESC) WHERE "archivedAt" IS NULL;
