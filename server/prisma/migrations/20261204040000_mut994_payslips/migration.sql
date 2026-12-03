-- MUT-994 (epic MUT-989, ADR-396): payslips, one file per employee and month, filed by the accountant. Additive: one new
-- table. One live (not superseded, not withdrawn) payslip per employee and month, held by a partial unique index; a
-- replacement keeps the earlier row and its file for the audit trail. Old code ignores it.
-- Rollback: DROP TABLE "payslips";

-- CreateTable
CREATE TABLE "payslips" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "attachmentId" UUID NOT NULL,
    "uploadedByUserId" UUID,
    "uploadedAt" TIMESTAMP(3) NOT NULL,
    "supersededAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payslips_employeeId_month_idx" ON "payslips"("employeeId", "month");

-- CreateIndex
CREATE INDEX "payslips_organizationId_month_idx" ON "payslips"("organizationId", "month");

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma's schema can't express these two; they live here only.
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_month_format" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
CREATE UNIQUE INDEX "payslips_live_key" ON "payslips"("employeeId", "month") WHERE "supersededAt" IS NULL AND "withdrawnAt" IS NULL;
