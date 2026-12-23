-- MUT-2257 down (manual: `prisma db execute --file`), then delete both migrations' rows from _prisma_migrations.
-- Review records are an audit trail: export them first (GET /admin/reviews/approved) if any exist.
DROP TABLE IF EXISTS "reviewer_profiles";
DROP TABLE IF EXISTS "review_events";
DROP TABLE IF EXISTS "review_decisions";
DROP TABLE IF EXISTS "review_versions";
DROP TABLE IF EXISTS "review_items";
DROP FUNCTION IF EXISTS "review_refuse_change"();
DROP FUNCTION IF EXISTS "review_version_frozen"();
DELETE FROM "support_threads" WHERE "kind" = 'review';
ALTER TABLE "support_threads" DROP CONSTRAINT "support_threads_profile_kind_check",
ADD CONSTRAINT "support_threads_profile_kind_check" CHECK ("kind" = 'support' OR "organizationId" IS NOT NULL);
ALTER TABLE "users" DROP COLUMN IF EXISTS "reviewerAt";
-- The enum value 'review' stays on "SupportThreadKind" (Postgres cannot drop one); nothing uses it.
