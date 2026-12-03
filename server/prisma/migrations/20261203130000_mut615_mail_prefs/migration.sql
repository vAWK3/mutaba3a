-- MUT-615 (ADR-384): the mail categories a person turned off, `{ accountantNotices?, periodNotices?, dailyCheckin?: 'OFF' }`.
-- NULL = every category on. Existing accounts: NULL. Additive.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "mailPrefs" JSONB;
