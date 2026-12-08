-- MUT-1472 (epic MUT-1402, ADR-482): a profile's cards and bank accounts, known only by their last 4 digits, and which
-- one paid an expense, a bill payment or an income payment, and which one a statement is from. Additive: one enum, one
-- table, five nullable columns with RESTRICT foreign keys (accounts are archived, never deleted). No existing value changes.

CREATE TYPE "PaymentAccountKind" AS ENUM ('CARD', 'BANK');

CREATE TABLE "payment_accounts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" "PaymentAccountKind" NOT NULL,
    "label" VARCHAR(40),
    "tail" CHAR(4) NOT NULL,
    "bankCode" VARCHAR(3),
    "currency" VARCHAR(3),
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),
    "createdByUserId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_accounts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "payment_accounts_organizationId_kind_createdAt_id_idx" ON "payment_accounts"("organizationId", "kind", "createdAt", "id");

ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Only the last 4 digits, ever (no full number, expiry or CVV: out of PCI DSS scope). A bank code only on a bank account.
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_tail_digits" CHECK ("tail" ~ '^[0-9]{4}$');
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_bank_code_bank_only" CHECK ("bankCode" IS NULL OR ("kind" = 'BANK' AND "bankCode" ~ '^[0-9]{1,3}$'));

-- One live account per (kind, bank code, last 4 digits), and one live default per kind, in a profile.
CREATE UNIQUE INDEX "payment_accounts_live_tail_key" ON "payment_accounts"("organizationId", "kind", COALESCE("bankCode", ''), "tail") WHERE "archivedAt" IS NULL;
CREATE UNIQUE INDEX "payment_accounts_live_default_key" ON "payment_accounts"("organizationId", "kind") WHERE "isDefault" AND "archivedAt" IS NULL;

-- Which account: on expenses, bill payments, income payments, statement reads and statement Confirms.
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "paymentAccountId" UUID;
ALTER TABLE "bill_payments" ADD COLUMN IF NOT EXISTS "paymentAccountId" UUID;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "paymentAccountId" UUID;
ALTER TABLE "bank_statement_reads" ADD COLUMN IF NOT EXISTS "paymentAccountId" UUID;
ALTER TABLE "bank_statement_confirms" ADD COLUMN IF NOT EXISTS "paymentAccountId" UUID;

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paymentAccountId_fkey" FOREIGN KEY ("paymentAccountId") REFERENCES "payment_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_paymentAccountId_fkey" FOREIGN KEY ("paymentAccountId") REFERENCES "payment_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_paymentAccountId_fkey" FOREIGN KEY ("paymentAccountId") REFERENCES "payment_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_statement_reads" ADD CONSTRAINT "bank_statement_reads_paymentAccountId_fkey" FOREIGN KEY ("paymentAccountId") REFERENCES "payment_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_statement_confirms" ADD CONSTRAINT "bank_statement_confirms_paymentAccountId_fkey" FOREIGN KEY ("paymentAccountId") REFERENCES "payment_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
