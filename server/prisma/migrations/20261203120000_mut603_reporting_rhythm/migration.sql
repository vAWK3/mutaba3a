-- MUT-603 (ADR-382, ADR-383): the owner's reporting rhythm on vat_period_settings, the soft-ask state of people and
-- profiles, and the person's reminder preferences.
-- Additive only: one enum, two columns on vat_period_settings (existing rows read setBy = ACCOUNTANT, which is who wrote
-- every one of them under MUT-782), three nullable JSON columns. Old code ignores them (rolling deploy safe).
-- Rollback: ALTER TABLE "vat_period_settings" DROP CONSTRAINT "vat_period_settings_recordsDueDay_check",
--   DROP COLUMN "recordsDueDay", DROP COLUMN "setBy"; DROP TYPE "VatPeriodSetBy";
--   ALTER TABLE "users" DROP COLUMN "prompts", DROP COLUMN "reminderPrefs"; ALTER TABLE "organizations" DROP COLUMN "prompts";

-- CreateEnum
CREATE TYPE "VatPeriodSetBy" AS ENUM ('ACCOUNTANT', 'OWNER', 'OWNER_UNSURE');

-- AlterTable (the default backfills every existing row: all were set by an accountant)
ALTER TABLE "vat_period_settings"
    ADD COLUMN "setBy" "VatPeriodSetBy" NOT NULL DEFAULT 'ACCOUNTANT',
    ADD COLUMN "recordsDueDay" INTEGER;

ALTER TABLE "vat_period_settings"
    ADD CONSTRAINT "vat_period_settings_recordsDueDay_check" CHECK ("recordsDueDay" IS NULL OR ("recordsDueDay" BETWEEN 1 AND 28));

-- AlterTable
ALTER TABLE "users"
    ADD COLUMN "prompts" JSONB,
    ADD COLUMN "reminderPrefs" JSONB;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN "prompts" JSONB;
