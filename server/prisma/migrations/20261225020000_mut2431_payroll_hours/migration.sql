-- MUT-2431 (epic MUT-1747, ADR-780): approved months of hours an HR app files to one accountant's access. Additive: one new
-- table, nothing else changes and there is nothing to backfill. The figures are one sealed value. Old code ignores it.
-- Rollback: turn PAYROLL_HOURS off, then DROP TABLE "payroll_hours_filings";

-- CreateTable
CREATE TABLE "payroll_hours_filings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "grantId" UUID,
    "version" INTEGER NOT NULL,
    "figuresSealed" TEXT NOT NULL,
    "figuresDigest" VARCHAR(64) NOT NULL,
    "firstFiledAt" TIMESTAMP(3) NOT NULL,
    "figuresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "stateVersion" INTEGER NOT NULL DEFAULT 1,
    "announcedState" VARCHAR(16) NOT NULL DEFAULT 'hours_filed',
    "announcedPayslipId" UUID,
    "announcedPaidOn" VARCHAR(10),

    CONSTRAINT "payroll_hours_filings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payroll_hours_filings_organizationId_month_idx" ON "payroll_hours_filings"("organizationId", "month");

-- CreateIndex
CREATE INDEX "payroll_hours_filings_grantId_idx" ON "payroll_hours_filings"("grantId");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_hours_filings_employeeId_month_key" ON "payroll_hours_filings"("employeeId", "month");

-- AddForeignKey
ALTER TABLE "payroll_hours_filings" ADD CONSTRAINT "payroll_hours_filings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_hours_filings" ADD CONSTRAINT "payroll_hours_filings_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "directory_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_hours_filings" ADD CONSTRAINT "payroll_hours_filings_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "accountant_grants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Prisma's schema can't express these; they live here only.
ALTER TABLE "payroll_hours_filings" ADD CONSTRAINT "payroll_hours_filings_month_format" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "payroll_hours_filings" ADD CONSTRAINT "payroll_hours_filings_versions" CHECK ("version" >= 1 AND "stateVersion" >= 1);
ALTER TABLE "payroll_hours_filings" ADD CONSTRAINT "payroll_hours_filings_announced" CHECK (
    ("announcedState" = 'hours_filed' AND "announcedPayslipId" IS NULL AND "announcedPaidOn" IS NULL)
    OR ("announcedState" = 'payslip_filed' AND "announcedPayslipId" IS NOT NULL AND "announcedPaidOn" IS NULL)
    OR ("announcedState" = 'paid' AND "announcedPayslipId" IS NOT NULL AND "announcedPaidOn" IS NOT NULL)
);
