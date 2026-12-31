-- MUT-2496 (ADR-822): copies of business papers in Makhzan. Three new tables, nothing of what is there changes: the server
-- before this one neither reads nor writes them.
-- Rollback: DROP TABLE "makhzan_erasures"; DROP TABLE "makhzan_paper_copies"; DROP TABLE "makhzan_paper_switches";

-- The operator's switch: a row = on.
CREATE TABLE "makhzan_paper_switches" (
    "organizationId" UUID NOT NULL,
    "onSince" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "makhzan_paper_switches_pkey" PRIMARY KEY ("organizationId")
);
ALTER TABLE "makhzan_paper_switches" ADD CONSTRAINT "makhzan_paper_switches_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One row per paper. No foreign key: it outlives its paper until Makhzan confirms the erasure.
CREATE TABLE "makhzan_paper_copies" (
    "paperId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "arrivedRevision" INTEGER,
    "sha256" VARCHAR(64),
    "erase" BOOLEAN NOT NULL DEFAULT false,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3),
    "errorCode" VARCHAR(40),

    CONSTRAINT "makhzan_paper_copies_pkey" PRIMARY KEY ("paperId")
);
CREATE INDEX "makhzan_paper_copies_nextTryAt_idx" ON "makhzan_paper_copies"("nextTryAt");
CREATE INDEX "makhzan_paper_copies_organizationId_idx" ON "makhzan_paper_copies"("organizationId");

-- What a deleted business still had at Makhzan. No foreign key: the business is gone.
CREATE TABLE "makhzan_erasures" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "makhzanRequestId" UUID,
    "queuedAt" TIMESTAMP(3) NOT NULL,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMP(3) NOT NULL,
    "errorCode" VARCHAR(40),

    CONSTRAINT "makhzan_erasures_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "makhzan_erasures_nextTryAt_idx" ON "makhzan_erasures"("nextTryAt");
