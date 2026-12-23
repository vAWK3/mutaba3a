-- MUT-1515 (epic MUT-1513, ADR-743): a profile's financial-year start month, its budgets, their lines and each line's history.
-- Additive: one column with a default and three new empty tables; the older revision never reads them. No backfill.
-- Rollback: DROP TABLE "budget_line_changes", "budget_lines", "budgets"; ALTER TABLE "organizations" DROP COLUMN "fiscalYearStartMonth";

ALTER TABLE "organizations" ADD COLUMN "fiscalYearStartMonth" SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_fiscalYearStartMonth_check" CHECK ("fiscalYearStartMonth" BETWEEN 1 AND 12);

CREATE TABLE "budgets" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "startMonth" SMALLINT NOT NULL,
    "status" VARCHAR(8) NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" UUID,
    "preparedByUserId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "budgets_startMonth_check" CHECK ("startMonth" BETWEEN 1 AND 12),
    CONSTRAINT "budgets_status_check" CHECK ("status" IN ('DRAFT', 'APPROVED')),
    CONSTRAINT "budgets_approved_check" CHECK (("status" = 'APPROVED') = ("approvedAt" IS NOT NULL))
);

CREATE UNIQUE INDEX "budgets_organizationId_fiscalYear_key" ON "budgets"("organizationId", "fiscalYear");

ALTER TABLE "budgets" ADD CONSTRAINT "budgets_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "budget_lines" (
    "id" UUID NOT NULL,
    "budgetId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "direction" VARCHAR(8) NOT NULL,
    "name" VARCHAR(80),
    "currency" VARCHAR(3) NOT NULL,
    "amounts" JSONB NOT NULL,
    "categoryId" UUID,
    "customerId" UUID,
    "projectId" UUID,
    "transferProfileId" UUID,
    "source" VARCHAR(16) NOT NULL,
    "createdByUserId" UUID,
    "createdByOffice" BOOLEAN NOT NULL DEFAULT false,
    "changedByUserId" UUID,
    "changedByOffice" BOOLEAN NOT NULL DEFAULT false,
    "changedAt" TIMESTAMP(3),
    "endedFrom" VARCHAR(7),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "budget_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "budget_lines_direction_check" CHECK ("direction" IN ('IN', 'OUT', 'TRANSFER')),
    CONSTRAINT "budget_lines_transfer_check" CHECK (("direction" = 'TRANSFER') = ("transferProfileId" IS NOT NULL)),
    CONSTRAINT "budget_lines_amounts_check" CHECK (jsonb_typeof("amounts") = 'object'),
    CONSTRAINT "budget_lines_ended_check" CHECK ("endedFrom" IS NULL OR "deletedAt" IS NOT NULL)
);

CREATE INDEX "budget_lines_budgetId_idx" ON "budget_lines"("budgetId");
CREATE INDEX "budget_lines_transferProfileId_idx" ON "budget_lines"("transferProfileId");
CREATE INDEX "budget_lines_organizationId_idx" ON "budget_lines"("organizationId");

ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- A transfer to a profile that is erased goes with it.
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_transferProfileId_fkey" FOREIGN KEY ("transferProfileId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "budget_line_changes" (
    "id" UUID NOT NULL,
    "lineId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID,
    "byOffice" BOOLEAN NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budget_line_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "budget_line_changes_lineId_at_idx" ON "budget_line_changes"("lineId", "at" DESC);

ALTER TABLE "budget_line_changes" ADD CONSTRAINT "budget_line_changes_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "budget_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "budget_line_changes" ADD CONSTRAINT "budget_line_changes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
