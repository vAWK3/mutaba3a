-- MUT-1738 (epic MUT-713, ADR-513 d3): Malafat proves a fresh two-step on each delegated issuing call with a signed
-- assertion (X-Malafat-Step-Up). Additive: two new tables, nothing existing changes.
CREATE TABLE "integration_step_up_keys" (
    "id" UUID NOT NULL,
    "integrationId" UUID NOT NULL,
    "kid" VARCHAR(128) NOT NULL,
    "jwk" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "retiredAt" TIMESTAMP(3),
    CONSTRAINT "integration_step_up_keys_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "integration_step_up_keys_integrationId_kid_key" ON "integration_step_up_keys"("integrationId", "kid");
ALTER TABLE "integration_step_up_keys" ADD CONSTRAINT "integration_step_up_keys_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "integrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "step_up_jtis" (
    "integrationId" UUID NOT NULL,
    "jti" VARCHAR(128) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "step_up_jtis_pkey" PRIMARY KEY ("integrationId", "jti")
);
CREATE INDEX "step_up_jtis_integrationId_expiresAt_idx" ON "step_up_jtis"("integrationId", "expiresAt");
