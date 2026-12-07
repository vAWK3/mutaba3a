-- MUT-1352 (epic MUT-1351, ADR-468): the accountant who gave a trial at set-up. After the pilot a trial carries no
-- cohort, and the MUT-752 CHECK names a referring accountant only on a pilot, so the giver has a column of their own.
-- Additive only: one nullable column, its foreign key, an index and a CHECK every existing row passes (the column is
-- NULL on all of them), so old and new code run together.
-- Rollback: ALTER TABLE "entitlement_grants" DROP CONSTRAINT "entitlement_grants_trial_expiry_check",
--   DROP CONSTRAINT "entitlement_grants_givenByUserId_fkey", DROP COLUMN "givenByUserId";


-- AlterTable
ALTER TABLE "entitlement_grants" ADD COLUMN     "givenByUserId" UUID;

-- A trial always ends.
ALTER TABLE "entitlement_grants"
  ADD CONSTRAINT "entitlement_grants_trial_expiry_check" CHECK ("givenByUserId" IS NULL OR "expiresAt" IS NOT NULL);

-- CreateIndex
CREATE INDEX "entitlement_grants_givenByUserId_idx" ON "entitlement_grants"("givenByUserId");

-- AddForeignKey
ALTER TABLE "entitlement_grants" ADD CONSTRAINT "entitlement_grants_givenByUserId_fkey" FOREIGN KEY ("givenByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
