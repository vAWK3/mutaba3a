-- MUT-1230 (ADR-445): what the nightly job learned about a person's rhythm, for the moments budget multiplier.
-- Additive only: two nullable columns that every existing row reads as NULL (never computed, which means multiplier 1), and
-- an index for the job's oldest-first batches, so old and new code run together. Nothing is read while MOMENTS_LEARNING is off.
-- Rollback: DROP INDEX "users_momentProfileAt_idx"; ALTER TABLE "users" DROP COLUMN "momentProfile", DROP COLUMN "momentProfileAt";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "momentProfile" JSONB,
ADD COLUMN     "momentProfileAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "users_momentProfileAt_idx" ON "users"("momentProfileAt");
