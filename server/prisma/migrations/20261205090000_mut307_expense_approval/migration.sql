-- MUT-307 (firm-books §5, ADR-099): expense approval on a firm. Additive only: one enum, four expense columns, one
-- organization column, one index and one CHECK. Every existing row is APPROVED and every firm starts with approval off,
-- so old code reads the same totals (rolling deploy safe).
-- Rollback: ALTER TABLE "expenses" DROP CONSTRAINT "expenses_rejection_reason_check", DROP COLUMN "approval",
--   DROP COLUMN "decidedByUserId", DROP COLUMN "decidedAt", DROP COLUMN "rejectionReason";
--   ALTER TABLE "organizations" DROP COLUMN "requireApproval"; DROP TYPE "ExpenseApproval";

-- CreateEnum
CREATE TYPE "ExpenseApproval" AS ENUM ('APPROVED', 'PENDING', 'REJECTED');

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN "requireApproval" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN "approval" "ExpenseApproval" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN "decidedByUserId" UUID,
ADD COLUMN "decidedAt" TIMESTAMP(3),
ADD COLUMN "rejectionReason" TEXT;

-- A rejection always says why; no other state carries a reason.
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_rejection_reason_check"
  CHECK (("approval" = 'REJECTED') = ("rejectionReason" IS NOT NULL));

-- CreateIndex
CREATE INDEX "expenses_organizationId_approval_idx" ON "expenses"("organizationId", "approval");
