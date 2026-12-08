-- MUT-1321: one send of a period's unified-structure files to the Tax Authority (metadata only).
CREATE TABLE "uniform_file_transmissions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "rangeFrom" VARCHAR(10) NOT NULL,
    "rangeTo" VARCHAR(10) NOT NULL,
    "uniqueId" VARCHAR(64) NOT NULL,
    "iniFileUniqueId" VARCHAR(64) NOT NULL,
    "bkmFileUniqueId" VARCHAR(64) NOT NULL,
    "iniStatus" VARCHAR(16),
    "bkmStatus" VARCHAR(16),
    "description" TEXT,
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uniform_file_transmissions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "uniform_file_transmissions_organizationId_createdAt_idx" ON "uniform_file_transmissions"("organizationId", "createdAt" DESC);
