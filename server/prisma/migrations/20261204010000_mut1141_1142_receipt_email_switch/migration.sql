-- MUT-1141 (receipts by email on/off for an account) and MUT-1142 (the first approved emailed receipt, once). Additive: two nullable columns.
-- Rollback: ALTER TABLE "users" DROP COLUMN "receiptEmailOffAt", DROP COLUMN "firstEmailReceiptApprovedAt";

ALTER TABLE "users" ADD COLUMN "receiptEmailOffAt" TIMESTAMP(3),
ADD COLUMN "firstEmailReceiptApprovedAt" TIMESTAMP(3);
