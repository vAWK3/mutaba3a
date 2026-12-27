-- MUT-2571: a month charged at its price's minimum says so (billing engine port 0.10.0). Additive: null on every charge there is.
-- The rest of ports 0.8.0 to 0.10.0 (moved grants, planned lines, setup fees) is in "suite_orgs"."state", which has no columns to add.
--
-- Rollback: ALTER TABLE "suite_charges" DROP COLUMN "minimumMinor";

ALTER TABLE "suite_charges" ADD COLUMN "minimumMinor" INTEGER;
