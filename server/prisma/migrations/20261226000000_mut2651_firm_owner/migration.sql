-- MUT-2651 (ADR-792, Basel 2026-12-26): a firm nobody created in MTB3A has one named owner.
--
-- Additive. No NOT NULL and no CHECK on the owner, so nothing here can fail on today's owner-less rows, and the old
-- API image runs on unchanged during the roll. Today's owner-less firms that have members are NOT named here and not by
-- the trigger (`firmOwnerAuto` false): only `npm run owners:assign` names them, after Basel reads its dry run.
--
-- Rollback (by hand): DROP TRIGGER memberships_settle_firm_owner ON memberships; DROP TRIGGER
-- organizations_firm_owner_cleared ON organizations; DROP FUNCTION settle_firm_owner(uuid),
-- memberships_settle_firm_owner(), organizations_firm_owner_cleared(); ALTER TABLE organizations DROP COLUMN
-- "firmOwnerUserId", DROP COLUMN "firmOwnerAuto";

ALTER TABLE "organizations" ADD COLUMN "firmOwnerUserId" UUID,
ADD COLUMN "firmOwnerAuto" BOOLEAN NOT NULL DEFAULT false;

UPDATE "organizations" o SET "firmOwnerAuto" = true
WHERE o."ownerUserId" IS NULL AND o."personalOwnerUserId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "memberships" m WHERE m."organizationId" = o."id");

ALTER TABLE "organizations" ALTER COLUMN "firmOwnerAuto" SET DEFAULT true;

CREATE INDEX "organizations_firmOwnerUserId_idx" ON "organizations"("firmOwnerUserId");

ALTER TABLE "organizations" ADD CONSTRAINT "organizations_firmOwnerUserId_fkey" FOREIGN KEY ("firmOwnerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A named owner that is cleared (the account deleted) leaves the firm waiting for the next one.
CREATE FUNCTION organizations_firm_owner_cleared() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."firmOwnerUserId" IS NOT NULL AND NEW."firmOwnerUserId" IS NULL THEN
    NEW."firmOwnerAuto" := true;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER organizations_firm_owner_cleared BEFORE UPDATE OF "firmOwnerUserId" ON "organizations"
FOR EACH ROW EXECUTE FUNCTION organizations_firm_owner_cleared();

-- The rule of server/src/firm-owner.ts (`settledFirmOwner`), for every writer of memberships.
CREATE FUNCTION settle_firm_owner(firm uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  o RECORD;
  next_owner uuid;
BEGIN
  SELECT "ownerUserId", "personalOwnerUserId", "firmOwnerUserId", "firmOwnerAuto" INTO o FROM "organizations" WHERE "id" = firm;
  IF NOT FOUND OR o."ownerUserId" IS NOT NULL OR o."personalOwnerUserId" IS NOT NULL THEN RETURN; END IF;
  IF o."firmOwnerUserId" IS NULL AND NOT o."firmOwnerAuto" THEN RETURN; END IF;
  -- The firm's row lock queues two changes; the reads below see what the other committed.
  SELECT "firmOwnerUserId" INTO o."firmOwnerUserId" FROM "organizations" WHERE "id" = firm FOR NO KEY UPDATE;
  IF o."firmOwnerUserId" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "memberships" m WHERE m."organizationId" = firm AND m."userId" = o."firmOwnerUserId"
      AND (m."role" = 'OWNER' OR NOT EXISTS (SELECT 1 FROM "memberships" p WHERE p."organizationId" = firm AND p."role" = 'OWNER'))
  ) THEN RETURN; END IF;
  SELECT m."userId" INTO next_owner FROM "memberships" m JOIN "users" u ON u."id" = m."userId"
  WHERE m."organizationId" = firm
  ORDER BY (m."role" <> 'OWNER'), (u."status" <> 'ACTIVE' OR u."deleteAfter" IS NOT NULL), u."createdAt", u."id"::text
  LIMIT 1;
  IF next_owner IS NOT DISTINCT FROM o."firmOwnerUserId" THEN RETURN; END IF;
  UPDATE "organizations" SET "firmOwnerUserId" = next_owner, "firmOwnerAuto" = (next_owner IS NULL) WHERE "id" = firm;
  IF next_owner IS NULL THEN RETURN; END IF;
  INSERT INTO "audit_events" ("id", "organizationId", "actorType", "actorId", "action", "entityType", "entityId", "metadata", "createdAt")
  VALUES (
    gen_random_uuid(), firm, 'SYSTEM', NULL,
    CASE WHEN o."firmOwnerUserId" IS NULL THEN 'organization.owner_assigned' ELSE 'organization.owner_transferred' END,
    'organization', firm::text,
    jsonb_strip_nulls(jsonb_build_object(
      'toUserId', next_owner,
      'reason', CASE WHEN o."firmOwnerUserId" IS NULL THEN 'had_none' ELSE 'owner_left' END,
      -- Never name an account that no longer exists: the account deletion scrubs it from the log.
      'fromUserId', (SELECT u."id" FROM "users" u WHERE u."id" = o."firmOwnerUserId")
    )),
    timezone('UTC', now())
  );
END $$;

CREATE FUNCTION memberships_settle_firm_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM settle_firm_owner(OLD."organizationId"); END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW."organizationId" <> OLD."organizationId") THEN
    PERFORM settle_firm_owner(NEW."organizationId");
  END IF;
  RETURN NULL;
END $$;

-- Deferred: a change of several rows (a Malafat sync, a team switch) is judged once it is whole.
CREATE CONSTRAINT TRIGGER memberships_settle_firm_owner AFTER INSERT OR UPDATE OR DELETE ON "memberships"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION memberships_settle_firm_owner();
