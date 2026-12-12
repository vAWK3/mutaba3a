-- MUT-1800 (epic MUT-1402, ADR-527): supplier credits, their applications to bills and expenses, and a bill's outstanding
-- net of them. Additive: two new tables, one column on bills (default 0, so every existing bill keeps its outstanding),
-- one nullable column on expense_receipts. The two widened CHECKs accept every existing row (credited = 0, no credit
-- link). An old revision (rolling deploy) never writes the new columns, and every row it writes still passes.
--
-- Rollback (only while no credit exists): DROP the two tables and the two columns, then re-add the previous CHECKs:
--   ALTER TABLE "bills" ADD CONSTRAINT "bills_paid_within_gross" CHECK ("paidMinor" >= 0 AND "paidMinor" <= "grossMinor");
--   ALTER TABLE "bills" ADD CONSTRAINT "bills_settled_when_paid" CHECK (("status" = 'SETTLED') = ("paidMinor" = "grossMinor"));
--   ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_filed_has_record" CHECK (("filingStatus" = 'FILED') = ("expenseId" IS NOT NULL OR "billId" IS NOT NULL));

-- AlterTable
ALTER TABLE "bills" ADD COLUMN "creditedMinor" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "expense_receipts" ADD COLUMN "supplierCreditId" UUID;

-- CreateTable
CREATE TABLE "supplier_credits" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "vendorId" UUID NOT NULL,
    "vendor" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "appliedMinor" BIGINT NOT NULL DEFAULT 0,
    "issueDate" VARCHAR(10) NOT NULL,
    "reference" VARCHAR(120),
    "referencedNumber" VARCHAR(40),
    "netMinor" BIGINT,
    "vatMinor" BIGINT,
    "status" VARCHAR(8) NOT NULL DEFAULT 'OPEN',
    "createdByUserId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_credit_applications" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "creditId" UUID NOT NULL,
    "billId" UUID,
    "expenseId" UUID,
    "amountMinor" BIGINT NOT NULL,
    "appliedOn" VARCHAR(10) NOT NULL,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "reversedByUserId" UUID,

    CONSTRAINT "supplier_credit_applications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_credits_organizationId_vendorId_currency_status_idx" ON "supplier_credits"("organizationId", "vendorId", "currency", "status");
CREATE INDEX "supplier_credits_organizationId_issueDate_idx" ON "supplier_credits"("organizationId", "issueDate");
CREATE INDEX "supplier_credits_vendorId_idx" ON "supplier_credits"("vendorId");
CREATE INDEX "supplier_credit_applications_organizationId_billId_idx" ON "supplier_credit_applications"("organizationId", "billId");
CREATE INDEX "supplier_credit_applications_organizationId_expenseId_idx" ON "supplier_credit_applications"("organizationId", "expenseId");
CREATE INDEX "supplier_credit_applications_organizationId_appliedOn_idx" ON "supplier_credit_applications"("organizationId", "appliedOn");
CREATE INDEX "supplier_credit_applications_creditId_idx" ON "supplier_credit_applications"("creditId");
CREATE UNIQUE INDEX "expense_receipts_supplierCreditId_key" ON "expense_receipts"("supplierCreditId");

-- AddForeignKey
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_supplierCreditId_fkey" FOREIGN KEY ("supplierCreditId") REFERENCES "supplier_credits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_credit_applications" ADD CONSTRAINT "supplier_credit_applications_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_credit_applications" ADD CONSTRAINT "supplier_credit_applications_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "supplier_credits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_credit_applications" ADD CONSTRAINT "supplier_credit_applications_billId_fkey" FOREIGN KEY ("billId") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_credit_applications" ADD CONSTRAINT "supplier_credit_applications_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A credit: positive, applied within it, APPLIED exactly when all of it is applied (T5, T6).
ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_applied_within_amount" CHECK ("appliedMinor" >= 0 AND "appliedMinor" <= "amountMinor");
ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_status" CHECK ("status" IN ('OPEN', 'APPLIED') AND (("status" = 'APPLIED') = ("appliedMinor" = "amountMinor")));
ALTER TABLE "supplier_credits" ADD CONSTRAINT "supplier_credits_vat_positive" CHECK (("netMinor" IS NULL OR "netMinor" >= 0) AND ("vatMinor" IS NULL OR "vatMinor" >= 0));

-- An application: positive, against exactly one bill or one expense.
ALTER TABLE "supplier_credit_applications" ADD CONSTRAINT "supplier_credit_applications_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "supplier_credit_applications" ADD CONSTRAINT "supplier_credit_applications_one_target" CHECK (("billId" IS NULL) <> ("expenseId" IS NULL));

-- A bill: paid and credited together never past its gross; SETTLED exactly when they reach it.
ALTER TABLE "bills" DROP CONSTRAINT "bills_paid_within_gross";
ALTER TABLE "bills" ADD CONSTRAINT "bills_paid_within_gross" CHECK ("paidMinor" >= 0 AND "creditedMinor" >= 0 AND "paidMinor" + "creditedMinor" <= "grossMinor");
ALTER TABLE "bills" DROP CONSTRAINT "bills_settled_when_paid";
ALTER TABLE "bills" ADD CONSTRAINT "bills_settled_when_paid" CHECK (("status" = 'SETTLED') = ("paidMinor" + "creditedMinor" = "grossMinor"));

-- A receipt: FILED when it is on an expense or a bill, or when it is the document of a supplier credit. A credit note
-- already on an expense keeps its expense link beside the credit's; unfiling the expense leaves it TO_REVIEW as before.
ALTER TABLE "expense_receipts" DROP CONSTRAINT "expense_receipts_filed_has_record";
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_filed_has_record" CHECK (
  (("filingStatus" = 'FILED') = ("expenseId" IS NOT NULL OR "billId" IS NOT NULL))
  OR ("filingStatus" = 'FILED' AND "supplierCreditId" IS NOT NULL)
);
