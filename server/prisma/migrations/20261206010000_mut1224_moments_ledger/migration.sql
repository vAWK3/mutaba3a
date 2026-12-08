-- MUT-1224 (epic MUT-1222, ADR-441, ADR-442): the moments ledger and the operator's per-moment switch. Additive: three
-- new tables, nothing existing changes. Old code ignores them; per-ask state stays where it is (users.prompts,
-- organizations.prompts, consent_answers), so there is no data move.
-- moment_events: one row per shown/answered/sent/opened/goal/suppressed, per person, no content (deleted with the person).
-- moment_switches: the operator's on/off per moment (no row = on). moment_switch_changes: its append-only history.
-- Rollback: DROP TABLE "moment_switch_changes"; DROP TABLE "moment_switches"; DROP TABLE "moment_events";

-- CreateTable
CREATE TABLE "moment_events" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "profileId" UUID,
    "momentId" VARCHAR(64) NOT NULL,
    "class" VARCHAR(16) NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "channel" VARCHAR(12) NOT NULL,
    "answer" VARCHAR(16),
    "interrupting" BOOLEAN NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "clientEventId" VARCHAR(64) NOT NULL,
    "meta" JSONB,

    CONSTRAINT "moment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moment_switches" (
    "momentId" VARCHAR(64) NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updatedBy" VARCHAR(120) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "moment_switches_pkey" PRIMARY KEY ("momentId")
);

-- CreateTable
CREATE TABLE "moment_switch_changes" (
    "id" UUID NOT NULL,
    "momentId" VARCHAR(64) NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "changedBy" VARCHAR(120) NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "moment_switch_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "moment_events_userId_clientEventId_key" ON "moment_events"("userId", "clientEventId");

-- CreateIndex
CREATE INDEX "moment_events_userId_at_idx" ON "moment_events"("userId", "at");

-- CreateIndex
CREATE INDEX "moment_events_at_idx" ON "moment_events"("at");

-- CreateIndex
CREATE INDEX "moment_switch_changes_momentId_at_idx" ON "moment_switch_changes"("momentId", "at");

-- AddForeignKey
ALTER TABLE "moment_events" ADD CONSTRAINT "moment_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
