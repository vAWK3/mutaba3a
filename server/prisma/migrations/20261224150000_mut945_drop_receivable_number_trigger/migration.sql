-- contract-after: api@0.40.0
-- MUT-945 (TD-272): MUT-478's trigger numbered receivables that the revision before it inserted without a number. Every
-- revision since sends one, so the trigger has had nothing to do. A missing number is now refused (NOT NULL).
--
-- Rollback: run the CREATE FUNCTION and CREATE TRIGGER of 20261027160000_mut478_receivable_numbers again.

DROP TRIGGER IF EXISTS "receivables_assign_number" ON "receivables";
DROP FUNCTION IF EXISTS "receivables_assign_number"();
