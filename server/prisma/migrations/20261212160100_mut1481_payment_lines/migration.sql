-- MUT-1481 (ADR-532): how a receipt (400) or invoice-receipt (320) was paid, one row per line, each its own Payment.
-- A new INSERT-only table (the issuing trigger, as issued_document_lines), kept 7 years with its document (MUT-644).
--
-- Backfill (live data): every document with `paymentDetails` gets exactly one line, index 0, for its gross, from its own
-- `paymentDetails` and `paymentId` (and its cheque, for a CHEQUE line). Only rows of the new table are written: no
-- existing row (documents, payments, cheques) is read for update or changed, so every document's totals stay exactly as
-- they were. Idempotent: ON CONFLICT on the primary key, and a document that already has a line 0 is skipped. The
-- section between the BACKFILL markers is run as-is by migration-mut1481.test.ts.
--
-- Dry run (before release, docs/operations/before-release.md): the backfill writes as many rows as
--   SELECT count(*) FROM issued_documents WHERE jsonb_typeof("paymentDetails") = 'object';
--
-- Rollback: DROP TABLE "issued_document_payment_lines" (with SET LOCAL mutaba3a.issuing_bypass = 'on' for its trigger).

CREATE TABLE "issued_document_payment_lines" (
    "documentId" UUID NOT NULL,
    "index" INTEGER NOT NULL,
    "organizationId" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "receivedOn" VARCHAR(10) NOT NULL,
    "reference" VARCHAR(100),
    "paymentId" UUID,
    "chequeId" UUID,
    "chequeNumber" VARCHAR(12),
    "chequeBankCode" VARCHAR(3),
    "chequeBranch" VARCHAR(5),
    "chequeAccount" VARCHAR(20),
    "chequeMaturityOn" VARCHAR(10),
    "cardLast4" VARCHAR(4),
    "cardIssuer" VARCHAR(20),
    "tenderedMinor" BIGINT,

    CONSTRAINT "issued_document_payment_lines_pkey" PRIMARY KEY ("documentId", "index"),
    CONSTRAINT "issued_document_payment_lines_amount" CHECK ("amountMinor" >= 0),
    CONSTRAINT "issued_document_payment_lines_tendered" CHECK ("tenderedMinor" IS NULL OR ("method" = 'CASH' AND "tenderedMinor" >= "amountMinor")),
    CONSTRAINT "issued_document_payment_lines_card_last4" CHECK ("cardLast4" IS NULL OR "cardLast4" ~ '^[0-9]{4}$')
);

CREATE INDEX "issued_document_payment_lines_organizationId_paymentId_idx" ON "issued_document_payment_lines"("organizationId", "paymentId");

CREATE TRIGGER "issued_document_payment_lines_immutable" BEFORE UPDATE OR DELETE ON "issued_document_payment_lines" FOR EACH ROW EXECUTE FUNCTION "issuing_refuse_change"();
CREATE TRIGGER "issued_document_payment_lines_no_truncate" BEFORE TRUNCATE ON "issued_document_payment_lines" FOR EACH STATEMENT EXECUTE FUNCTION "issuing_refuse_change"();

-- BACKFILL BEGIN
INSERT INTO "issued_document_payment_lines" ("documentId", "index", "organizationId", "method", "amountMinor", "receivedOn", "reference", "paymentId", "chequeId", "chequeNumber", "chequeBankCode", "chequeBranch", "chequeAccount", "chequeMaturityOn")
SELECT d."id", 0, d."organizationId",
       (d."paymentDetails"->>'method')::"PaymentMethod",
       d."grossMinor",
       d."paymentDetails"->>'receivedOn',
       NULLIF(d."paymentDetails"->>'reference', ''),
       d."paymentId",
       ch."id",
       d."paymentDetails"->'cheque'->>'number',
       d."paymentDetails"->'cheque'->>'bankCode',
       d."paymentDetails"->'cheque'->>'branch',
       d."paymentDetails"->'cheque'->>'account',
       d."paymentDetails"->'cheque'->>'maturityOn'
FROM "issued_documents" d
LEFT JOIN "cheques" ch ON ch."paymentId" = d."paymentId" AND d."paymentDetails"->>'method' = 'CHEQUE'
WHERE jsonb_typeof(d."paymentDetails") = 'object'
  AND NOT EXISTS (SELECT 1 FROM "issued_document_payment_lines" x WHERE x."documentId" = d."id")
ON CONFLICT ("documentId", "index") DO NOTHING;
-- BACKFILL END
