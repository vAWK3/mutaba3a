-- MUT-581 (epic MUT-579, ADR-375): the paid-invoice mirror. One row per paid provider invoice, written from the
-- `invoice.paid` webhook (idempotent: unique providerInvoiceId), with refunds and disputes attached. Additive: a new
-- table; old code ignores it. Filled for earlier invoices by `npm run billing:invoices-backfill -- --apply`.
-- Rollback: DROP TABLE "billing_invoices";

-- CreateTable
CREATE TABLE "billing_invoices" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(16) NOT NULL DEFAULT 'stripe',
    "providerInvoiceId" VARCHAR(255) NOT NULL,
    "userId" UUID,
    "subscriptionId" VARCHAR(255),
    "amountNet" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "interval" VARCHAR(8),
    "paidAt" TIMESTAMP(3) NOT NULL,
    "refundedAmount" INTEGER NOT NULL DEFAULT 0,
    "disputedAt" TIMESTAMP(3),
    "payerCustomerId" VARCHAR(255),
    "cardFingerprint" VARCHAR(64),
    "providerChargeId" VARCHAR(255),
    "providerPaymentIntentId" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoices_providerInvoiceId_key" ON "billing_invoices"("providerInvoiceId");

-- CreateIndex
CREATE INDEX "billing_invoices_userId_paidAt_idx" ON "billing_invoices"("userId", "paidAt");

-- CreateIndex
CREATE INDEX "billing_invoices_paidAt_idx" ON "billing_invoices"("paidAt");

-- CreateIndex
CREATE INDEX "billing_invoices_providerChargeId_idx" ON "billing_invoices"("providerChargeId");

-- CreateIndex
CREATE INDEX "billing_invoices_providerPaymentIntentId_idx" ON "billing_invoices"("providerPaymentIntentId");

-- CreateIndex
CREATE INDEX "billing_invoices_cardFingerprint_idx" ON "billing_invoices"("cardFingerprint");

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Amounts are never negative, and a refund never exceeds what was paid.
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_amounts_check" CHECK ("amountNet" >= 0 AND "tax" >= 0 AND "refundedAmount" >= 0 AND "refundedAmount" <= "amountNet" + "tax");
