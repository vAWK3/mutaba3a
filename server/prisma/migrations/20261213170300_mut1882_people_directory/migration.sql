-- MUT-1882 (ADR-543, Mthool ADR 0001 d1-d2): the people directory. `employees` becomes `directory_employees`, keeping every
-- row and every id, so payslips, checklist items and upload links (their foreign keys follow the rename) never change.
-- The job title moves to MTB3A's own payroll extension; the directory gains the optional linked account. Rollback:
-- ALTER TABLE "directory_employees" ADD COLUMN "position" VARCHAR(120); UPDATE "directory_employees" d SET "position" =
-- p."position" FROM "employee_payroll" p WHERE p."employeeId" = d."id"; DROP TABLE "people_events"; DROP TYPE
-- "PeopleEventType"; DROP TABLE "employee_payroll"; ALTER TABLE "directory_employees" DROP COLUMN "linkedUserId";
-- then rename the table, its constraint and indexes back.

ALTER TABLE "employees" RENAME TO "directory_employees";
ALTER TABLE "directory_employees" RENAME CONSTRAINT "employees_pkey" TO "directory_employees_pkey";
ALTER TABLE "directory_employees" RENAME CONSTRAINT "employees_organizationId_fkey" TO "directory_employees_organizationId_fkey";
ALTER INDEX "employees_organizationId_deletedAt_idx" RENAME TO "directory_employees_organizationId_deletedAt_idx";
ALTER INDEX "employees_organizationId_idNumberDigest_key" RENAME TO "directory_employees_organizationId_idNumberDigest_key";

ALTER TABLE "directory_employees" ADD COLUMN "linkedUserId" UUID;

CREATE TABLE "employee_payroll" (
    "employeeId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "position" VARCHAR(120),
    CONSTRAINT "employee_payroll_pkey" PRIMARY KEY ("employeeId")
);
CREATE INDEX "employee_payroll_organizationId_idx" ON "employee_payroll"("organizationId");
ALTER TABLE "employee_payroll" ADD CONSTRAINT "employee_payroll_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "directory_employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every existing employee gets its payroll row, carrying the title it had.
INSERT INTO "employee_payroll" ("employeeId", "organizationId", "position") SELECT "id", "organizationId", "position" FROM "directory_employees";
ALTER TABLE "directory_employees" DROP COLUMN "position";

CREATE TYPE "PeopleEventType" AS ENUM ('EMPLOYEE_CREATED', 'EMPLOYEE_UPDATED', 'EMPLOYEE_ENDED');
CREATE TABLE "people_events" (
    "seq" SERIAL NOT NULL,
    "organizationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "type" "PeopleEventType" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "people_events_pkey" PRIMARY KEY ("seq")
);
CREATE INDEX "people_events_organizationId_seq_idx" ON "people_events"("organizationId", "seq");
ALTER TABLE "people_events" ADD CONSTRAINT "people_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
