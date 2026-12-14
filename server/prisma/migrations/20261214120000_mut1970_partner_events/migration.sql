-- MUT-1970 (ADR-557): one business identity across the suite. A profile's business identity gets a version that moves on
-- every change, and each change records one `business_identity.changed` per CONNECTED partner app (the outbox the apps
-- pull, in the writer's own transaction). Additive: two new tables, no foreign keys (purged with the profile), no
-- backfill (a profile reads version 0 until its first change). The older revision never reads them.
-- Rollback: DROP TABLE "partner_events"; DROP TABLE "business_identity_versions";

CREATE TABLE "business_identity_versions" (
    "organizationId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "business_identity_versions_pkey" PRIMARY KEY ("organizationId")
);

CREATE TABLE "partner_events" (
    "seq" BIGSERIAL NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "integrationId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "deliveredAt" TIMESTAMP(3),
    CONSTRAINT "partner_events_pkey" PRIMARY KEY ("seq")
);

CREATE INDEX "partner_events_provider_seq_idx" ON "partner_events"("provider", "seq");
CREATE INDEX "partner_events_organizationId_idx" ON "partner_events"("organizationId");
CREATE INDEX "partner_events_integrationId_deliveredAt_idx" ON "partner_events"("integrationId", "deliveredAt");
