-- MUT-1751 (ADR-519): the suite's per-profile entitlements.
--
-- profile_entitlements: what was switched on for a profile beside its plan, one unrevoked row per item, source and app.
-- entitlement_versions: the version of a profile's whole answer, and the digest it was last read with; it moves by one
-- when a reading differs, whatever changed it. No foreign keys on the second (as business_identity_versions): both go
-- with the profile in the account purge.
--
-- Additive; nothing existing is copied (plans and grants are derived when read).
-- Rollback: DROP TABLE "entitlement_versions"; DROP TABLE "profile_entitlements";
CREATE TABLE "profile_entitlements" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "key" VARCHAR(96) NOT NULL,
  "limits" JSONB,
  "source" VARCHAR(16) NOT NULL,
  "sourceProvider" "IntegrationProvider",
  "sourceRef" VARCHAR(255),
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "grantedBy" VARCHAR(64) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "profile_entitlements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "profile_entitlements_source" CHECK ("source" IN ('OPERATOR', 'PARTNER', 'STRIPE', 'TRIAL')),
  CONSTRAINT "profile_entitlements_partner_names_app" CHECK (("source" = 'PARTNER') = ("sourceProvider" IS NOT NULL)),
  CONSTRAINT "profile_entitlements_ends_after_start" CHECK ("endsAt" IS NULL OR "endsAt" > "startsAt")
);
CREATE INDEX "profile_entitlements_organizationId_idx" ON "profile_entitlements"("organizationId");
-- One standing row per item and source; for PARTNER, per item and app. Prisma can't declare them.
CREATE UNIQUE INDEX "profile_entitlements_one_standing" ON "profile_entitlements"("organizationId", "key", "source") WHERE "revokedAt" IS NULL AND "sourceProvider" IS NULL;
CREATE UNIQUE INDEX "profile_entitlements_one_standing_per_app" ON "profile_entitlements"("organizationId", "key", "sourceProvider") WHERE "revokedAt" IS NULL AND "sourceProvider" IS NOT NULL;
ALTER TABLE "profile_entitlements" ADD CONSTRAINT "profile_entitlements_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "entitlement_versions" (
  "organizationId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "digest" VARCHAR(64) NOT NULL,
  "changedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "entitlement_versions_pkey" PRIMARY KEY ("organizationId")
);
