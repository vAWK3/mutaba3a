-- MUT-992 (epic MUT-989, ADR-392, ADR-393): employees of a business profile and their document checklist. Additive: two
-- new enums, two new tables and one nullable column on attachments (the employee a payroll file belongs to). Old code
-- ignores them. No salary, bank or tax column (least data); the ID number is sealed, with a keyed digest for uniqueness.
-- Rollback: DROP TABLE "employee_checklist_items"; DROP TABLE "employees"; DROP TYPE "ChecklistGroup";
--   DROP TYPE "EmployeeDocumentStatus"; DROP INDEX "attachments_organizationId_employeeId_createdAt_idx";
--   ALTER TABLE "attachments" DROP COLUMN "employeeId";

-- CreateEnum
CREATE TYPE "EmployeeDocumentStatus" AS ENUM ('PENDING', 'UPLOADED', 'CONFIRMED', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "ChecklistGroup" AS ENUM ('START', 'LEAVING');

-- AlterTable
ALTER TABLE "attachments" ADD COLUMN     "employeeId" UUID;

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "firstName" VARCHAR(80) NOT NULL,
    "lastName" VARCHAR(80) NOT NULL,
    "idNumberSealed" TEXT,
    "idNumberDigest" VARCHAR(64),
    "idNumberLast4" VARCHAR(4),
    "position" VARCHAR(120),
    "startOn" VARCHAR(10) NOT NULL,
    "endOn" VARCHAR(10),
    "jurisdiction" VARCHAR(2) NOT NULL,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_checklist_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "group" "ChecklistGroup" NOT NULL,
    "itemKey" VARCHAR(60) NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "required" BOOLEAN NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "status" "EmployeeDocumentStatus" NOT NULL DEFAULT 'PENDING',
    "attachmentId" UUID,
    "statusByUserId" UUID,
    "statusAt" TIMESTAMP(3),

    CONSTRAINT "employee_checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employees_organizationId_deletedAt_idx" ON "employees"("organizationId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "employees_organizationId_idNumberDigest_key" ON "employees"("organizationId", "idNumberDigest");

-- CreateIndex
CREATE INDEX "employee_checklist_items_organizationId_idx" ON "employee_checklist_items"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_checklist_items_employeeId_itemKey_key" ON "employee_checklist_items"("employeeId", "itemKey");

-- CreateIndex
CREATE INDEX "attachments_organizationId_employeeId_createdAt_idx" ON "attachments"("organizationId", "employeeId", "createdAt");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_checklist_items" ADD CONSTRAINT "employee_checklist_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_checklist_items" ADD CONSTRAINT "employee_checklist_items_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

