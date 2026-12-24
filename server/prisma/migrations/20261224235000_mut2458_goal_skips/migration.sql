-- MUT-2458 (epic MUT-2446, ADR-750): a skipped month, and the last day the person said the money is still set aside.
-- Additive: one nullable column, and two checks widened (every row already there passes). No backfill.
-- Rollback: DELETE FROM "savings_goal_entries" WHERE "kind" = 'SKIP'; then the two checks as MUT-2456 made them, and
-- ALTER TABLE "savings_goals" DROP COLUMN "stillSetAsideOn";

ALTER TABLE "savings_goals" ADD COLUMN "stillSetAsideOn" VARCHAR(10);

ALTER TABLE "savings_goal_entries"
    DROP CONSTRAINT "savings_goal_entries_kind_check",
    DROP CONSTRAINT "savings_goal_entries_sign_check",
    ADD CONSTRAINT "savings_goal_entries_kind_check" CHECK ("kind" IN ('MONTH', 'ADD', 'TAKE_OUT', 'SKIP')),
    ADD CONSTRAINT "savings_goal_entries_sign_check" CHECK (
        ("kind" = 'TAKE_OUT' AND "amountMinor" < 0)
        OR ("kind" = 'SKIP' AND "amountMinor" = 0 AND "originalMinor" IS NULL)
        OR ("kind" IN ('MONTH', 'ADD') AND "amountMinor" > 0)
    );
