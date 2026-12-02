-- MUT-762 (accountant desk v2, part D): a phone number on the person, and the accountant's own phone note on a client's
-- grant. Both additive and nullable: old code ignores them.
-- Rollback: ALTER TABLE "users" DROP COLUMN "phone"; ALTER TABLE "accountant_grants" DROP COLUMN "contactPhone";

-- AlterTable
ALTER TABLE "users" ADD COLUMN "phone" VARCHAR(32);

-- AlterTable
ALTER TABLE "accountant_grants" ADD COLUMN "contactPhone" VARCHAR(32);
