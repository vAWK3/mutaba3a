-- MUT-1853 (epic MUT-1401, ADR-541): tax details required.
-- Q4: when a bookkeeper last reminded the owners to complete the profile's tax details (at most once a day).
ALTER TABLE "profile_tax_identities" ADD COLUMN "ownerRemindedAt" TIMESTAMP(3);
