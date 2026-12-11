-- MUT-962 (ADR-512, unify business and firm 4/5): Firm is a person's plan. A subscription covers the profiles its payer
-- owns; a stored tie to a profile someone owns covers nothing more (entitlement.ts reads ties only on owner-less
-- operator firms, the compat branch). Each such tie is recorded on the profile it named, then cleared.
-- Idempotent: a second run finds no tie to an owned profile.
-- Rollback (one release, until the audit rows age out of use):
--   UPDATE "billing_subscriptions" s SET "organizationId" = (a."metadata"->>'organizationId')::uuid
--   FROM "audit_events" a WHERE a."action" = 'billing.subscription_unbound' AND a."entityId" = s."stripeSubscriptionId";
INSERT INTO "audit_events" ("id", "organizationId", "actorType", "actorId", "action", "entityType", "entityId", "metadata", "requestId", "createdAt")
SELECT gen_random_uuid(), s."organizationId", 'SYSTEM', NULL, 'billing.subscription_unbound', 'billing_subscription', s."stripeSubscriptionId",
       jsonb_build_object('organizationId', s."organizationId", 'tier', s."tier", 'status', s."status", 'source', 'migration:mut962'),
       NULL, NOW()
FROM "billing_subscriptions" s
JOIN "organizations" o ON o."id" = s."organizationId"
WHERE s."organizationId" IS NOT NULL AND (o."ownerUserId" IS NOT NULL OR o."personalOwnerUserId" IS NOT NULL);

UPDATE "billing_subscriptions" s SET "organizationId" = NULL
FROM "organizations" o
WHERE o."id" = s."organizationId" AND s."organizationId" IS NOT NULL AND (o."ownerUserId" IS NOT NULL OR o."personalOwnerUserId" IS NOT NULL);
