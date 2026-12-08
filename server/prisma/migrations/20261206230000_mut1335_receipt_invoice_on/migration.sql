-- MUT-1335 (epic MUT-1331, ADR-463): a receipt's invoice date, for the library's invoice-date filter and sort.
--
-- "invoiceOn" = the live bill's "issueDate", else the live expense's "occurredOn", else the date read from the
-- receipt ("suggested" -> date -> value, when it is a YYYY-MM-DD day), else NULL. The rule is
-- server/src/receipts/facts.ts `receiptInvoiceOn`, character for character; the store contract runs both.
--
-- Triggers keep it true in the same transaction as every write that can change it, whichever code path writes:
--   * expense_receipts: BEFORE INSERT, and BEFORE UPDATE OF "expenseId", "billId", "suggested", "invoiceOn" (filing, unfiling,
--     moving, a new read; a direct write of the column is recomputed too);
--   * expenses: AFTER UPDATE OF "occurredOn", "deletedAt", "organizationId" (an edit, a delete, a restore, a move);
--   * bills: AFTER UPDATE OF "issueDate", "deletedAt".
-- The expense and bill triggers touch "expenseId"/"billId" of their receipts, which runs the receipt trigger: one
-- definition. Lock order stays expense (or bill) first, then its receipts, as every store method already takes it.
--
-- Additive: an old revision (rolling deploy) neither reads nor writes the column, and the triggers fill it for it.
-- Rollback: DROP TRIGGER x3, DROP FUNCTION x2, DROP INDEX, DROP COLUMN.

ALTER TABLE "expense_receipts" ADD COLUMN IF NOT EXISTS "invoiceOn" VARCHAR(10);

CREATE OR REPLACE FUNCTION "receipt_invoice_on"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  day TEXT;
  read TEXT;
BEGIN
  day := NULL;
  IF NEW."billId" IS NOT NULL THEN
    SELECT b."issueDate" INTO day FROM "bills" b WHERE b."id" = NEW."billId" AND b."deletedAt" IS NULL;
  END IF;
  IF day IS NULL AND NEW."expenseId" IS NOT NULL THEN
    SELECT e."occurredOn" INTO day FROM "expenses" e WHERE e."id" = NEW."expenseId" AND e."deletedAt" IS NULL;
  END IF;
  IF day IS NULL AND jsonb_typeof(NEW."suggested" -> 'date' -> 'value') = 'string' THEN
    read := NEW."suggested" -> 'date' ->> 'value';
    IF read ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN
      day := read;
    END IF;
  END IF;
  NEW."invoiceOn" := day;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "expense_receipts_invoice_on"
  BEFORE INSERT OR UPDATE OF "expenseId", "billId", "suggested", "invoiceOn" ON "expense_receipts"
  FOR EACH ROW EXECUTE FUNCTION "receipt_invoice_on"();

CREATE OR REPLACE FUNCTION "receipt_invoice_on_follow"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'bills' THEN
    UPDATE "expense_receipts" SET "billId" = "billId" WHERE "billId" = NEW."id";
  ELSE
    UPDATE "expense_receipts" SET "expenseId" = "expenseId"
      WHERE "expenseId" = NEW."id" AND "organizationId" IN (OLD."organizationId", NEW."organizationId");
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "expenses_receipt_invoice_on"
  AFTER UPDATE OF "occurredOn", "deletedAt", "organizationId" ON "expenses"
  FOR EACH ROW
  WHEN (OLD."occurredOn" IS DISTINCT FROM NEW."occurredOn" OR OLD."deletedAt" IS DISTINCT FROM NEW."deletedAt" OR OLD."organizationId" IS DISTINCT FROM NEW."organizationId")
  EXECUTE FUNCTION "receipt_invoice_on_follow"();

CREATE TRIGGER "bills_receipt_invoice_on"
  AFTER UPDATE OF "issueDate", "deletedAt" ON "bills"
  FOR EACH ROW
  WHEN (OLD."issueDate" IS DISTINCT FROM NEW."issueDate" OR OLD."deletedAt" IS DISTINCT FROM NEW."deletedAt")
  EXECUTE FUNCTION "receipt_invoice_on_follow"();

-- Backfill: the receipt trigger computes every existing row (production holds hundreds; one statement).
UPDATE "expense_receipts" SET "expenseId" = "expenseId";

-- The invoice-date sort and range (nulls last), ties by upload moment.
CREATE INDEX IF NOT EXISTS "expense_receipts_organizationId_invoiceOn_createdAt_idx" ON "expense_receipts"("organizationId", "invoiceOn", "createdAt");
