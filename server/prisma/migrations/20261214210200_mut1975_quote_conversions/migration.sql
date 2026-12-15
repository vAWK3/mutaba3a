-- MUT-1975 (ADR-568): a quote's conversions (Basel's N1-N8, 2026-12-14).
--
-- 1. quote_conversions: one row per document issued from a quote, insert-only (the issuing triggers), no foreign keys,
--    kept 7 years with the documents (MUT-644). It freezes the quote's totals, the share it covers (N3: the share
--    chosen, never the issued total) and what was issued, with the outcome and the note when they differ (amended).
-- 2. The view gains "quoteConvertedMinor" (the live shares), at the end, so a quote reads partly converted and
--    converted in the list's SQL as `quoteFacts` derives it. The parity test compares them.
--
-- Rollback: CREATE OR REPLACE the view from 20261214210100_mut1975_quotes, then DROP TABLE "quote_conversions" (only
-- before any conversion exists).

CREATE TABLE "quote_conversions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "quoteId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "quoteNetMinor" BIGINT NOT NULL,
    "quoteVatMinor" BIGINT NOT NULL,
    "quoteGrossMinor" BIGINT NOT NULL,
    "mode" VARCHAR(8) NOT NULL,
    "percentBasisPoints" INTEGER,
    "coversMinor" BIGINT NOT NULL,
    "issuedGrossMinor" BIGINT NOT NULL,
    "amended" BOOLEAN NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "note" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" UUID NOT NULL,
    "requestKey" VARCHAR(128) NOT NULL,

    CONSTRAINT "quote_conversions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "quote_conversions_mode" CHECK ("mode" IN ('FULL', 'PERCENT', 'AMOUNT')),
    CONSTRAINT "quote_conversions_percent" CHECK (("mode" = 'PERCENT') = ("percentBasisPoints" IS NOT NULL) AND ("percentBasisPoints" IS NULL OR "percentBasisPoints" BETWEEN 1 AND 10000)),
    CONSTRAINT "quote_conversions_outcome" CHECK ("outcome" IN ('AS_QUOTED', 'NEGOTIATED', 'COUNTER_OFFER') AND (("outcome" = 'AS_QUOTED') = (NOT "amended"))),
    CONSTRAINT "quote_conversions_covers" CHECK ("coversMinor" > 0 AND "coversMinor" <= "quoteGrossMinor")
);

CREATE UNIQUE INDEX "quote_conversions_documentId_key" ON "quote_conversions"("documentId");
CREATE UNIQUE INDEX "quote_conversions_organizationId_requestKey_key" ON "quote_conversions"("organizationId", "requestKey");
CREATE INDEX "quote_conversions_organizationId_quoteId_idx" ON "quote_conversions"("organizationId", "quoteId");

CREATE TRIGGER "quote_conversions_immutable" BEFORE UPDATE OR DELETE ON "quote_conversions" FOR EACH ROW EXECUTE FUNCTION "issuing_refuse_change"();
CREATE TRIGGER "quote_conversions_no_truncate" BEFORE TRUNCATE ON "quote_conversions" FOR EACH STATEMENT EXECUTE FUNCTION "issuing_refuse_change"();

CREATE OR REPLACE VIEW "issued_document_states" AS
SELECT
  d."id" AS "documentId",
  d."organizationId",
  d."docType",
  d."customerId",
  d."currency",
  d."documentDate",
  d."issuedAt",
  st."settlement",
  sm."settledMinor",
  CASE
    WHEN d."docType" NOT IN ('TAX_INVOICE', 'PAYMENT_REQUEST') OR sm."settledMinor" IS NULL THEN NULL
    WHEN st."settlement" = 'CANCELLED' THEN 0::bigint
    ELSE d."grossMinor" - sm."settledMinor"
  END AS "outstandingMinor",
  CASE WHEN d."docType" IN ('TAX_INVOICE', 'PAYMENT_REQUEST') THEN o."dueDate" END AS "dueDate",
  CASE WHEN ls."producedAt" IS NOT NULL THEN 'SENT' WHEN sh."producedAt" IS NOT NULL THEN 'SHARED' ELSE 'NOT_SENT' END AS "deliveryState",
  COALESCE(ls."producedAt", sh."producedAt") AS "deliveryAt",
  CASE
    WHEN ls."producedAt" IS NOT NULL THEN CASE WHEN COALESCE(ls."recipient", '') LIKE '+%' THEN 'SMS' ELSE 'EMAIL' END
    WHEN sh."producedAt" IS NOT NULL THEN 'SHARE'
  END AS "deliveryChannel",
  ls."recipient" AS "deliveryTo",
  CASE
    WHEN le."producedAt" IS NULL THEN NULL
    WHEN le."state" IN ('DELIVERED', 'BOUNCED', 'FAILED') THEN le."state"
    ELSE 'SENT'
  END AS "emailState",
  sc."sendCount",
  -- MUT-1975: a quote's own facts (issuing/quote.ts). Expired needs the profile's today, so the query compares
  -- "validUntil" < today, as overdue compares "dueDate".
  CASE WHEN d."docType" = 'QUOTE' THEN d."validUntil" END AS "validUntil",
  CASE WHEN d."docType" = 'QUOTE' THEN x."id" IS NOT NULL END AS "quoteCancelled",
  -- MUT-1975 (N3, N4): what the quote's live conversions cover: each counts the share chosen; a share stands while its
  -- payment request is not cancelled, or its invoice is not fully covered by credit notes.
  CASE WHEN d."docType" = 'QUOTE' THEN qc."converted" END AS "quoteConvertedMinor"
FROM "issued_documents" d
-- The Owed a tax invoice or payment request stands on (as `withState` reads it: not deleted).
LEFT JOIN "receivables" o
  ON o."id" = d."receivableId" AND o."deletedAt" IS NULL AND d."docType" IN ('TAX_INVOICE', 'PAYMENT_REQUEST')
-- Σ the credit notes on it.
CROSS JOIN LATERAL (
  SELECT COALESCE(SUM(n."grossMinor"), 0)::bigint AS "credited"
  FROM "issued_documents" n
  WHERE n."organizationId" = d."organizationId" AND n."originalId" = d."id" AND n."docType" = 'CREDIT_NOTE'
) cn
-- MUT-662: what a payment request's live 320s and 400s still cover after their own credit notes.
CROSS JOIN LATERAL (
  SELECT COALESCE(SUM(CASE WHEN rc."credited" < r."grossMinor" THEN r."grossMinor" - rc."credited" ELSE 0 END), 0)::bigint AS "covered"
  FROM "issued_documents" r
  CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(c."grossMinor"), 0)::bigint AS "credited"
    FROM "issued_documents" c
    WHERE c."organizationId" = r."organizationId" AND c."originalId" = r."id" AND c."docType" = 'CREDIT_NOTE'
  ) rc
  WHERE d."docType" = 'PAYMENT_REQUEST' AND r."organizationId" = d."organizationId" AND r."originalId" = d."id"
    AND r."docType" IN ('TAX_INVOICE_RECEIPT', 'RECEIPT')
) pr
LEFT JOIN "issued_document_cancellations" x ON x."documentId" = d."id"
-- MUT-1975: Σ the live shares of a quote (quote.ts quoteFacts).
CROSS JOIN LATERAL (
  SELECT COALESCE(SUM(q."coversMinor"), 0)::bigint AS "converted"
  FROM "quote_conversions" q
  JOIN "issued_documents" t ON t."id" = q."documentId"
  WHERE d."docType" = 'QUOTE' AND q."organizationId" = d."organizationId" AND q."quoteId" = d."id"
    AND CASE
      WHEN t."docType" = 'PAYMENT_REQUEST' THEN NOT EXISTS (SELECT 1 FROM "issued_document_cancellations" tc WHERE tc."documentId" = t."id")
      ELSE COALESCE((SELECT SUM(n."grossMinor") FROM "issued_documents" n WHERE n."organizationId" = t."organizationId" AND n."originalId" = t."id" AND n."docType" = 'CREDIT_NOTE'), 0) < t."grossMinor"
    END
) qc
-- settlementOf: settledMinor.
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN d."docType" IN ('CREDIT_NOTE', 'QUOTE') THEN NULL
    WHEN d."docType" = 'PAYMENT_REQUEST' THEN LEAST(pr."covered", d."grossMinor")
    WHEN d."docType" = 'RECEIPT' THEN d."grossMinor"
    WHEN cn."credited" >= d."grossMinor" THEN d."grossMinor"
    WHEN d."docType" = 'TAX_INVOICE_RECEIPT' THEN d."grossMinor"
    ELSE LEAST(COALESCE(o."paidMinor" + o."creditedMinor", cn."credited"), d."grossMinor")
  END AS "settledMinor"
) sm
-- settlementOf: settlement.
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN d."docType" IN ('CREDIT_NOTE', 'QUOTE') THEN NULL
    WHEN d."docType" = 'PAYMENT_REQUEST' THEN CASE
      WHEN x."id" IS NOT NULL THEN 'CANCELLED'
      WHEN pr."covered" >= d."grossMinor" THEN 'PAID'
      WHEN pr."covered" > 0 THEN 'PARTLY_PAID'
      ELSE 'OPEN'
    END
    WHEN d."docType" = 'RECEIPT' THEN 'PAID'
    WHEN cn."credited" >= d."grossMinor" THEN 'CANCELLED'
    WHEN d."docType" = 'TAX_INVOICE_RECEIPT' THEN 'PAID'
    WHEN sm."settledMinor" >= d."grossMinor" THEN 'PAID'
    WHEN sm."settledMinor" > 0 THEN 'PARTLY_PAID'
    ELSE 'OPEN'
  END AS "settlement"
) st
-- deliveryOf: the latest SEND copy whose delivery did not fail or bounce, and how many there are.
LEFT JOIN LATERAL (
  SELECT c."producedAt", c."recipient"
  FROM "issued_document_copies" c
  LEFT JOIN "issued_document_deliveries" dl ON dl."documentId" = c."documentId" AND dl."copyIndex" = c."copyIndex"
  WHERE c."organizationId" = d."organizationId" AND c."documentId" = d."id" AND c."channel" = 'SEND'
    AND COALESCE(dl."state", '') NOT IN ('FAILED', 'BOUNCED')
  ORDER BY c."producedAt" DESC, c."copyIndex" DESC
  LIMIT 1
) ls ON TRUE
CROSS JOIN LATERAL (
  SELECT COUNT(*)::int AS "sendCount"
  FROM "issued_document_copies" c
  LEFT JOIN "issued_document_deliveries" dl ON dl."documentId" = c."documentId" AND dl."copyIndex" = c."copyIndex"
  WHERE c."organizationId" = d."organizationId" AND c."documentId" = d."id" AND c."channel" = 'SEND'
    AND COALESCE(dl."state", '') NOT IN ('FAILED', 'BOUNCED')
) sc
-- deliveryOf: the latest SEND copy of any outcome (its emailState).
LEFT JOIN LATERAL (
  SELECT c."producedAt", dl."state"
  FROM "issued_document_copies" c
  LEFT JOIN "issued_document_deliveries" dl ON dl."documentId" = c."documentId" AND dl."copyIndex" = c."copyIndex"
  WHERE c."organizationId" = d."organizationId" AND c."documentId" = d."id" AND c."channel" = 'SEND'
  ORDER BY c."producedAt" DESC, c."copyIndex" DESC
  LIMIT 1
) le ON TRUE
-- deliveryOf: the latest SHARE or EMAIL copy (shared by the person).
LEFT JOIN LATERAL (
  SELECT c."producedAt"
  FROM "issued_document_copies" c
  WHERE c."organizationId" = d."organizationId" AND c."documentId" = d."id" AND c."channel" IN ('SHARE', 'EMAIL')
  ORDER BY c."producedAt" DESC, c."copyIndex" DESC
  LIMIT 1
) sh ON TRUE;
