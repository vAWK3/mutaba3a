-- MUT-2001 (MUT-1425 R1, ADR-567): accountant client requests. Additive: a new table, two new enums, a new value on
-- AccountantGrantStatus (DECLINED, written only by the new desk decline) and accountant_grants.origin with a default,
-- so the older revision reads and writes grants as before.
-- Rollback: DROP TABLE "accountant_client_requests"; DROP TYPE "AccountantClientRequestStatus";
--           ALTER TABLE "accountant_grants" DROP COLUMN "origin"; DROP TYPE "AccountantGrantOrigin";
--           (DECLINED stays in the enum: Postgres can't drop an enum value; no row holds it once rolled back by hand.)

ALTER TYPE "AccountantGrantStatus" ADD VALUE 'DECLINED';

CREATE TYPE "AccountantGrantOrigin" AS ENUM ('OWNER_INVITE', 'ACCOUNTANT_REQUEST');

CREATE TYPE "AccountantClientRequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED');

ALTER TABLE "accountant_grants" ADD COLUMN "origin" "AccountantGrantOrigin" NOT NULL DEFAULT 'OWNER_INVITE';

CREATE TABLE "accountant_client_requests" (
    "id" UUID NOT NULL,
    "accountantUserId" UUID NOT NULL,
    "targetEmailDigest" VARCHAR(64) NOT NULL,
    "targetEmail" TEXT,
    "targetUserId" UUID,
    "note" VARCHAR(500),
    "locale" VARCHAR(5) NOT NULL,
    "status" "AccountantClientRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "resentAt" TIMESTAMP(3),

    CONSTRAINT "accountant_client_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "accountant_client_requests_accountantUserId_createdAt_idx" ON "accountant_client_requests"("accountantUserId", "createdAt");
CREATE INDEX "accountant_client_requests_targetEmailDigest_createdAt_idx" ON "accountant_client_requests"("targetEmailDigest", "createdAt");
CREATE INDEX "accountant_client_requests_targetUserId_status_idx" ON "accountant_client_requests"("targetUserId", "status");
CREATE INDEX "accountant_client_requests_targetEmail_status_idx" ON "accountant_client_requests"("targetEmail", "status");

ALTER TABLE "accountant_client_requests" ADD CONSTRAINT "accountant_client_requests_accountantUserId_fkey" FOREIGN KEY ("accountantUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accountant_client_requests" ADD CONSTRAINT "accountant_client_requests_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
