-- MUT-1495 (epic MUT-1493, ADR-510): a confirmed statement is kept until the person deletes it.
-- Additive: one column loses NOT NULL, four nullable columns are added, then two backfills (no table is rewritten).

-- A CONFIRMED read has no expiry; an unconfirmed one keeps its 7 days.
ALTER TABLE "bank_statement_reads" ALTER COLUMN "expiresAt" DROP NOT NULL;

-- The archive list's summary, kept when a read finishes (server/src/bank-statements/summary.ts).
ALTER TABLE "bank_statement_reads"
  ADD COLUMN "periodFrom" DATE,
  ADD COLUMN "periodTo" DATE,
  ADD COLUMN "totalMinor" BIGINT,
  ADD COLUMN "summaryCurrency" VARCHAR(3);

-- Backfill 1: reads already confirmed lose their expiry (their file went at Confirm, before this change; the rows stay).
UPDATE "bank_statement_reads" SET "expiresAt" = NULL WHERE "status" = 'CONFIRMED';

-- Backfill 2: the summary of every read that holds a result. Same rule as statementSummaryOf: the period is the first to
-- the last transaction date; the currency is the statement's, else the one its rows share; the total is the signed sum of
-- the rows in that currency. A read with no rows keeps NULLs.
WITH s AS (
  SELECT r."id",
         MIN((t.value ->> 'date')::date) AS "d_from",
         MAX((t.value ->> 'date')::date) AS "d_to",
         COALESCE(r."result" ->> 'currency', CASE WHEN COUNT(DISTINCT t.value ->> 'currency') = 1 THEN MIN(t.value ->> 'currency') END) AS "cur"
  FROM "bank_statement_reads" r
  CROSS JOIN LATERAL jsonb_array_elements(r."result" -> 'transactions') AS t
  WHERE r."result" IS NOT NULL AND jsonb_typeof(r."result" -> 'transactions') = 'array'
  GROUP BY r."id", r."result" ->> 'currency'
)
UPDATE "bank_statement_reads" r
SET "periodFrom" = s."d_from",
    "periodTo" = s."d_to",
    "summaryCurrency" = s."cur",
    "totalMinor" = (
      SELECT SUM((t.value ->> 'amountMinor')::bigint)
      FROM jsonb_array_elements(r."result" -> 'transactions') AS t
      WHERE s."cur" IS NOT NULL AND t.value ->> 'currency' = s."cur"
    )
FROM s
WHERE s."id" = r."id";
