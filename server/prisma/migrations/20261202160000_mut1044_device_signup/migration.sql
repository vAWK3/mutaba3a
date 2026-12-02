-- MUT-1044 (ADR-378, epic MUT-579): an account the phone creates from an emailed code is marked, so later emailed codes
-- still reach it although its password is a random one nobody chose. Additive: one nullable column, no backfill (every
-- existing account is NULL). Old code ignores it.
-- Rollback: ALTER TABLE "users" DROP COLUMN "signedUpVia";

-- AlterTable
ALTER TABLE "users" ADD COLUMN "signedUpVia" VARCHAR(16);
