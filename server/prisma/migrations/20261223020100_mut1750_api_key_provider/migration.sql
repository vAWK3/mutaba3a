-- MUT-1750 (ADR-518 d3): every API key names its partner app.
--
-- Backfill, most certain first: the app whose connection the key made; else Mthool for a key that holds the people
-- directory and none of the client records Malafat requires; else Malafat, whose keys were the only ones before MUT-1881.
-- Rollback: ALTER TABLE "api_keys" DROP COLUMN "provider";
ALTER TABLE "api_keys" ADD COLUMN "provider" "IntegrationProvider";

UPDATE "api_keys" k SET "provider" = i."provider"
FROM "integrations" i
WHERE i."connectedByApiKeyId" = k."id"
  AND (SELECT COUNT(DISTINCT j."provider") FROM "integrations" j WHERE j."connectedByApiKeyId" = k."id") = 1;

UPDATE "api_keys" SET "provider" = 'MTHOOL'
WHERE "provider" IS NULL
  AND "scopes" && ARRAY['people:read', 'people:write']::text[]
  AND NOT ('customers:read' = ANY ("scopes"));

UPDATE "api_keys" SET "provider" = 'MALAFAT' WHERE "provider" IS NULL;

ALTER TABLE "api_keys" ALTER COLUMN "provider" SET NOT NULL;
