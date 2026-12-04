-- MUT-1215 (ADR-440): when a client first saw the pilot's grace end, so `pilot_dropped_to_starter` is sent once across devices.
-- Additive only: one nullable column that every existing row reads as NULL (not seen yet), so old and new code run together.
-- Rollback: ALTER TABLE "users" DROP COLUMN "pilotDroppedSeenAt";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "pilotDroppedSeenAt" TIMESTAMP(3);
