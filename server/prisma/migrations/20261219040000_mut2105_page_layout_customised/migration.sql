-- MUT-2298 (epic MUT-2105, ADR-700 d1): whether an owner saved the business profile's page layout. Additive: one
-- column with a default, no backfill (every existing row stays false, so every PDF prints as today). The older revision
-- never reads it. Runs before the revision that writes it serves (before-release.md).
-- Rollback: ALTER TABLE "business_brand" DROP COLUMN "pageLayoutCustomised";

ALTER TABLE "business_brand" ADD COLUMN "pageLayoutCustomised" BOOLEAN NOT NULL DEFAULT false;
