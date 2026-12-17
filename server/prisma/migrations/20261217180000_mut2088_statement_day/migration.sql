-- MUT-2088 (ADR-638, epic MUT-2085): the day of the month the person chose for an account's statement. Additive: one
-- nullable column (metadata-only, no rewrite, no backfill; null = learning from their confirmed statements) and one
-- CHECK every existing row satisfies. A learned day is never stored.
ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS "statementDay" SMALLINT;
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_statement_day_range" CHECK ("statementDay" IS NULL OR "statementDay" BETWEEN 1 AND 28);

-- The schedule reads a profile's statements by account, newest upload first.
CREATE INDEX IF NOT EXISTS "bank_statement_reads_organizationId_paymentAccountId_createdAt_idx" ON "bank_statement_reads" ("organizationId", "paymentAccountId", "createdAt");
