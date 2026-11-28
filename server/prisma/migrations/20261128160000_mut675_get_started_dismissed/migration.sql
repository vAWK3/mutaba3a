-- MUT-675 (ADR-344): when the person dismissed the Get started card (the portal's and the phone's); NULL = not dismissed.
-- Existing accounts: NULL. Additive only (one nullable column, no default, no backfill), so old and new code run together.
-- Rollback: ALTER TABLE "users" DROP COLUMN "getStartedDismissedAt";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "getStartedDismissedAt" TIMESTAMP(3);
