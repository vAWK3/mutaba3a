-- MUT-1013 (epic MUT-1006): AI receipt reading opt-in on the person: the consent time and version, the offer's
-- "Not now" version, and the one-time backfill's time. Additive only: four nullable columns every existing row reads as
-- NULL (off, never answered, never backfilled), so old and new code run together.
-- Rollback: ALTER TABLE "users" DROP COLUMN "receiptAiConsentAt", DROP COLUMN "receiptAiConsentVersion",
--   DROP COLUMN "receiptAiOfferDismissedVersion", DROP COLUMN "receiptAiBackfilledAt";

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "receiptAiBackfilledAt" TIMESTAMP(3),
ADD COLUMN     "receiptAiConsentAt" TIMESTAMP(3),
ADD COLUMN     "receiptAiConsentVersion" VARCHAR(16),
ADD COLUMN     "receiptAiOfferDismissedVersion" VARCHAR(16);
