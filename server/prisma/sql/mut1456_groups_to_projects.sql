-- MUT-1456 (ADR-475): every live expense group becomes a project with no customer, and its members join it.
-- Idempotent: a group already in mut1456_group_project_map is skipped, and an expense that already has a project
-- keeps it (a matter beats a group). Run by `npm run projects:migrate-groups` (src/scripts/groups-to-projects.ts), in
-- one transaction, right after PROJECTS_V2 is switched on: from then the group routes answer 410, so nobody can edit a
-- group it has already moved. The counts are left in the transaction's setting mut1456.counts for the script to print.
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
  -- Two runs at once would each see the other's groups as not moved yet.
  PERFORM pg_advisory_xact_lock(1456);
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
    WHERE e."organizationId" = g."organizationId" AND e."deletedAt" IS NULL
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
  WHERE c."expenseId" = e.id AND c.rank = 1 AND e."projectId" IS NULL;
  GET DIAGNOSTICS joined = ROW_COUNT;

  PERFORM set_config('mut1456.counts', json_build_object('groups', groups_done, 'renamed', renamed, 'joined', joined)::text, true);
END
$$;
