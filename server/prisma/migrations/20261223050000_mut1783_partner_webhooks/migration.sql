-- MUT-1783 (ADR-519 d7): the partner outbox is also sent to the apps that registered an address.
--
-- integrations: where the app hears of changes, and what signs the notices (sealed; the replaced secret signs for a day).
-- partner_events: how the sending of each event goes. "nextAttemptAt" null = not queued: every event recorded before this,
-- and every event of a connection with no address. Additive; no row changes.
-- Rollback: DROP INDEX "partner_events_due_idx";
--   ALTER TABLE "partner_events" DROP COLUMN "attempts", DROP COLUMN "queuedAt", DROP COLUMN "nextAttemptAt", DROP COLUMN "deadAt", DROP COLUMN "lastStatus", DROP COLUMN "lastError";
--   ALTER TABLE "integrations" DROP COLUMN "webhookUrl", DROP COLUMN "webhookSecret", DROP COLUMN "webhookPreviousSecret", DROP COLUMN "webhookPreviousUntil";
ALTER TABLE "integrations"
  ADD COLUMN "webhookUrl" VARCHAR(2048),
  ADD COLUMN "webhookSecret" VARCHAR(255),
  ADD COLUMN "webhookPreviousSecret" VARCHAR(255),
  ADD COLUMN "webhookPreviousUntil" TIMESTAMP(3);
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_webhook_whole" CHECK (("webhookUrl" IS NULL) = ("webhookSecret" IS NULL));

ALTER TABLE "partner_events"
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "queuedAt" TIMESTAMP(3),
  ADD COLUMN "nextAttemptAt" TIMESTAMP(3),
  ADD COLUMN "deadAt" TIMESTAMP(3),
  ADD COLUMN "lastStatus" INTEGER,
  ADD COLUMN "lastError" VARCHAR(200);
-- Only what waits to be sent (Prisma can't declare a partial index).
CREATE INDEX "partner_events_due_idx" ON "partner_events"("nextAttemptAt") WHERE "nextAttemptAt" IS NOT NULL;
