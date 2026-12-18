-- MUT-2274 (epic MUT-2005): ways to pay on the customer's statement link page. Additive: three new empty tables and
-- two nullable columns on statement_links; no backfill. The older revision never reads them. A link made before this
-- has no snapshot (pay_details_until NULL) and shows no ways to pay until it is sent again.
-- Rollback: DROP TABLE "customer_pay_methods"; DROP TABLE "pay_method_sets"; DROP TABLE "pay_methods";
--           ALTER TABLE "statement_links" DROP COLUMN "payMethodIds", DROP COLUMN "payDetailsUntil";

CREATE TABLE "pay_methods" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "position" INTEGER NOT NULL,
    "onByDefault" BOOLEAN NOT NULL,
    "paymentAccountId" UUID,
    "url" VARCHAR(300),
    "chequePayee" VARCHAR(80),
    "officeHours" VARCHAR(80),
    "bankSharedConfirmedAt" TIMESTAMP(3),
    "bankSharedConfirmedByUserId" UUID,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pay_methods_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pay_methods_kind_check" CHECK ("kind" IN ('BANK_TRANSFER', 'PAY_LINK', 'PHONE', 'OFFICE', 'CHEQUE', 'CASH')),
    CONSTRAINT "pay_methods_bank_account_check" CHECK (("kind" = 'BANK_TRANSFER') = ("paymentAccountId" IS NOT NULL)),
    CONSTRAINT "pay_methods_bank_consent_check" CHECK ("kind" = 'BANK_TRANSFER' OR ("bankSharedConfirmedAt" IS NULL AND "bankSharedConfirmedByUserId" IS NULL)),
    CONSTRAINT "pay_methods_url_check" CHECK (("kind" = 'PAY_LINK') = ("url" IS NOT NULL) AND ("url" IS NULL OR "url" LIKE 'https://%')),
    CONSTRAINT "pay_methods_cheque_payee_check" CHECK ("chequePayee" IS NULL OR "kind" = 'CHEQUE'),
    CONSTRAINT "pay_methods_office_hours_check" CHECK ("officeHours" IS NULL OR "kind" = 'OFFICE')
);

CREATE INDEX "pay_methods_organizationId_idx" ON "pay_methods"("organizationId");

-- One live way of each kind per profile.
CREATE UNIQUE INDEX "pay_methods_organizationId_kind_live_key" ON "pay_methods"("organizationId", "kind") WHERE "archivedAt" IS NULL;

ALTER TABLE "pay_methods" ADD CONSTRAINT "pay_methods_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "pay_method_sets" (
    "organizationId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByUserId" UUID,

    CONSTRAINT "pay_method_sets_pkey" PRIMARY KEY ("organizationId")
);

ALTER TABLE "pay_method_sets" ADD CONSTRAINT "pay_method_sets_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "customer_pay_methods" (
    "customerId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "payMethodIds" UUID[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByUserId" UUID,

    CONSTRAINT "customer_pay_methods_pkey" PRIMARY KEY ("customerId")
);

CREATE INDEX "customer_pay_methods_organizationId_idx" ON "customer_pay_methods"("organizationId");

ALTER TABLE "customer_pay_methods" ADD CONSTRAINT "customer_pay_methods_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "statement_links" ADD COLUMN "payMethodIds" UUID[],
ADD COLUMN "payDetailsUntil" TIMESTAMP(3);
