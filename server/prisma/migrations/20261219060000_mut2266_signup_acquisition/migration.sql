-- MUT-2266 (epic MUT-2248, ADR-703): the site page that brought a sign-up. ADDITIVE ONLY: two nullable JSONB columns,
-- no default, no backfill, no index, no lock beyond the catalog update (Postgres adds a nullable column without a rewrite).
-- Enums only (validated by server/src/analytics/site-acquisition.ts); never a referrer, URL, IP or free text.
ALTER TABLE "account_setup_tokens" ADD COLUMN "acquisition" JSONB;
ALTER TABLE "users" ADD COLUMN "acquisition" JSONB;
