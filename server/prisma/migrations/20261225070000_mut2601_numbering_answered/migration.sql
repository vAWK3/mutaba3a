-- MUT-2601: firms that saved starting numbers (Malafat's Numbering card) were never marked as having answered the
-- numbering question, so issuing stayed refused. Stamps them with the time of their first saved number. No counter changes.
-- Data only, nothing to roll back in the schema.

-- Backfill (idempotent)
INSERT INTO "issuing_setup" ("organizationId", "numberingAnsweredAt", "updatedAt")
SELECT "organizationId", MIN("createdAt"), (now() AT TIME ZONE 'UTC')
FROM "audit_events"
WHERE "action" = 'issuing.starting_number_set'
GROUP BY "organizationId"
ON CONFLICT ("organizationId") DO UPDATE
SET "numberingAnsweredAt" = EXCLUDED."numberingAnsweredAt", "updatedAt" = EXCLUDED."updatedAt"
WHERE "issuing_setup"."numberingAnsweredAt" IS NULL;
