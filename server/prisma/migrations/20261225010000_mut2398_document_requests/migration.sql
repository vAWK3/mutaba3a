-- MUT-2398 (epic MUT-1840, ADR-774): documents an accountant's office asks a client for through Makhzan. Additive: four
-- empty tables, one index and one enum value on AttachmentKind; no backfill. The older revision never reads them, and no
-- row it writes uses the new kind.
--
-- To revert, ship a new migration: DROP TABLE "document_request_files"; DROP TABLE "document_requests";
-- DROP TABLE "makhzan_events"; DROP TABLE "document_type_readings"; DROP INDEX "business_paper_kinds_askingOrganizationId_idx";
-- (the enum value stays: Postgres cannot drop one, and nothing older writes it).

ALTER TYPE "AttachmentKind" ADD VALUE 'REQUESTED_DOCUMENT';

-- CreateIndex
CREATE INDEX "business_paper_kinds_askingOrganizationId_idx" ON "business_paper_kinds"("askingOrganizationId");

-- CreateTable
CREATE TABLE "document_type_readings" (
    "askingOrganizationId" UUID NOT NULL,
    "ticket" INTEGER NOT NULL,
    "applied" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "document_type_readings_pkey" PRIMARY KEY ("askingOrganizationId")
);

-- CreateTable
CREATE TABLE "document_requests" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "askingOrganizationId" UUID NOT NULL,
    "makhzanId" UUID,
    "status" VARCHAR(16) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "byEmail" BOOLEAN NOT NULL,
    "dueOn" VARCHAR(10),
    "mailFailed" BOOLEAN NOT NULL DEFAULT false,
    "snapshot" JSONB NOT NULL,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "document_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "document_requests_status_check" CHECK ("status" IN ('SENDING', 'PENDING', 'IN_PROGRESS', 'COMPLETED', 'DECLINED', 'CANCELLED')),
    CONSTRAINT "document_requests_sent_check" CHECK (("status" = 'SENDING') = ("makhzanId" IS NULL))
);

-- CreateTable
CREATE TABLE "document_request_files" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "submission" INTEGER NOT NULL,
    "state" VARCHAR(8) NOT NULL,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "paperId" UUID,

    CONSTRAINT "document_request_files_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "document_request_files_state_check" CHECK ("state" IN ('WANTED', 'STORED', 'GONE', 'FAILED'))
);

-- CreateTable
CREATE TABLE "makhzan_events" (
    "id" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "askingOrganizationId" UUID NOT NULL,
    "makhzanRequestId" UUID,
    "version" INTEGER,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "doneAt" TIMESTAMP(3),
    "tries" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "makhzan_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "document_requests_makhzanId_key" ON "document_requests"("makhzanId");

-- CreateIndex
CREATE INDEX "document_requests_askingOrganizationId_organizationId_creat_idx" ON "document_requests"("askingOrganizationId", "organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "document_requests_organizationId_idx" ON "document_requests"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "document_request_files_requestId_itemId_submission_key" ON "document_request_files"("requestId", "itemId", "submission");

-- CreateIndex
CREATE INDEX "document_request_files_state_nextTryAt_idx" ON "document_request_files"("state", "nextTryAt");

-- CreateIndex
CREATE INDEX "document_request_files_organizationId_idx" ON "document_request_files"("organizationId");

-- CreateIndex
CREATE INDEX "makhzan_events_doneAt_nextTryAt_idx" ON "makhzan_events"("doneAt", "nextTryAt");

-- AddForeignKey
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_request_files" ADD CONSTRAINT "document_request_files_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "document_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
