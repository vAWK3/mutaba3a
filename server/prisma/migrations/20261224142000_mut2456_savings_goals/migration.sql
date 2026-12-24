-- MUT-2456 (epic MUT-2446, ADR-750): what a person saves for, and the money set aside. On their You profile only.
-- Additive: two new empty tables; the older revision never reads them. No backfill.
-- Rollback: DROP TABLE "savings_goal_entries", "savings_goals";

CREATE TABLE "savings_goals" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "targetMinor" BIGINT NOT NULL,
    "openingMinor" BIGINT NOT NULL,
    "targetDate" VARCHAR(10),
    "monthlyMinor" BIGINT,
    "planFrom" VARCHAR(7) NOT NULL,
    "status" VARCHAR(8) NOT NULL,
    "position" INTEGER NOT NULL,
    "boughtExpenseId" UUID,
    "boughtRate" DECIMAL(18,8),
    "boughtRateDate" VARCHAR(10),
    "closedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "savings_goals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "savings_goals_status_check" CHECK ("status" IN ('ACTIVE', 'PAUSED', 'CLOSED')),
    CONSTRAINT "savings_goals_closed_check" CHECK (("status" = 'CLOSED') = ("closedAt" IS NOT NULL)),
    CONSTRAINT "savings_goals_amounts_check" CHECK ("targetMinor" > 0 AND "openingMinor" >= 0 AND ("monthlyMinor" IS NULL OR "monthlyMinor" > 0)),
    CONSTRAINT "savings_goals_plan_check" CHECK ("targetDate" IS NULL OR "monthlyMinor" IS NULL),
    CONSTRAINT "savings_goals_rate_check" CHECK (("boughtRate" IS NULL) = ("boughtRateDate" IS NULL))
);

CREATE INDEX "savings_goals_organizationId_idx" ON "savings_goals"("organizationId");
-- An expense pays for one goal at most.
CREATE UNIQUE INDEX "savings_goals_boughtExpenseId_key" ON "savings_goals"("boughtExpenseId");

ALTER TABLE "savings_goals" ADD CONSTRAINT "savings_goals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "savings_goals" ADD CONSTRAINT "savings_goals_boughtExpenseId_fkey" FOREIGN KEY ("boughtExpenseId") REFERENCES "expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "savings_goal_entries" (
    "id" UUID NOT NULL,
    "goalId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "occurredOn" VARCHAR(10) NOT NULL,
    "originalCurrency" VARCHAR(3),
    "originalMinor" BIGINT,
    "rate" DECIMAL(18,8),
    "rateDate" VARCHAR(10),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "savings_goal_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "savings_goal_entries_kind_check" CHECK ("kind" IN ('MONTH', 'ADD', 'TAKE_OUT')),
    CONSTRAINT "savings_goal_entries_sign_check" CHECK (("kind" = 'TAKE_OUT' AND "amountMinor" < 0) OR ("kind" <> 'TAKE_OUT' AND "amountMinor" > 0)),
    CONSTRAINT "savings_goal_entries_original_check" CHECK (num_nonnulls("originalCurrency", "originalMinor", "rate", "rateDate") IN (0, 4))
);

CREATE INDEX "savings_goal_entries_organizationId_occurredOn_idx" ON "savings_goal_entries"("organizationId", "occurredOn" DESC);
CREATE INDEX "savings_goal_entries_goalId_idx" ON "savings_goal_entries"("goalId");

ALTER TABLE "savings_goal_entries" ADD CONSTRAINT "savings_goal_entries_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "savings_goals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "savings_goal_entries" ADD CONSTRAINT "savings_goal_entries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
