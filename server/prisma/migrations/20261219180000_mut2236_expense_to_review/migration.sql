-- MUT-2236 (epic MUT-2232, ADR-708): an expense an agent adds (MCP add_expense or file_inbox_entry into a profile) waits
-- To review until the person confirms it. Additive only: one enum value. Every existing row keeps its state; only
-- APPROVED rows count in money totals (MUT-307 §5.2), so a TO_REVIEW row counts nowhere by construction.
-- Order: this migration before the API that writes TO_REVIEW (the usual migrate-then-deploy). Old code never writes it.
-- Rollback: rows in TO_REVIEW must be confirmed (UPDATE ... SET "approval" = 'APPROVED') or deleted first; Postgres
--   cannot drop an enum value, so the value stays unused.

-- AlterEnum
ALTER TYPE "ExpenseApproval" ADD VALUE 'TO_REVIEW';
