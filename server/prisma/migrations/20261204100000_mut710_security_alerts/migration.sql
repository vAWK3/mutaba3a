-- MUT-1151 (ADR-420): attack alerts to customers and the incident register (SHAAM security appendix §9–11, §20).
-- Additive only: four new tables.

-- CreateTable
CREATE TABLE "security_alerts" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "profileId" UUID,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "mailedAt" TIMESTAMP(3),
    "seenAt" TIMESTAMP(3),

    CONSTRAINT "security_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sign_in_devices" (
    "userId" UUID NOT NULL,
    "deviceDigest" VARCHAR(64) NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sign_in_devices_pkey" PRIMARY KEY ("userId","deviceDigest")
);

-- CreateTable
CREATE TABLE "auth_failure_windows" (
    "scope" VARCHAR(8) NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "auth_failure_windows_pkey" PRIMARY KEY ("scope","key","windowStart")
);

-- CreateTable
CREATE TABLE "security_incidents" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "severity" VARCHAR(8) NOT NULL,
    "dedupeKey" VARCHAR(160) NOT NULL,
    "subjectUserId" UUID,
    "profileId" UUID,
    "details" JSONB NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "closedNote" VARCHAR(500),

    CONSTRAINT "security_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "security_alerts_userId_seenAt_createdAt_idx" ON "security_alerts"("userId", "seenAt", "createdAt");

-- CreateIndex
CREATE INDEX "security_alerts_userId_kind_mailedAt_idx" ON "security_alerts"("userId", "kind", "mailedAt");

-- CreateIndex
CREATE INDEX "sign_in_devices_lastSeenAt_idx" ON "sign_in_devices"("lastSeenAt");

-- CreateIndex
CREATE INDEX "auth_failure_windows_windowStart_idx" ON "auth_failure_windows"("windowStart");

-- CreateIndex
CREATE UNIQUE INDEX "security_incidents_dedupeKey_key" ON "security_incidents"("dedupeKey");

-- CreateIndex
CREATE INDEX "security_incidents_closedAt_openedAt_idx" ON "security_incidents"("closedAt", "openedAt");

-- AddForeignKey
ALTER TABLE "security_alerts" ADD CONSTRAINT "security_alerts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sign_in_devices" ADD CONSTRAINT "sign_in_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
