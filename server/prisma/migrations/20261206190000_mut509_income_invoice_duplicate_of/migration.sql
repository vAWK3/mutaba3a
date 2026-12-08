-- MUT-509 (epic MUT-1294, ADR-448 amendment): the earlier live inbox item with the same file, stored on the item when
-- it is completed, so the portal's and the phone's lists show a duplicate after a reload. Additive: one nullable column;
-- old code never reads it, and items completed before it stay null.
-- Rollback: ALTER TABLE "income_invoices" DROP COLUMN "duplicateOf";

ALTER TABLE "income_invoices" ADD COLUMN "duplicateOf" UUID;
