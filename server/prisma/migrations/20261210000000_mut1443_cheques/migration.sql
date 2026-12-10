-- MUT-1443 (epic MUT-1401, ADR-492): one cheque model for cheques received and cheques the business pays with. Additive:
-- two enums, one table, one nullable column on receivables. A CHEQUE payment with no cheque row stays valid.

CREATE TYPE "ChequeDirection" AS ENUM ('RECEIVED', 'ISSUED');
CREATE TYPE "ChequeState" AS ENUM ('IN_HAND', 'DEPOSITED', 'CLEARED', 'BOUNCED', 'ISSUED', 'RETURNED');

CREATE TABLE "cheques" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "direction" "ChequeDirection" NOT NULL,
    "paymentId" UUID,
    "billPaymentId" UUID,
    "expenseId" UUID,
    "number" VARCHAR(12) NOT NULL,
    "bankCode" VARCHAR(3) NOT NULL,
    "branch" VARCHAR(5) NOT NULL,
    "account" VARCHAR(20) NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "maturityOn" VARCHAR(10) NOT NULL,
    "handedOn" VARCHAR(10) NOT NULL,
    "drawerName" VARCHAR(80),
    "payeeName" VARCHAR(80),
    "state" "ChequeState" NOT NULL,
    "previousState" "ChequeState",
    "stateOn" VARCHAR(10) NOT NULL,
    "bundleId" UUID,
    "imageFileId" UUID,
    "readId" UUID,
    "createdByUserId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cheques_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cheques_paymentId_key" ON "cheques"("paymentId");
CREATE UNIQUE INDEX "cheques_billPaymentId_key" ON "cheques"("billPaymentId");
CREATE UNIQUE INDEX "cheques_expenseId_key" ON "cheques"("expenseId");
CREATE INDEX "cheques_organizationId_direction_state_maturityOn_idx" ON "cheques"("organizationId", "direction", "state", "maturityOn");
CREATE INDEX "cheques_organizationId_bundleId_idx" ON "cheques"("organizationId", "bundleId");

ALTER TABLE "cheques" ADD CONSTRAINT "cheques_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_billPaymentId_fkey" FOREIGN KEY ("billPaymentId") REFERENCES "bill_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Exactly one owner, on the side its direction names; digits only, no wider than the uniform file's D120 fields
-- (number N10, account N15); a positive amount.
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_one_owner" CHECK (
    ("direction" = 'RECEIVED' AND "paymentId" IS NOT NULL AND "billPaymentId" IS NULL AND "expenseId" IS NULL)
    OR ("direction" = 'ISSUED' AND "paymentId" IS NULL AND (("billPaymentId" IS NULL) <> ("expenseId" IS NULL)))
);
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_state_fits_direction" CHECK (
    ("direction" = 'RECEIVED' AND "state" IN ('IN_HAND', 'DEPOSITED', 'CLEARED', 'BOUNCED'))
    OR ("direction" = 'ISSUED' AND "state" IN ('ISSUED', 'CLEARED', 'RETURNED'))
);
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_digits" CHECK (
    "number" ~ '^[0-9]{1,10}$' AND "bankCode" ~ '^[0-9]{1,3}$' AND "branch" ~ '^[0-9]{1,5}$' AND "account" ~ '^[0-9]{1,15}$'
);
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_amount_positive" CHECK ("amountMinor" > 0);

-- The Owed a bounced cheque raised when its Received had nothing to reopen. No foreign key, like the column's neighbours.
ALTER TABLE "receivables" ADD COLUMN IF NOT EXISTS "bouncedChequeId" UUID;
