-- MUT-1060 (epic MUT-1055, ADR-422): the books check's runs, findings, dismissals and Fix-all batches. Additive: four new
-- tables; old code ignores them.
-- Rollback: DROP TABLE "books_check_findings"; DROP TABLE "books_check_fix_alls"; DROP TABLE "books_check_dismissals"; DROP TABLE "books_check_runs";

-- CreateTable
CREATE TABLE "books_check_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "trigger" VARCHAR(16) NOT NULL,
    "uploadBatchId" UUID,
    "status" VARCHAR(8) NOT NULL,
    "engineVersion" INTEGER NOT NULL,
    "counts" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "requestedByUserId" UUID,

    CONSTRAINT "books_check_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "books_check_findings" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "rule" VARCHAR(4) NOT NULL,
    "confidence" VARCHAR(10) NOT NULL,
    "subjectKey" VARCHAR(200) NOT NULL,
    "dataFingerprint" CHAR(64) NOT NULL,
    "subjectOn" VARCHAR(10),
    "refs" JSONB NOT NULL,
    "action" VARCHAR(20) NOT NULL,
    "actionArgs" JSONB NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "appliedByUserId" UUID,
    "inverse" JSONB,
    "fixAllId" UUID,

    CONSTRAINT "books_check_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "books_check_dismissals" (
    "organizationId" UUID NOT NULL,
    "subjectKey" VARCHAR(200) NOT NULL,
    "dataFingerprint" CHAR(64) NOT NULL,
    "dismissedByUserId" UUID,
    "dismissedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "books_check_dismissals_pkey" PRIMARY KEY ("organizationId","subjectKey")
);

-- CreateTable
CREATE TABLE "books_check_fix_alls" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "appliedByUserId" UUID,
    "appliedAt" TIMESTAMP(3) NOT NULL,
    "undoneAt" TIMESTAMP(3),
    "findingIds" JSONB NOT NULL,

    CONSTRAINT "books_check_fix_alls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "books_check_runs_organizationId_status_startedAt_idx" ON "books_check_runs"("organizationId", "status", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "books_check_findings_organizationId_runId_status_idx" ON "books_check_findings"("organizationId", "runId", "status");

-- CreateIndex
CREATE INDEX "books_check_findings_runId_idx" ON "books_check_findings"("runId");

-- CreateIndex
CREATE INDEX "books_check_findings_fixAllId_idx" ON "books_check_findings"("fixAllId");

-- CreateIndex
CREATE INDEX "books_check_fix_alls_organizationId_appliedAt_idx" ON "books_check_fix_alls"("organizationId", "appliedAt" DESC);

-- CreateIndex
CREATE INDEX "books_check_fix_alls_runId_idx" ON "books_check_fix_alls"("runId");

-- One run per upload batch (MUT-1061 inserts it; a second insert for the same batch fails and is read as "already ran").
CREATE UNIQUE INDEX "books_check_runs_organizationId_uploadBatchId_key" ON "books_check_runs"("organizationId", "uploadBatchId") WHERE "uploadBatchId" IS NOT NULL;

-- Closed value sets, checked in the database as well as in code.
ALTER TABLE "books_check_runs" ADD CONSTRAINT "books_check_runs_trigger_check" CHECK ("trigger" IN ('BATCH', 'ON_DEMAND', 'MONTH_CLOSE'));
ALTER TABLE "books_check_runs" ADD CONSTRAINT "books_check_runs_status_check" CHECK ("status" IN ('RUNNING', 'DONE', 'FAILED'));
ALTER TABLE "books_check_findings" ADD CONSTRAINT "books_check_findings_confidence_check" CHECK ("confidence" IN ('EXACT', 'SUGGESTED'));
ALTER TABLE "books_check_findings" ADD CONSTRAINT "books_check_findings_status_check" CHECK ("status" IN ('OPEN', 'APPLIED', 'DISMISSED', 'STALE', 'UNDONE'));

-- AddForeignKey
ALTER TABLE "books_check_runs" ADD CONSTRAINT "books_check_runs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_runs" ADD CONSTRAINT "books_check_runs_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_findings" ADD CONSTRAINT "books_check_findings_runId_fkey" FOREIGN KEY ("runId") REFERENCES "books_check_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_findings" ADD CONSTRAINT "books_check_findings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_findings" ADD CONSTRAINT "books_check_findings_appliedByUserId_fkey" FOREIGN KEY ("appliedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_findings" ADD CONSTRAINT "books_check_findings_fixAllId_fkey" FOREIGN KEY ("fixAllId") REFERENCES "books_check_fix_alls"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_dismissals" ADD CONSTRAINT "books_check_dismissals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_dismissals" ADD CONSTRAINT "books_check_dismissals_dismissedByUserId_fkey" FOREIGN KEY ("dismissedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_fix_alls" ADD CONSTRAINT "books_check_fix_alls_runId_fkey" FOREIGN KEY ("runId") REFERENCES "books_check_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_fix_alls" ADD CONSTRAINT "books_check_fix_alls_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books_check_fix_alls" ADD CONSTRAINT "books_check_fix_alls_appliedByUserId_fkey" FOREIGN KEY ("appliedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
