-- MUT-1866 (epic MUT-566, ADR-544): a client's country (ISO 3166-1 alpha-2). Additive and nullable: null = the issuer's
-- country, so every existing client is unchanged and old code ignores the column.
-- Rollback: ALTER TABLE "customers" DROP COLUMN "country";

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "country" VARCHAR(2);
