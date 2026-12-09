-- MUT-1416 (epic MUT-1401, ADR-489): a business profile's line of business. Additive: one enum and one NOT NULL column with a
-- constant default (metadata-only in Postgres 11+, no rewrite); every existing row becomes SERVICES.
-- To revert: ALTER TABLE "profile_tax_identities" DROP COLUMN "activity"; DROP TYPE "ProfileActivity";

CREATE TYPE "ProfileActivity" AS ENUM ('SERVICES', 'LIBERAL_PROFESSION');
ALTER TABLE "profile_tax_identities" ADD COLUMN "activity" "ProfileActivity" NOT NULL DEFAULT 'SERVICES';
