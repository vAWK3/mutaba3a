-- MUT-2863: an owner made one by Malafat's Partner role, so leaving the role ends only that. Additive, nullable; every existing owner stays null.
ALTER TABLE "memberships" ADD COLUMN "ownerThroughMalafatAt" TIMESTAMP(3);
