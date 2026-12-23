-- MUT-1280 (epic MUT-1277, ADR-564): the general ledger's books row, chart of accounts and mappings. Additive only.
CREATE TYPE "GlBooksStatus" AS ENUM ('REPLAYING', 'ACTIVE');
CREATE TYPE "GlAccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');
CREATE TYPE "GlSystemRole" AS ENUM ('CUSTOMERS_CONTROL', 'SUPPLIERS_CONTROL', 'VAT_OUTPUT', 'VAT_INPUT', 'CASH', 'BANK_DEFAULT', 'CARD_CLEARING_DEFAULT', 'CHEQUES_IN_HAND', 'CHEQUES_ISSUED', 'WITHHOLDING_RECEIVABLE', 'INCOME_DEFAULT', 'INCOME_EXEMPT', 'EXPENSE_UNCATEGORISED', 'BAD_DEBTS', 'FX_DIFFERENCE', 'ROUNDING', 'RETAINED_EARNINGS', 'OPENING_BALANCES', 'SUSPENSE');
CREATE TYPE "GlMappingKind" AS ENUM ('EXPENSE_CATEGORY', 'PAYMENT_ACCOUNT', 'INCOME_RATE', 'PAYMENT_METHOD', 'PARTNER_EVENT');

CREATE TABLE "gl_books" (
  "organizationId" UUID NOT NULL,
  "status" "GlBooksStatus" NOT NULL,
  "homeCurrency" VARCHAR(3) NOT NULL,
  "template" VARCHAR(16) NOT NULL,
  "activatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "gl_books_pkey" PRIMARY KEY ("organizationId"),
  CONSTRAINT "gl_books_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "gl_accounts" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "code" VARCHAR(12) NOT NULL,
  "nameAr" VARCHAR(120) NOT NULL,
  "nameEn" VARCHAR(120) NOT NULL,
  "nameHe" VARCHAR(120) NOT NULL,
  "type" "GlAccountType" NOT NULL,
  "parentId" UUID,
  "form6111Code" VARCHAR(5),
  "systemRole" "GlSystemRole",
  "allowManual" BOOLEAN NOT NULL,
  "archivedAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "gl_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "gl_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "gl_accounts_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "gl_accounts"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX "gl_accounts_organizationId_code_key" ON "gl_accounts"("organizationId", "code");
-- One account per system role in a profile (Prisma can't say a partial index).
CREATE UNIQUE INDEX "gl_accounts_system_role_key" ON "gl_accounts"("organizationId", "systemRole") WHERE "systemRole" IS NOT NULL;

CREATE TABLE "gl_mappings" (
  "organizationId" UUID NOT NULL,
  "kind" "GlMappingKind" NOT NULL,
  "key" VARCHAR(128) NOT NULL,
  "accountId" UUID NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "gl_mappings_pkey" PRIMARY KEY ("organizationId", "kind", "key"),
  CONSTRAINT "gl_mappings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "gl_mappings_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "gl_accounts"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
);
