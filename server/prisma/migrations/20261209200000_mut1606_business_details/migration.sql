-- MUT-1606 (ADR-488, plan mut-1580-1578): the business's own receiving bank account, printed on invoices, and whether
-- its customers pay by transfer. Additive: six nullable or constant-default columns (metadata-only in Postgres 11+, no
-- rewrite, no backfill) and their CHECKs and one partial unique index. Every existing row already satisfies them (all
-- new columns null, onDocuments false). Overrides ADR-482 d2 for the one printed account only (Basel, 2026-12-09).

ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS "bankName" VARCHAR(60);
ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS "branchCode" VARCHAR(4);
ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS "accountNumber" VARCHAR(20);
ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS "holderName" VARCHAR(80);
ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS "iban" VARCHAR(34);
ALTER TABLE "payment_accounts" ADD COLUMN IF NOT EXISTS "onDocuments" BOOLEAN NOT NULL DEFAULT false;

-- Transfer details belong to bank accounts: a card never has any, and is never printed.
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_transfer_bank_only" CHECK ("kind" = 'BANK' OR ("bankName" IS NULL AND "branchCode" IS NULL AND "accountNumber" IS NULL AND "holderName" IS NULL AND "iban" IS NULL AND NOT "onDocuments"));
-- Basel's rule: the full details live only on the account printed on invoices.
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_full_details_printed_only" CHECK ("onDocuments" OR ("branchCode" IS NULL AND "accountNumber" IS NULL AND "holderName" IS NULL AND "iban" IS NULL));
-- An archived account is never printed.
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_on_documents_live" CHECK (NOT "onDocuments" OR "archivedAt" IS NULL);
-- Digits only; the number's last 4 digits are the account's tail; an IBAN's shape (mod-97 is checked by the API).
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_branch_code_digits" CHECK ("branchCode" IS NULL OR "branchCode" ~ '^[0-9]{1,4}$');
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_account_number_tail" CHECK ("accountNumber" IS NULL OR ("accountNumber" ~ '^[0-9]{4,20}$' AND right("accountNumber", 4) = "tail"));
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_iban_shape" CHECK ("iban" IS NULL OR "iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$');

-- At most one account per profile is printed on invoices.
CREATE UNIQUE INDEX "payment_accounts_on_documents_key" ON "payment_accounts"("organizationId") WHERE "onDocuments";

-- Customers pay this business by transfer: null = not asked yet. Only ever set on a BUSINESS profile.
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "customersPayByTransfer" BOOLEAN;
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_pay_by_transfer_business_check" CHECK ("customersPayByTransfer" IS NULL OR "profileType" = 'BUSINESS');
