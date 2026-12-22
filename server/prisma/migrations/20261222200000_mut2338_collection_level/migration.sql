-- MUT-2338 (epic MUT-2321): the per-customer collection level. Additive: two nullable columns, no backfill; null reads
-- the policy's default. The older revision never reads them, and every row it writes stays valid.
-- Rollback: ALTER TABLE "customers" DROP COLUMN "collectionLevel";
--           ALTER TABLE "collection_policies" DROP COLUMN "defaultLevel";

ALTER TABLE "customers" ADD COLUMN "collectionLevel" VARCHAR(10);
ALTER TABLE "customers" ADD CONSTRAINT "customers_collectionLevel_check" CHECK ("collectionLevel" IS NULL OR "collectionLevel" IN ('REMINDERS', 'ESCALATE'));

ALTER TABLE "collection_policies" ADD COLUMN "defaultLevel" VARCHAR(10);
ALTER TABLE "collection_policies" ADD CONSTRAINT "collection_policies_defaultLevel_check" CHECK ("defaultLevel" IS NULL OR "defaultLevel" IN ('REMINDERS', 'ESCALATE'));
