-- MUT-2505: who manages employees on a business's setup page, and its write lease. Additive: two empty tables. Safe to run twice.
CREATE TABLE IF NOT EXISTS "setup_people_editors" (
  "organizationId" UUID NOT NULL,
  "provider" "IntegrationProvider" NOT NULL,
  "uid" VARCHAR(128) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "setup_people_editors_pkey" PRIMARY KEY ("organizationId", "provider", "uid"),
  CONSTRAINT "setup_people_editors_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE IF NOT EXISTS "setup_write_leases" (
  "organizationId" UUID NOT NULL,
  "holder" VARCHAR(64) NOT NULL,
  "until" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "setup_write_leases_pkey" PRIMARY KEY ("organizationId"),
  CONSTRAINT "setup_write_leases_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
