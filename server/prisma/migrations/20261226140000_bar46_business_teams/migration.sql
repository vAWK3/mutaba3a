-- BAR-46: which team rows MTB3A mirrored to the Barmajiyat Team service, and each business's last known team source.
-- Additive: a new table, empty until the reconciler runs. Safe to run twice.
CREATE TABLE IF NOT EXISTS "business_teams" (
  "organizationId" UUID NOT NULL,
  "source" VARCHAR(8) NOT NULL,
  "mirroredMemberIds" VARCHAR(128)[] DEFAULT ARRAY[]::VARCHAR(128)[],
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "business_teams_pkey" PRIMARY KEY ("organizationId"),
  CONSTRAINT "business_teams_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "business_teams_source_check" CHECK ("source" IN ('MIRROR', 'TEAM'))
);
CREATE INDEX IF NOT EXISTS "business_teams_source_idx" ON "business_teams"("source");
