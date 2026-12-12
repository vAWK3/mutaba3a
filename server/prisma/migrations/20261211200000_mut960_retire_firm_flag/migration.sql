-- MUT-960 (ADR-512): the firm flag and the owner's request for it are retired. Nothing reads or writes
-- "firmEnabledAt", "firmRequestedAt" or "firmRequestedByUserId" any more; the columns are dropped one release later
-- (rollback keeps working meanwhile). Pending requests end here: the person invites instead (unify-business-firm §4).
-- A firm's team lives on: its owner holds team_access (MUT-959's migration), an operator firm always has its team.
UPDATE "organizations"
SET "firmRequestedAt" = NULL, "firmRequestedByUserId" = NULL
WHERE "firmRequestedAt" IS NOT NULL OR "firmRequestedByUserId" IS NOT NULL;
