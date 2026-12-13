-- MUT-667 (epic MUT-566, ADR-544): documents in a foreign currency with their shekel equivalent. Additive: one new table
-- (the Bank of Israel representative rates, public reference data) and nullable columns on the INSERT-only issuing tables.
-- Old code ignores them. The immutability triggers are untouched: the columns are written at insert only.
-- Rollback: DROP TABLE "representative_rates"; ALTER TABLE "issued_documents" DROP COLUMN "baseCurrency", DROP COLUMN "fxRate",
-- DROP COLUMN "fxRateDate", DROP COLUMN "fxRateSource", DROP COLUMN "fxRateProposed", DROP COLUMN "fxRateProposedSource",
-- DROP COLUMN "fxRateProposedDate", DROP COLUMN "netBaseMinor", DROP COLUMN "vatBaseMinor", DROP COLUMN "grossBaseMinor",
-- DROP COLUMN "vatTreatment"; ALTER TABLE "issued_document_lines" DROP COLUMN "netBaseMinor";

-- AlterTable
ALTER TABLE "issued_documents" ADD COLUMN     "baseCurrency" VARCHAR(3),
ADD COLUMN     "fxRate" DECIMAL(18,8),
ADD COLUMN     "fxRateDate" VARCHAR(10),
ADD COLUMN     "fxRateSource" VARCHAR(16),
ADD COLUMN     "fxRateProposed" DECIMAL(18,8),
ADD COLUMN     "fxRateProposedSource" VARCHAR(16),
ADD COLUMN     "fxRateProposedDate" VARCHAR(10),
ADD COLUMN     "netBaseMinor" BIGINT,
ADD COLUMN     "vatBaseMinor" BIGINT,
ADD COLUMN     "grossBaseMinor" BIGINT,
ADD COLUMN     "vatTreatment" VARCHAR(24);

-- AlterTable
ALTER TABLE "issued_document_lines" ADD COLUMN     "netBaseMinor" BIGINT;

-- CreateTable
CREATE TABLE "representative_rates" (
    "currency" VARCHAR(3) NOT NULL,
    "publishedOn" VARCHAR(10) NOT NULL,
    "rate" DECIMAL(18,8) NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "representative_rates_pkey" PRIMARY KEY ("currency","publishedOn")
);
