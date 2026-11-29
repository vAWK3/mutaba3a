-- MUT-950 (epic MUT-949): plan limits as data. Additive only: one new table and one nullable column; nothing reads them
-- until the resolver ships in the same release, and with no rows every limit is the code value, so old and new code run together.
-- Rollback: DROP TABLE "plan_limit_changes"; ALTER TABLE "users" DROP COLUMN "planLimitsSeenAt";

-- AlterTable
ALTER TABLE "users" ADD COLUMN "planLimitsSeenAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "plan_limit_changes" (
    "id" UUID NOT NULL,
    "plan" VARCHAR(16) NOT NULL,
    "field" VARCHAR(24) NOT NULL,
    "value" INTEGER NOT NULL,
    "previousValue" INTEGER NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "createdBy" VARCHAR(80) NOT NULL,
    "batchId" UUID NOT NULL,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "plan_limit_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plan_limit_changes_plan_field_effectiveFrom_idx" ON "plan_limit_changes"("plan", "field", "effectiveFrom");
