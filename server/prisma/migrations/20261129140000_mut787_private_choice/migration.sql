-- MUT-787 (ADR-363): the private signup choice, so /v1/me roles.choiceMade can tell "chose private" from "never chose"
-- (the phone asks the choice only when no choice is recorded). Additive and nullable: old code ignores it.
-- Rollback: ALTER TABLE "users" DROP COLUMN "privateChosenAt";

-- AlterTable
ALTER TABLE "users" ADD COLUMN "privateChosenAt" TIMESTAMP(3);
