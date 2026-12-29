-- MUT-2419 (ADR-785): the tax a business with no country layer charges: its name and default rate. Both null = it charges none.
-- Additive: two nullable columns. Down: ALTER TABLE "issuer_details" DROP CONSTRAINT "issuer_details_tax_whole", DROP COLUMN "taxName", DROP COLUMN "taxRateBasisPoints";
ALTER TABLE "issuer_details" ADD COLUMN "taxName" VARCHAR(40), ADD COLUMN "taxRateBasisPoints" INTEGER;
ALTER TABLE "issuer_details" ADD CONSTRAINT "issuer_details_tax_whole" CHECK (
  ("taxName" IS NULL) = ("taxRateBasisPoints" IS NULL) AND ("taxRateBasisPoints" IS NULL OR "taxRateBasisPoints" BETWEEN 0 AND 10000)
);
