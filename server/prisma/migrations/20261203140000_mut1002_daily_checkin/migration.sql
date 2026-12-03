-- MUT-1002 (ADR-385): the daily check-in's send log. One row per person, local day and channel; no body, no address.
-- Additive only: one enum, one new table (cascades with the user row, ADR-188). The check-in's settings live in
-- users.reminderPrefs (MUT-603's column), so nothing existing changes.
-- Rollback: DROP TABLE "daily_checkin_sends"; DROP TYPE "DailyCheckinChannel";

-- CreateEnum
CREATE TYPE "DailyCheckinChannel" AS ENUM ('PUSH', 'EMAIL');

-- CreateTable
CREATE TABLE "daily_checkin_sends" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "localDate" VARCHAR(10) NOT NULL,
    "channel" "DailyCheckinChannel" NOT NULL,
    "result" VARCHAR(20) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_checkin_sends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "daily_checkin_sends_localDate_idx" ON "daily_checkin_sends"("localDate");

-- CreateIndex
CREATE UNIQUE INDEX "daily_checkin_sends_userId_localDate_channel_key" ON "daily_checkin_sends"("userId", "localDate", "channel");

-- AddForeignKey
ALTER TABLE "daily_checkin_sends" ADD CONSTRAINT "daily_checkin_sends_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

