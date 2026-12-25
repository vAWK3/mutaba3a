-- MUT-2574 (epic MUT-1747, ADR-395 d2): whether an office's owner lets a staff member open clients' payroll. Additive,
-- off for everyone: the office's owners turn it on per person.
-- Rollback: ALTER TABLE "office_member_scopes" DROP COLUMN "payroll";

ALTER TABLE "office_member_scopes" ADD COLUMN "payroll" BOOLEAN NOT NULL DEFAULT false;
