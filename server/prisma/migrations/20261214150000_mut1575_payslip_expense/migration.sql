-- MUT-1575 (epic MUT-989, ADR-559): a payslip proves a salary expense. Additive: one nullable column, its index and its
-- foreign key (a deleted expense leaves the payslip filed, unlinked), and one live payslip per expense (raw SQL: Prisma
-- cannot express a partial unique index). No backfill: existing payslips stay unlinked.
-- Rollback: DROP INDEX "payslips_live_expense_key"; ALTER TABLE "payslips" DROP COLUMN "expenseId";

ALTER TABLE "payslips" ADD COLUMN "expenseId" UUID;

CREATE INDEX "payslips_expenseId_idx" ON "payslips"("expenseId");

ALTER TABLE "payslips" ADD CONSTRAINT "payslips_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "payslips_live_expense_key" ON "payslips"("expenseId") WHERE "expenseId" IS NOT NULL AND "supersededAt" IS NULL AND "withdrawnAt" IS NULL;
