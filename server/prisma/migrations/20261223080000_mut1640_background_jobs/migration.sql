-- MUT-1640 (ADR-742): long work, done in steps outside the request. Additive.
CREATE TYPE "BackgroundJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED');

CREATE TABLE "background_jobs" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "organizationId" UUID NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "status" "BackgroundJobStatus" NOT NULL,
    "input" JSONB NOT NULL,
    "cursor" JSONB,
    "progress" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "leaseId" UUID,
    "leaseUntil" TIMESTAMP(3),
    "lastError" VARCHAR(200),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

-- One live job per kind, profile and key: asking again finds it.
CREATE UNIQUE INDEX "background_jobs_live_key" ON "background_jobs"("kind", "organizationId", "key") WHERE "status" IN ('QUEUED', 'RUNNING');

CREATE INDEX "background_jobs_status_nextRunAt_idx" ON "background_jobs"("status", "nextRunAt");

CREATE INDEX "background_jobs_organizationId_kind_createdAt_idx" ON "background_jobs"("organizationId", "kind", "createdAt");

ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
