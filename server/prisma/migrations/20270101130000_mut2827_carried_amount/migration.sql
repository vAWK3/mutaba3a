-- MUT-2827: what Stripe carries over from a bill too small to charge, so the next bill says it before the card is asked.
-- Additive. An older server leaves the columns at 0 and doesn't record what it carries: the next bill is then held, not charged.
-- Rollback: the server first, then drop the three columns; only while no account has one above 0.
ALTER TABLE "suite_accounts" ADD COLUMN "carriedMinor" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "suite_documents" ADD COLUMN "carriedMinor" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "suite_payments" ADD COLUMN "carriedMinor" INTEGER NOT NULL DEFAULT 0;
