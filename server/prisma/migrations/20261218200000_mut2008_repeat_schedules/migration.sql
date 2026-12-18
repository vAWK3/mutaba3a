-- MUT-2008 (epic MUT-2005, ADR-657): documents repeated on a schedule. Additive: two tables, their indexes and keys
-- (to the profile, and an occurrence to its schedule). An occurrence is unique per schedule and date (its primary key).
--
-- To revert, ship a new migration: DROP TABLE "repeat_occurrences"; DROP TABLE "repeat_schedules";

-- CreateTable
CREATE TABLE "repeat_schedules" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "docType" VARCHAR(24) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "language" VARCHAR(2) NOT NULL,
    "body" JSONB NOT NULL,
    "customerOrderRef" VARCHAR(40),
    "interval" INTEGER NOT NULL,
    "day" INTEGER NOT NULL,
    "firstDate" VARCHAR(10) NOT NULL,
    "endKind" VARCHAR(5) NOT NULL,
    "endDate" VARCHAR(10),
    "endCount" INTEGER,
    "dueFrom" VARCHAR(10),
    "pausedAt" TIMESTAMP(3),
    "pausedReason" VARCHAR(24),
    "endedAt" TIMESTAMP(3),
    "fromDocumentId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repeat_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repeat_occurrences" (
    "scheduleId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "documentId" UUID,
    "skippedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repeat_occurrences_pkey" PRIMARY KEY ("scheduleId","date")
);

-- CreateIndex
CREATE INDEX "repeat_schedules_organizationId_customerId_idx" ON "repeat_schedules"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "repeat_occurrences_organizationId_idx" ON "repeat_occurrences"("organizationId");

-- AddForeignKey
ALTER TABLE "repeat_schedules" ADD CONSTRAINT "repeat_schedules_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repeat_occurrences" ADD CONSTRAINT "repeat_occurrences_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "repeat_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;
