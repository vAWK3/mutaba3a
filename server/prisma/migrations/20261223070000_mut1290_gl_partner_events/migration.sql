-- MUT-1290 (epic MUT-1277, ADR-565): business events partner apps post into a profile's books. Additive.
CREATE TYPE "GlPartnerEventStatus" AS ENUM ('POSTED', 'HELD', 'REVERSED');

CREATE TABLE "gl_partner_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "eventId" VARCHAR(128) NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "schemaVersion" INTEGER NOT NULL,
    "occurredOn" VARCHAR(10) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "externalId" VARCHAR(80) NOT NULL,
    "label" VARCHAR(120),
    "branchKey" VARCHAR(64),
    "deviceKey" VARCHAR(64),
    "payload" JSONB NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "status" "GlPartnerEventStatus" NOT NULL,
    "heldRoles" TEXT[] NOT NULL,
    "entryId" UUID,
    "supersedesId" UUID,
    "answer" JSONB NOT NULL,
    "version" INTEGER NOT NULL,
    "credential" VARCHAR(16) NOT NULL,
    "credentialId" UUID,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gl_partner_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "gl_partner_events_supersedesId_key" ON "gl_partner_events"("supersedesId");

CREATE UNIQUE INDEX "gl_partner_events_organizationId_provider_eventId_key" ON "gl_partner_events"("organizationId", "provider", "eventId");

CREATE INDEX "gl_partner_events_organizationId_status_receivedAt_idx" ON "gl_partner_events"("organizationId", "status", "receivedAt");

ALTER TABLE "gl_partner_events" ADD CONSTRAINT "gl_partner_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
