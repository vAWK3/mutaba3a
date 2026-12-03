-- MUT-1093 (epic MUT-1055): the ECB's reference rate on a past day, kept for ever. Additive: one new table. Old code ignores it.
-- Rollback: DROP TABLE "fx_daily_rates";

-- CreateTable
CREATE TABLE "fx_daily_rates" (
    "date" VARCHAR(10) NOT NULL,
    "base" VARCHAR(3) NOT NULL,
    "quote" VARCHAR(3) NOT NULL,
    "rate" DECIMAL(18,8) NOT NULL,
    "publishedOn" VARCHAR(10) NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fx_daily_rates_pkey" PRIMARY KEY ("date","base","quote")
);
