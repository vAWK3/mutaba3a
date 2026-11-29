-- MUT-308 (ADR-360): vendor bills, bill payments, their allocations and numbering; posted expenses and bill receipts.
-- Additive: one enum, four new tables, two nullable columns on "expenses" and one on "expense_receipts". The receipt
-- filing CHECK is widened ("FILED" when an expense or a bill is set), which every existing row already satisfies, so old
-- and new code run together during the deploy.
-- Rollback (only while no bill exists):
--   ALTER TABLE "expense_receipts" DROP CONSTRAINT "expense_receipts_filed_has_record";
--   ALTER TABLE "expense_receipts" DROP CONSTRAINT "expense_receipts_one_record";
--   ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_filed_has_record" CHECK (("filingStatus" = 'FILED') = ("expenseId" IS NOT NULL));
--   ALTER TABLE "expense_receipts" DROP COLUMN "billId";
--   ALTER TABLE "expenses" DROP CONSTRAINT "expenses_bill_link_pair"; ALTER TABLE "expenses" DROP COLUMN "billPaymentId", DROP COLUMN "billId";
--   DROP TABLE "bill_allocations"; DROP TABLE "bill_payments"; DROP TABLE "bills"; DROP TABLE "bill_payment_counters"; DROP TYPE "BillStatus";

-- CreateEnum
CREATE TYPE "BillStatus" AS ENUM ('OPEN', 'SETTLED');

-- AlterTable
ALTER TABLE "expense_receipts" ADD COLUMN     "billId" UUID;

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "billId" UUID,
ADD COLUMN     "billPaymentId" UUID;

-- CreateTable
CREATE TABLE "bills" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "vendorId" UUID NOT NULL,
    "vendor" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "grossMinor" BIGINT NOT NULL,
    "vatTreatment" "VatTreatment",
    "vatRateBasisPoints" INTEGER,
    "netMinor" BIGINT,
    "vatMinor" BIGINT,
    "issueDate" VARCHAR(10) NOT NULL,
    "dueDate" VARCHAR(10) NOT NULL,
    "status" "BillStatus" NOT NULL DEFAULT 'OPEN',
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "title" TEXT,
    "reference" VARCHAR(120),
    "notes" TEXT,
    "categoryId" UUID,
    "createdByUserId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_payments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "vendorId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "allocatedMinor" BIGINT NOT NULL DEFAULT 0,
    "paidOn" VARCHAR(10) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" VARCHAR(120),
    "notes" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'POSTED',
    "reversedAt" TIMESTAMP(3),
    "reversalReason" TEXT,
    "requestId" TEXT,
    "clientRequestKey" VARCHAR(64),
    "createdByUserId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bill_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_allocations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "billPaymentId" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "vatMinor" BIGINT,
    "expenseId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bill_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_payment_counters" (
    "organizationId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "next" INTEGER NOT NULL,

    CONSTRAINT "bill_payment_counters_pkey" PRIMARY KEY ("organizationId","year")
);

-- CreateIndex
CREATE INDEX "bills_organizationId_status_dueDate_idx" ON "bills"("organizationId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "bills_organizationId_vendorId_currency_status_idx" ON "bills"("organizationId", "vendorId", "currency", "status");

-- CreateIndex
CREATE INDEX "bills_organizationId_dueDate_id_idx" ON "bills"("organizationId", "dueDate", "id");

-- CreateIndex
CREATE INDEX "bills_vendorId_idx" ON "bills"("vendorId");

-- CreateIndex
CREATE INDEX "bills_categoryId_idx" ON "bills"("categoryId");

-- CreateIndex
CREATE INDEX "bill_payments_organizationId_paidOn_id_idx" ON "bill_payments"("organizationId", "paidOn" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "bill_payments_vendorId_idx" ON "bill_payments"("vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "bill_payments_organizationId_number_key" ON "bill_payments"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "bill_payments_organizationId_clientRequestKey_key" ON "bill_payments"("organizationId", "clientRequestKey");

-- CreateIndex
CREATE INDEX "bill_allocations_organizationId_billId_idx" ON "bill_allocations"("organizationId", "billId");

-- CreateIndex
CREATE INDEX "bill_allocations_organizationId_billPaymentId_idx" ON "bill_allocations"("organizationId", "billPaymentId");

-- CreateIndex
CREATE INDEX "bill_allocations_expenseId_idx" ON "bill_allocations"("expenseId");

-- CreateIndex
CREATE INDEX "expense_receipts_billId_idx" ON "expense_receipts"("billId");

-- CreateIndex
CREATE INDEX "expenses_billPaymentId_idx" ON "expenses"("billPaymentId");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_billPaymentId_fkey" FOREIGN KEY ("billPaymentId") REFERENCES "bill_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_billId_fkey" FOREIGN KEY ("billId") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_billId_fkey" FOREIGN KEY ("billId") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "expense_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_billPaymentId_fkey" FOREIGN KEY ("billPaymentId") REFERENCES "bill_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_billId_fkey" FOREIGN KEY ("billId") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---- CHECKs Prisma can't express ------------------------------------------------------------------------------------

-- A bill: a positive gross, paid within it, SETTLED exactly when paid in full, due on or after it was issued.
ALTER TABLE "bills" ADD CONSTRAINT "bills_gross_positive" CHECK ("grossMinor" > 0);
ALTER TABLE "bills" ADD CONSTRAINT "bills_paid_within_gross" CHECK ("paidMinor" >= 0 AND "paidMinor" <= "grossMinor");
ALTER TABLE "bills" ADD CONSTRAINT "bills_settled_when_paid" CHECK (("status" = 'SETTLED') = ("paidMinor" = "grossMinor"));
ALTER TABLE "bills" ADD CONSTRAINT "bills_due_after_issue" CHECK ("dueDate" >= "issueDate");
-- The four VAT columns, as MUT-302's on expenses (the gross is "grossMinor").
ALTER TABLE "bills" ADD CONSTRAINT "bills_vat_all_or_none" CHECK (
  ("vatTreatment" IS NULL AND "vatRateBasisPoints" IS NULL AND "netMinor" IS NULL AND "vatMinor" IS NULL)
  OR ("vatTreatment" IS NOT NULL AND "vatRateBasisPoints" IS NOT NULL AND "netMinor" IS NOT NULL AND "vatMinor" IS NOT NULL)
);
ALTER TABLE "bills" ADD CONSTRAINT "bills_vat_adds_up" CHECK ("netMinor" IS NULL OR "netMinor" + "vatMinor" = "grossMinor");
ALTER TABLE "bills" ADD CONSTRAINT "bills_vat_zero_unless_standard" CHECK ("vatTreatment" IS NULL OR "vatTreatment" = 'STANDARD_RATED' OR ("vatMinor" = 0 AND "vatRateBasisPoints" = 0));
ALTER TABLE "bills" ADD CONSTRAINT "bills_vat_standard_rate" CHECK ("vatTreatment" IS DISTINCT FROM 'STANDARD_RATED' OR "vatRateBasisPoints" BETWEEN 1 AND 10000);

-- A bill payment: positive, fully allocated while POSTED (B308-4), nothing once REVERSED.
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_allocated_by_status" CHECK (("status" = 'POSTED' AND "allocatedMinor" = "amountMinor") OR ("status" = 'REVERSED' AND "allocatedMinor" = 0));
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_vat_within_amount" CHECK ("vatMinor" IS NULL OR ("vatMinor" >= 0 AND "vatMinor" <= "amountMinor"));

-- A posted expense names its payment and its bill, or neither (D7).
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_bill_link_pair" CHECK (("billPaymentId" IS NULL) = ("billId" IS NULL));

-- One receipt, one record (D8): never both an expense and a bill; FILED exactly when one is set.
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_one_record" CHECK ("expenseId" IS NULL OR "billId" IS NULL);
ALTER TABLE "expense_receipts" DROP CONSTRAINT "expense_receipts_filed_has_record";
ALTER TABLE "expense_receipts" ADD CONSTRAINT "expense_receipts_filed_has_record" CHECK (("filingStatus" = 'FILED') = ("expenseId" IS NOT NULL OR "billId" IS NOT NULL));
