-- MUT-1176 (ADR-514 d3, ADR-518): a partner app's devices, paired to one profile by its owner, and the device an issued
-- document came from (id, number and name as they were: the document outlives the device's row).
--
-- partner_devices holds the pairing code and the device in one row: codeDigest until it is used, then prefix and
-- tokenHash. Codes and tokens are stored only as HMACs under the session pepper. pairedByUserId has no foreign key: it
-- outlives the person. The new document columns are nullable and rewrite nothing (the immutability trigger fires on
-- UPDATE and DELETE only).
--
-- Rollback: DROP TABLE "partner_devices"; DROP TYPE "PartnerDeviceStatus"; DROP INDEX "issued_documents_organizationId_deviceId_issuedAt_idx";
--   ALTER TABLE "issued_documents" DROP CONSTRAINT "issued_documents_device_whole", DROP COLUMN "deviceId", DROP COLUMN "deviceNumber", DROP COLUMN "deviceName";
--   (only before any device has issued a document)
CREATE TYPE "PartnerDeviceStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED');

CREATE TABLE "partner_devices" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "number" INTEGER NOT NULL,
  "app" "IntegrationProvider" NOT NULL,
  "name" VARCHAR(60) NOT NULL,
  "scopes" TEXT[],
  "status" "PartnerDeviceStatus" NOT NULL,
  "environment" "ApiKeyEnvironment" NOT NULL,
  "codeDigest" VARCHAR(64),
  "codeExpiresAt" TIMESTAMP(3) NOT NULL,
  "prefix" VARCHAR(8),
  "tokenHash" VARCHAR(64),
  "platform" VARCHAR(40),
  "appVersion" VARCHAR(40),
  "pairedByUserId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL,
  "activatedAt" TIMESTAMP(3),
  "lastUsedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "revokedReason" VARCHAR(40),
  "revokedByUserId" UUID,
  CONSTRAINT "partner_devices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_devices_active_has_token" CHECK ("status" <> 'ACTIVE' OR ("prefix" IS NOT NULL AND "tokenHash" IS NOT NULL AND "expiresAt" IS NOT NULL AND "codeDigest" IS NULL))
);
CREATE UNIQUE INDEX "partner_devices_organizationId_number_key" ON "partner_devices"("organizationId", "number");
CREATE UNIQUE INDEX "partner_devices_codeDigest_key" ON "partner_devices"("codeDigest");
CREATE UNIQUE INDEX "partner_devices_prefix_key" ON "partner_devices"("prefix");
ALTER TABLE "partner_devices" ADD CONSTRAINT "partner_devices_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "issued_documents" ADD COLUMN "deviceId" UUID, ADD COLUMN "deviceNumber" INTEGER, ADD COLUMN "deviceName" VARCHAR(60);
ALTER TABLE "issued_documents" ADD CONSTRAINT "issued_documents_device_whole"
  CHECK (("deviceId" IS NULL) = ("deviceNumber" IS NULL) AND ("deviceId" IS NULL) = ("deviceName" IS NULL));
CREATE INDEX "issued_documents_organizationId_deviceId_issuedAt_idx" ON "issued_documents"("organizationId", "deviceId", "issuedAt");
