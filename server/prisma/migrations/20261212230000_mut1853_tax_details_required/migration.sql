-- MUT-1853 (epic MUT-1401, ADR-541): tax details required.
-- Q5: a business customer abroad carries its number's country (ISO 3166-1 alpha-2); null = home (Israel). No backfill:
-- every customer today is at home.
ALTER TABLE "customers" ADD COLUMN "taxIdCountry" VARCHAR(2);
-- Q4: when a bookkeeper last reminded the owners to complete the profile's tax details (at most once a day).
ALTER TABLE "profile_tax_identities" ADD COLUMN "ownerRemindedAt" TIMESTAMP(3);
