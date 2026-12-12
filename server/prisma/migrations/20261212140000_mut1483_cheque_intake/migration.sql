-- MUT-1483 (epic MUT-1401): cheques that arrive by email wait here, by direction, until the person confirms them.
-- New table only: no backfill, no change to an existing row. An old revision never touches it (rolling deploy safe).
--
-- Rollback: DROP TABLE "cheque_intakes"; DROP TYPE "ChequeIntakeClass"; DROP TYPE "ChequeIntakeStatus".

CREATE TYPE "ChequeIntakeClass" AS ENUM ('CHEQUE_RECEIVED', 'CHEQUE_ISSUED', 'UNSORTED');
CREATE TYPE "ChequeIntakeStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISMISSED');

CREATE TABLE "cheque_intakes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "receiptId" UUID,
    "inboundEmailId" UUID,
    "classifiedAs" "ChequeIntakeClass" NOT NULL,
    "status" "ChequeIntakeStatus" NOT NULL DEFAULT 'PENDING',
    "fields" JSONB NOT NULL,
    "directionScore" DOUBLE PRECISION NOT NULL,
    "paymentAccountId" UUID,
    "customerId" UUID,
    "receivableId" UUID,
    "imageFileId" UUID,
    "readId" UUID NOT NULL,
    "receivedOn" VARCHAR(10) NOT NULL,
    "chequeId" UUID,
    "resolvedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cheque_intakes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cheque_intakes_receiptId_key" ON "cheque_intakes"("receiptId");
CREATE INDEX "cheque_intakes_organizationId_status_createdAt_idx" ON "cheque_intakes"("organizationId", "status", "createdAt");

ALTER TABLE "cheque_intakes" ADD CONSTRAINT "cheque_intakes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
