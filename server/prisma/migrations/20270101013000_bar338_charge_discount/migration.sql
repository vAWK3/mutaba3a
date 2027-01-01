-- BAR-338: a charge made for less says the discount's percent and what it took off (billing engine port 0.14.0). Additive: null on every charge there is.
-- The discount itself is in "suite_orgs"."state", and a document's lines keep theirs in "suite_documents"."lines".
--
-- Rollback: the server first, then the columns. An older server charges the full price whatever discount is on.
--   ALTER TABLE "suite_charges" DROP COLUMN "discountPercent", DROP COLUMN "discountMinor";

ALTER TABLE "suite_charges" ADD COLUMN "discountPercent" INTEGER, ADD COLUMN "discountMinor" INTEGER;
