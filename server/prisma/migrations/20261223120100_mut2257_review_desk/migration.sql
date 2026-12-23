-- MUT-2257 (epic MUT-2250, ADR-661): the accountant review desk. Additive only.
--   support_threads   kind `review` needs no organization (the CHECK is replaced in one statement)
--   review_items      one per review thread (id = thread id), its status derived from the decisions
--   review_versions   immutable once sent (trigger), content hash over body + files
--   review_decisions  append-only (triggers refuse UPDATE, DELETE and TRUNCATE)
--   review_events     append-only audit (the same triggers)
--   reviewer_profiles the reviewer's public name and title, and when he consented to show them
-- Down: down.sql beside this file (manual; prisma migrate has no down).

ALTER TABLE "support_threads" DROP CONSTRAINT "support_threads_profile_kind_check",
ADD CONSTRAINT "support_threads_profile_kind_check" CHECK ("kind" IN ('support', 'review') OR "organizationId" IS NOT NULL);

-- CreateTable
CREATE TABLE "review_items" (
    "threadId" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "contentKind" VARCHAR(12),
    "title" JSONB NOT NULL,
    "contextUrl" VARCHAR(300),
    "ticketKey" VARCHAR(20),
    "options" JSONB NOT NULL,
    "status" VARCHAR(14) NOT NULL,
    "reviewerUserId" UUID,
    "createdVia" VARCHAR(8) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "review_items_pkey" PRIMARY KEY ("threadId")
);

-- CreateTable
CREATE TABLE "review_versions" (
    "id" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "n" INTEGER NOT NULL,
    "body" JSONB NOT NULL,
    "whatChanged" JSONB,
    "files" JSONB NOT NULL,
    "contentHash" VARCHAR(64) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "review_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_decisions" (
    "id" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "outcome" VARCHAR(14) NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "optionKey" VARCHAR(40),
    "text" TEXT,
    "reviewerUserId" UUID,
    "reviewerPublic" JSONB,
    "recordedByUserId" UUID,
    "saidOn" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "review_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_events" (
    "id" UUID NOT NULL,
    "itemId" UUID,
    "action" VARCHAR(24) NOT NULL,
    "actorKind" VARCHAR(12) NOT NULL,
    "actorId" UUID,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "review_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviewer_profiles" (
    "userId" UUID NOT NULL,
    "names" JSONB NOT NULL,
    "titles" JSONB NOT NULL,
    "nameShownConsentedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reviewer_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "review_items_reviewerUserId_status_idx" ON "review_items"("reviewerUserId", "status");

-- CreateIndex
CREATE INDEX "review_items_status_updatedAt_idx" ON "review_items"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "review_items_ticketKey_idx" ON "review_items"("ticketKey");

-- CreateIndex
CREATE UNIQUE INDEX "review_versions_itemId_n_key" ON "review_versions"("itemId", "n");

-- CreateIndex
CREATE INDEX "review_decisions_itemId_createdAt_idx" ON "review_decisions"("itemId", "createdAt");

-- CreateIndex
CREATE INDEX "review_decisions_outcome_createdAt_idx" ON "review_decisions"("outcome", "createdAt");

-- CreateIndex
CREATE INDEX "review_events_itemId_createdAt_idx" ON "review_events"("itemId", "createdAt");

-- CreateIndex
CREATE INDEX "review_events_action_createdAt_idx" ON "review_events"("action", "createdAt");

-- AddForeignKey
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "support_threads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_reviewerUserId_fkey" FOREIGN KEY ("reviewerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_versions" ADD CONSTRAINT "review_versions_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "review_items"("threadId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "review_items"("threadId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "review_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_events" ADD CONSTRAINT "review_events_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "review_items"("threadId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviewer_profiles" ADD CONSTRAINT "reviewer_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Closed sets, as CHECKs (the columns are text so a new value is a migration, never a silent write).
ALTER TABLE "review_items"
ADD CONSTRAINT "review_items_kind_check" CHECK ("kind" IN ('question', 'content')),
ADD CONSTRAINT "review_items_content_kind_check" CHECK (("kind" = 'content') = ("contentKind" IS NOT NULL) AND ("contentKind" IS NULL OR "contentKind" IN ('help_page', 'post', 'calculator'))),
ADD CONSTRAINT "review_items_status_check" CHECK ("status" IN ('open', 'to_confirm', 'answered', 'approved', 'changes_asked', 'closed')),
ADD CONSTRAINT "review_items_created_via_check" CHECK ("createdVia" IN ('operator', 'agent')),
ADD CONSTRAINT "review_items_context_url_check" CHECK ("contextUrl" IS NULL OR "contextUrl" LIKE 'https://%');
ALTER TABLE "review_versions" ADD CONSTRAINT "review_versions_n_check" CHECK ("n" >= 1);
ALTER TABLE "review_decisions"
ADD CONSTRAINT "review_decisions_outcome_check" CHECK ("outcome" IN ('answered', 'approved', 'changes_asked', 'confirmed', 'corrected')),
ADD CONSTRAINT "review_decisions_source_check" CHECK ("source" IN ('reviewer', 'meeting')),
ADD CONSTRAINT "review_decisions_meeting_check" CHECK ("source" = 'reviewer' OR ("outcome" = 'answered' AND "saidOn" IS NOT NULL));
ALTER TABLE "review_events" ADD CONSTRAINT "review_events_actor_kind_check" CHECK ("actorKind" IN ('user', 'operator', 'admin_token', 'system'));

-- Append-only. The account purge alone may null a person's id on these rows, with SET LOCAL mutaba3a.review_bypass = 'on'
-- inside its own transaction (prisma.ts purgeAccount); nothing may delete them. TRUNCATE skips row triggers, so it gets a
-- statement trigger of its own.
CREATE FUNCTION "review_refuse_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_setting('mutaba3a.review_bypass', true) = 'on' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'review records are append-only: % on % refused (MUT-2257)', TG_OP, TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER "review_decisions_append_only" BEFORE UPDATE OR DELETE ON "review_decisions" FOR EACH ROW EXECUTE FUNCTION "review_refuse_change"();
CREATE TRIGGER "review_decisions_no_truncate" BEFORE TRUNCATE ON "review_decisions" FOR EACH STATEMENT EXECUTE FUNCTION "review_refuse_change"();
CREATE TRIGGER "review_events_append_only" BEFORE UPDATE OR DELETE ON "review_events" FOR EACH ROW EXECUTE FUNCTION "review_refuse_change"();
CREATE TRIGGER "review_events_no_truncate" BEFORE TRUNCATE ON "review_events" FOR EACH STATEMENT EXECUTE FUNCTION "review_refuse_change"();

-- A sent version is frozen: its body, files and hash never change, and it is never deleted. Before it is sent, it may be
-- edited (a draft).
CREATE FUNCTION "review_version_frozen"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."sentAt" IS NOT NULL THEN RAISE EXCEPTION 'a sent review version cannot be deleted (MUT-2257)'; END IF;
    RETURN OLD;
  END IF;
  IF OLD."sentAt" IS NOT NULL AND (NEW."body" IS DISTINCT FROM OLD."body" OR NEW."files" IS DISTINCT FROM OLD."files" OR NEW."contentHash" IS DISTINCT FROM OLD."contentHash" OR NEW."whatChanged" IS DISTINCT FROM OLD."whatChanged" OR NEW."n" IS DISTINCT FROM OLD."n" OR NEW."itemId" IS DISTINCT FROM OLD."itemId" OR NEW."sentAt" IS DISTINCT FROM OLD."sentAt") THEN
    RAISE EXCEPTION 'a sent review version is immutable (MUT-2257)';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "review_versions_frozen" BEFORE UPDATE OR DELETE ON "review_versions" FOR EACH ROW EXECUTE FUNCTION "review_version_frozen"();
