-- MUT-1647 (Basel 2026-12-14): the weekly AI-read limit's counter. Additive only: one new table, no data step (the
-- week starts empty on release day). A rollback ignores it.
--
--   usage_week_counters  (subjectKey, week, meter) → count; `week` is the Sunday (Asia/Jerusalem) that starts the
--                        calendar week. Written with the event and the month's counter in one transaction; kept 8 weeks.

-- CreateTable
CREATE TABLE "usage_week_counters" (
    "subjectKey" VARCHAR(64) NOT NULL,
    "week" CHAR(10) NOT NULL,
    "meter" VARCHAR(16) NOT NULL,
    "count" INTEGER NOT NULL,
    "plan" VARCHAR(16) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usage_week_counters_pkey" PRIMARY KEY ("subjectKey","week","meter")
);

-- CreateIndex
CREATE INDEX "usage_week_counters_week_meter_idx" ON "usage_week_counters"("week", "meter");
