-- MUT-2121 (epic MUT-2120, ADR-638): the profile logging starts in (no FK: a gone profile reads as none) and the switch that hides the person's own Personal profile.
-- Rollback: ALTER TABLE "users" DROP COLUMN "defaultProfileId", DROP COLUMN "personalHidden";

ALTER TABLE "users" ADD COLUMN     "defaultProfileId" UUID,
ADD COLUMN     "personalHidden" BOOLEAN NOT NULL DEFAULT false;
