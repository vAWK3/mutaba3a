-- MUT-992 (epic MUT-989, ADR-396): the enum values payroll needs, alone in their migration (PATTERNS: Postgres refuses
-- to use a value inside the transaction that added it). Additive: old code never writes them.
--   AttachmentKind EMPLOYEE_DOCUMENT (MUT-992) and PAYSLIP (MUT-994); AuditActorType GUEST_LINK (MUT-993's upload links).
-- To revert: no row may hold them; Postgres can't drop an enum value, so recreate the types without them.

-- AlterEnum
ALTER TYPE "AttachmentKind" ADD VALUE 'EMPLOYEE_DOCUMENT';
ALTER TYPE "AttachmentKind" ADD VALUE 'PAYSLIP';

-- AlterEnum
ALTER TYPE "AuditActorType" ADD VALUE 'GUEST_LINK';
