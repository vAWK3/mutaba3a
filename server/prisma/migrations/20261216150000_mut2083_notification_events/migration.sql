-- MUT-2083 (epic MUT-2041, ADR-631): the bell's list needs the server's reminder pushes with their profile and period,
-- and a person's read of a pending accountant request. The push ledger (moment_events) keeps neither.
-- Additive: a new table, empty, no backfill; the older revision never reads or writes it. No text, name or amount is kept.
-- Rollback: DROP TABLE "notification_events";

CREATE TABLE "notification_events" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "profileId" UUID,
    "kind" VARCHAR(24) NOT NULL,
    "eventKey" VARCHAR(160) NOT NULL,
    "subjectRef" VARCHAR(32),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "notification_events_userId_eventKey_key" ON "notification_events"("userId", "eventKey");
CREATE INDEX "notification_events_userId_createdAt_idx" ON "notification_events"("userId", "createdAt");

ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
