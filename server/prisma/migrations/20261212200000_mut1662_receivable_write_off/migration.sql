-- MUT-1662: a person writes off owed income that will not be paid (additive).
ALTER TABLE "receivables" ADD COLUMN "writtenOffMinor" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "receivables" ADD COLUMN "writtenOffOn" VARCHAR(10);
ALTER TABLE "receivables" ADD COLUMN "writtenOffAt" TIMESTAMP(3);
ALTER TABLE "receivables" ADD COLUMN "writeOffReason" TEXT;
