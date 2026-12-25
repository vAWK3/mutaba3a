-- MUT-2621: who turned a feature off is grantedBy; why is here. Additive and safe to run twice.
ALTER TABLE "user_feature_grants" ADD COLUMN IF NOT EXISTS "reason" VARCHAR(500);
