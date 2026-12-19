-- MUT-1322 (ADR-705): withholding tax (ניכוי במקור). ADDITIVE ONLY: two columns on each table, constant defaults (no
-- rewrite on Postgres 11+), no backfill. Every existing row reads as no withholding.
ALTER TABLE "payments" ADD COLUMN "withheldMinor" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "payments" ADD COLUMN "withholdingRateBp" INTEGER;
-- The withheld part is part of the amount, and some money always comes in.
ALTER TABLE "payments" ADD CONSTRAINT "payments_withheld_range" CHECK ("withheldMinor" >= 0 AND ("withheldMinor" = 0 OR "withheldMinor" < "amountMinor"));
ALTER TABLE "payments" ADD CONSTRAINT "payments_withholding_rate_range" CHECK ("withholdingRateBp" IS NULL OR ("withholdingRateBp" > 0 AND "withholdingRateBp" < 10000));

ALTER TABLE "issued_documents" ADD COLUMN "withheldMinor" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "issued_documents" ADD COLUMN "withholdingRateBp" INTEGER;
-- Only a receipt (400) and an invoice-receipt (320) carry withholding, and never all of their gross.
ALTER TABLE "issued_documents" ADD CONSTRAINT "issued_documents_withheld_money_docs" CHECK ("withheldMinor" = 0 OR ("docType" IN ('RECEIPT', 'TAX_INVOICE_RECEIPT') AND "withheldMinor" > 0 AND "withheldMinor" < "grossMinor"));
