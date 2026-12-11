-- MUT-959 (ADR-512, unify business and firm 1/5): team features follow the owner's `team_access` feature, so every
-- owner of a profile with firm features on gets the flag and no team closes. Idempotent: an open grant is left as it
-- is, a revoked one is reopened, a missing one is created. Operator firms (no owner) keep `firmEnabledAt` until MUT-960.
INSERT INTO "user_feature_grants" ("id", "userId", "feature", "grantedBy", "grantedAt", "revokedAt")
SELECT gen_random_uuid(), owners."ownerUserId", 'team_access', 'migration:mut959', NOW(), NULL
FROM (SELECT DISTINCT "ownerUserId" FROM "organizations" WHERE "firmEnabledAt" IS NOT NULL AND "ownerUserId" IS NOT NULL AND "personalOwnerUserId" IS NULL) AS owners
ON CONFLICT ("userId", "feature") DO UPDATE SET "revokedAt" = NULL, "grantedBy" = 'migration:mut959', "grantedAt" = NOW()
WHERE "user_feature_grants"."revokedAt" IS NOT NULL;
