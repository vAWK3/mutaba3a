-- MUT-1281 (epic MUT-1277, ADR-564): the journal. Additive: three tables, two enums, two functions and four triggers.
CREATE TYPE "GlEntryKind" AS ENUM ('SOURCE', 'REVERSAL', 'MANUAL', 'OPENING', 'YEAR_CLOSE', 'PARTNER');

CREATE TYPE "GlActorType" AS ENUM ('USER', 'ACCOUNTANT', 'SYSTEM', 'PARTNER');

CREATE TABLE "gl_entries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "entryDate" VARCHAR(10) NOT NULL,
    "kind" "GlEntryKind" NOT NULL,
    "sourceType" VARCHAR(32),
    "sourceId" UUID,
    "sourceVersion" INTEGER,
    "sourceKey" VARCHAR(96),
    "fingerprint" VARCHAR(64),
    "reversalOfId" UUID,
    "documentRef" UUID,
    "memo" VARCHAR(500),
    "actorType" "GlActorType" NOT NULL,
    "actorId" UUID,
    "partnerEventId" UUID,
    "postedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gl_entries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "gl_lines" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "entryDate" VARCHAR(10) NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "accountId" UUID NOT NULL,
    "debitMinor" BIGINT NOT NULL,
    "creditMinor" BIGINT NOT NULL,
    "originalMinor" BIGINT NOT NULL,
    "originalCurrency" VARCHAR(3) NOT NULL,
    "rate" DECIMAL(18,8) NOT NULL,
    "rateSource" VARCHAR(16),
    "rateDate" VARCHAR(10),
    "customerId" UUID,
    "vendorId" UUID,
    "projectId" UUID,
    "employeeId" UUID,
    "paymentAccountId" UUID,
    "branchKey" VARCHAR(64),
    "deviceKey" VARCHAR(64),
    "memo" VARCHAR(500),

    CONSTRAINT "gl_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "gl_entry_counters" (
    "organizationId" UUID NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "next" INTEGER NOT NULL,

    CONSTRAINT "gl_entry_counters_pkey" PRIMARY KEY ("organizationId","fiscalYear")
);

CREATE UNIQUE INDEX "gl_entries_reversalOfId_key" ON "gl_entries"("reversalOfId");

CREATE INDEX "gl_entries_organizationId_entryDate_number_idx" ON "gl_entries"("organizationId", "entryDate", "number");

CREATE INDEX "gl_entries_organizationId_sourceType_sourceId_idx" ON "gl_entries"("organizationId", "sourceType", "sourceId");

CREATE UNIQUE INDEX "gl_entries_organizationId_fiscalYear_number_key" ON "gl_entries"("organizationId", "fiscalYear", "number");

CREATE UNIQUE INDEX "gl_entries_organizationId_sourceKey_key" ON "gl_entries"("organizationId", "sourceKey");

CREATE INDEX "gl_lines_organizationId_accountId_entryDate_idx" ON "gl_lines"("organizationId", "accountId", "entryDate");

CREATE INDEX "gl_lines_accountId_idx" ON "gl_lines"("accountId");

CREATE UNIQUE INDEX "gl_lines_entryId_lineNo_key" ON "gl_lines"("entryId", "lineNo");

ALTER TABLE "gl_entries" ADD CONSTRAINT "gl_entries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "gl_entries" ADD CONSTRAINT "gl_entries_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "gl_entries"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "gl_lines" ADD CONSTRAINT "gl_lines_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "gl_entries"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "gl_lines" ADD CONSTRAINT "gl_lines_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "gl_lines" ADD CONSTRAINT "gl_lines_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "gl_accounts"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "gl_entry_counters" ADD CONSTRAINT "gl_entry_counters_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Exactly one of debit and credit is above zero; the original amount is what the money was.
ALTER TABLE "gl_lines" ADD CONSTRAINT "gl_lines_one_side" CHECK (("debitMinor" > 0 AND "creditMinor" = 0) OR ("creditMinor" > 0 AND "debitMinor" = 0));
ALTER TABLE "gl_lines" ADD CONSTRAINT "gl_lines_original_above_zero" CHECK ("originalMinor" > 0 AND "rate" > 0);
ALTER TABLE "gl_entries" ADD CONSTRAINT "gl_entries_fiscal_year" CHECK ("fiscalYear" = substr("entryDate", 1, 4)::int);
ALTER TABLE "gl_entries" ADD CONSTRAINT "gl_entries_reversal_names_its_entry" CHECK (("kind" = 'REVERSAL') = ("reversalOfId" IS NOT NULL));

-- Checked at commit: an entry has at least two lines, its debits equal its credits, and its lines carry its date and profile.
CREATE FUNCTION gl_assert_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entry uuid;
  lines int;
  difference numeric;
  astray int;
BEGIN
  IF TG_TABLE_NAME = 'gl_entries' THEN entry := NEW."id"; ELSE entry := NEW."entryId"; END IF;
  SELECT count(*), coalesce(sum(l."debitMinor") - sum(l."creditMinor"), 0), count(*) FILTER (WHERE l."organizationId" <> e."organizationId" OR l."entryDate" <> e."entryDate")
    INTO lines, difference, astray
    FROM "gl_lines" l JOIN "gl_entries" e ON e."id" = l."entryId" WHERE l."entryId" = entry;
  IF lines < 2 THEN RAISE EXCEPTION 'gl_entries: an entry has at least two lines' USING ERRCODE = 'check_violation'; END IF;
  IF difference <> 0 THEN RAISE EXCEPTION 'gl_entries: debits and credits differ' USING ERRCODE = 'check_violation'; END IF;
  IF astray > 0 THEN RAISE EXCEPTION 'gl_lines: a line has its entry''s date and profile' USING ERRCODE = 'check_violation'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER gl_entries_balanced AFTER INSERT ON "gl_entries" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gl_assert_balanced();
CREATE CONSTRAINT TRIGGER gl_lines_balanced AFTER INSERT ON "gl_lines" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gl_assert_balanced();

-- A posted entry never changes. Only the profile purge (SET LOCAL app.gl_purge = 'on') deletes one or forgets who posted it.
CREATE FUNCTION gl_refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.gl_purge', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION '% is INSERT-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER gl_entries_immutable BEFORE UPDATE OR DELETE ON "gl_entries" FOR EACH ROW EXECUTE FUNCTION gl_refuse_change();
CREATE TRIGGER gl_lines_immutable BEFORE UPDATE OR DELETE ON "gl_lines" FOR EACH ROW EXECUTE FUNCTION gl_refuse_change();
