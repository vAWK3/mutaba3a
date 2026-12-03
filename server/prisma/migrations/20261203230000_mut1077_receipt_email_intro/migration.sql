-- MUT-1077 (epic MUT-1067): the receipts-by-email first-run card dismissed, once per person. Additive: one nullable column.
-- Rollback: ALTER TABLE "users" DROP COLUMN "receiptEmailIntroSeenAt";

ALTER TABLE "users" ADD COLUMN "receiptEmailIntroSeenAt" TIMESTAMP(3);
