-- MUT-1621 (epic MUT-1400): a customer is a Person or a Business; a business carries a contact name printed "Attn" on issued
-- documents; a profile may offer the Send drawer right after issuing. Additive: one enum, a NOT NULL column with a constant
-- default (metadata-only), a nullable column, and a NOT NULL boolean with a constant default.
-- Backfill: BUSINESS where the tax number is a company number (9 digits starting 51, 52 or 58), else PERSON.
-- To revert: ALTER TABLE "customers" DROP COLUMN "kind", DROP COLUMN "contactName"; DROP TYPE "CustomerKind";
--            ALTER TABLE "issuer_details" DROP COLUMN "offerSendAfterIssue";

CREATE TYPE "CustomerKind" AS ENUM ('PERSON', 'BUSINESS');
ALTER TABLE "customers" ADD COLUMN "kind" "CustomerKind" NOT NULL DEFAULT 'PERSON';
ALTER TABLE "customers" ADD COLUMN "contactName" VARCHAR(120);
ALTER TABLE "issuer_details" ADD COLUMN "offerSendAfterIssue" BOOLEAN NOT NULL DEFAULT false;

UPDATE "customers" SET "kind" = 'BUSINESS' WHERE "taxId" ~ '^(51|52|58)[0-9]{7}$';
