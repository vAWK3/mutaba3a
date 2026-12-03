-- MUT-1102 (epic MUT-1101, ADR-381): the pilot-end notices, one per recipient, pilot grant, stage and channel. Additive: one new table. Old code ignores it.
-- Rollback: DROP TABLE "pilot_end_notices";

-- CreateTable
CREATE TABLE "pilot_end_notices" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "grantId" UUID NOT NULL,
    "stage" VARCHAR(16) NOT NULL,
    "channel" VARCHAR(8) NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "reason" VARCHAR(64),
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pilot_end_notices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pilot_end_notices_stage_check" CHECK ("stage" IN ('d30', 'd14', 'd7', 'd1', 'end', 'grace_over')),
    CONSTRAINT "pilot_end_notices_channel_check" CHECK ("channel" IN ('MAIL', 'PUSH')),
    CONSTRAINT "pilot_end_notices_outcome_check" CHECK ("outcome" IN ('sent', 'skipped', 'capped', 'failed', 'suppressed'))
);

-- CreateIndex
CREATE UNIQUE INDEX "pilot_end_notices_userId_grantId_stage_channel_key" ON "pilot_end_notices"("userId", "grantId", "stage", "channel");

-- CreateIndex
CREATE INDEX "pilot_end_notices_grantId_idx" ON "pilot_end_notices"("grantId");

-- AddForeignKey
ALTER TABLE "pilot_end_notices" ADD CONSTRAINT "pilot_end_notices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pilot_end_notices" ADD CONSTRAINT "pilot_end_notices_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "entitlement_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
