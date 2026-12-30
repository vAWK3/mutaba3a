-- Read-only. Counts and dates only: no ids, names or addresses. What ends for live people and businesses before
-- 31 January 2027 (Jerusalem days, weeks from Monday). psql "$URL" -X -f server/scripts/period-ends.sql   Another day: -v before=2027-03-15
\set ON_ERROR_STOP on
\if :{?before}
\else
\set before 2027-01-31
\endif
BEGIN TRANSACTION READ ONLY;
\echo '1. Ends before' :before ', by kind and week'
WITH t AS (SELECT now() AT TIME ZONE 'UTC' AS now),
person AS (SELECT u."id", u."trialStartedAt" FROM "users" u WHERE u."status" = 'ACTIVE' AND u."deleteAfter" IS NULL),
paying AS (SELECT DISTINCT a."userId" AS id FROM "billing_subscriptions" s JOIN "billing_accounts" a ON a."id" = s."billingAccountId"
           WHERE s."status" IN ('active', 'trialing', 'past_due') AND a."userId" IS NOT NULL),
live_grant AS (SELECT g.* FROM "entitlement_grants" g, t WHERE g."revokedAt" IS NULL AND (g."expiresAt" IS NULL OR g."expiresAt" > t.now)),
-- Of several live grants the one that ends last decides; one without an end means nothing ends.
last_grant AS (
  SELECT DISTINCT ON (g."userId", g."organizationId", g."tier" = 'ACCOUNTANT') g.*
  FROM live_grant g WHERE g."organizationId" IS NOT NULL OR g."userId" IN (SELECT id FROM person)
  ORDER BY g."userId", g."organizationId", g."tier" = 'ACCOUNTANT', g."expiresAt" DESC NULLS FIRST),
raw AS (
  SELECT CASE WHEN g."organizationId" IS NOT NULL THEN 'grant to one business'
              WHEN g."tier" = 'ACCOUNTANT' THEN 'Accountant plan given to a person'
              WHEN g."givenByUserId" IS NOT NULL AND g."cohort" IS NOT NULL THEN 'pilot, given by an accountant'
              WHEN g."givenByUserId" IS NOT NULL THEN 'accountant trial (after the pilot)'
              WHEN g."cohort" IS NOT NULL THEN 'pilot'
              ELSE 'grant to a person, no pilot' END AS kind,
         g."expiresAt" AS ends_at, g."userId" AS user_id
  FROM last_grant g WHERE g."expiresAt" IS NOT NULL
  UNION ALL
  SELECT 'own 30-day trial, nothing else covers', p."trialStartedAt" + interval '30 days', p."id" FROM person p, t
  WHERE p."trialStartedAt" + interval '30 days' > t.now AND p."id" NOT IN (SELECT id FROM paying)
    AND NOT EXISTS (SELECT 1 FROM live_grant g WHERE g."userId" = p."id" AND g."tier" <> 'ACCOUNTANT')
  UNION ALL
  SELECT CASE WHEN s."status" = 'trialing' AND NOT s."cancelAtPeriodEnd" THEN 'STRIPE CHARGES: card trial ends'
              WHEN s."cancelAtPeriodEnd" THEN 'paid plan, cancelled, ends'
              ELSE 'STRIPE CHARGES: paid plan renews' END, s."currentPeriodEnd", a."userId"
  FROM "billing_subscriptions" s JOIN "billing_accounts" a ON a."id" = s."billingAccountId", t
  WHERE s."status" IN ('active', 'trialing') AND s."currentPeriodEnd" > t.now
  UNION ALL
  SELECT 'app switched on for one business', e."endsAt", NULL FROM "profile_entitlements" e, t
  WHERE e."revokedAt" IS NULL AND e."endsAt" > t.now
  UNION ALL
  SELECT 'pilot or grant moved to one business (Barmajiyat)', ((g.value ->> 'until')::date + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem' AT TIME ZONE 'UTC', NULL
  FROM "suite_orgs" o, jsonb_array_elements(COALESCE(o."state" -> 'planGrants', '[]'::jsonb)) g, t
  WHERE g.value ->> 'until' IS NOT NULL AND ((g.value ->> 'until')::date + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem' AT TIME ZONE 'UTC' > t.now),
ends AS (SELECT kind, ((ends_at - interval '1 millisecond') AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Jerusalem')::date AS last_day,
                COALESCE(user_id IN (SELECT id FROM paying), false) AS has_subscription FROM raw)
SELECT kind, to_char(date_trunc('week', last_day), 'YYYY-MM-DD') AS week_from, count(*) AS ending,
       count(*) FILTER (WHERE has_subscription) AS of_them_with_a_live_subscription, min(last_day) AS earliest_last_day
FROM ends WHERE last_day < DATE :'before' GROUP BY 1, 2 ORDER BY 1, 2;
\echo '2. Every kind, with no limit on the day: how many end at all, and the earliest day'
WITH t AS (SELECT now() AT TIME ZONE 'UTC' AS now),
person AS (SELECT u."id", u."trialStartedAt" FROM "users" u WHERE u."status" = 'ACTIVE' AND u."deleteAfter" IS NULL),
paying AS (SELECT DISTINCT a."userId" AS id FROM "billing_subscriptions" s JOIN "billing_accounts" a ON a."id" = s."billingAccountId"
           WHERE s."status" IN ('active', 'trialing', 'past_due') AND a."userId" IS NOT NULL),
live_grant AS (SELECT g.* FROM "entitlement_grants" g, t WHERE g."revokedAt" IS NULL AND (g."expiresAt" IS NULL OR g."expiresAt" > t.now)),
-- Of several live grants the one that ends last decides; one without an end means nothing ends.
last_grant AS (
  SELECT DISTINCT ON (g."userId", g."organizationId", g."tier" = 'ACCOUNTANT') g.*
  FROM live_grant g WHERE g."organizationId" IS NOT NULL OR g."userId" IN (SELECT id FROM person)
  ORDER BY g."userId", g."organizationId", g."tier" = 'ACCOUNTANT', g."expiresAt" DESC NULLS FIRST),
raw AS (
  SELECT CASE WHEN g."organizationId" IS NOT NULL THEN 'grant to one business'
              WHEN g."tier" = 'ACCOUNTANT' THEN 'Accountant plan given to a person'
              WHEN g."givenByUserId" IS NOT NULL AND g."cohort" IS NOT NULL THEN 'pilot, given by an accountant'
              WHEN g."givenByUserId" IS NOT NULL THEN 'accountant trial (after the pilot)'
              WHEN g."cohort" IS NOT NULL THEN 'pilot'
              ELSE 'grant to a person, no pilot' END AS kind,
         g."expiresAt" AS ends_at, g."userId" AS user_id
  FROM last_grant g WHERE g."expiresAt" IS NOT NULL
  UNION ALL
  SELECT 'own 30-day trial, nothing else covers', p."trialStartedAt" + interval '30 days', p."id" FROM person p, t
  WHERE p."trialStartedAt" + interval '30 days' > t.now AND p."id" NOT IN (SELECT id FROM paying)
    AND NOT EXISTS (SELECT 1 FROM live_grant g WHERE g."userId" = p."id" AND g."tier" <> 'ACCOUNTANT')
  UNION ALL
  SELECT CASE WHEN s."status" = 'trialing' AND NOT s."cancelAtPeriodEnd" THEN 'STRIPE CHARGES: card trial ends'
              WHEN s."cancelAtPeriodEnd" THEN 'paid plan, cancelled, ends'
              ELSE 'STRIPE CHARGES: paid plan renews' END, s."currentPeriodEnd", a."userId"
  FROM "billing_subscriptions" s JOIN "billing_accounts" a ON a."id" = s."billingAccountId", t
  WHERE s."status" IN ('active', 'trialing') AND s."currentPeriodEnd" > t.now
  UNION ALL
  SELECT 'app switched on for one business', e."endsAt", NULL FROM "profile_entitlements" e, t
  WHERE e."revokedAt" IS NULL AND e."endsAt" > t.now
  UNION ALL
  SELECT 'pilot or grant moved to one business (Barmajiyat)', ((g.value ->> 'until')::date + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem' AT TIME ZONE 'UTC', NULL
  FROM "suite_orgs" o, jsonb_array_elements(COALESCE(o."state" -> 'planGrants', '[]'::jsonb)) g, t
  WHERE g.value ->> 'until' IS NOT NULL AND ((g.value ->> 'until')::date + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem' AT TIME ZONE 'UTC' > t.now),
ends AS (SELECT kind, ((ends_at - interval '1 millisecond') AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Jerusalem')::date AS last_day,
                COALESCE(user_id IN (SELECT id FROM paying), false) AS has_subscription FROM raw)
SELECT kind, count(*) AS ending, min(last_day) AS earliest_last_day, max(last_day) AS latest_last_day FROM ends GROUP BY 1 ORDER BY 1;
\echo '3. Pilots whose first mail (30 days before the last day) is due before' :before
WITH t AS (SELECT now() AT TIME ZONE 'UTC' AS now),
person AS (SELECT u."id", u."trialStartedAt" FROM "users" u WHERE u."status" = 'ACTIVE' AND u."deleteAfter" IS NULL),
paying AS (SELECT DISTINCT a."userId" AS id FROM "billing_subscriptions" s JOIN "billing_accounts" a ON a."id" = s."billingAccountId"
           WHERE s."status" IN ('active', 'trialing', 'past_due') AND a."userId" IS NOT NULL),
live_grant AS (SELECT g.* FROM "entitlement_grants" g, t WHERE g."revokedAt" IS NULL AND (g."expiresAt" IS NULL OR g."expiresAt" > t.now)),
-- Of several live grants the one that ends last decides; one without an end means nothing ends.
last_grant AS (
  SELECT DISTINCT ON (g."userId", g."organizationId", g."tier" = 'ACCOUNTANT') g.*
  FROM live_grant g WHERE g."organizationId" IS NOT NULL OR g."userId" IN (SELECT id FROM person)
  ORDER BY g."userId", g."organizationId", g."tier" = 'ACCOUNTANT', g."expiresAt" DESC NULLS FIRST),
raw AS (
  SELECT CASE WHEN g."organizationId" IS NOT NULL THEN 'grant to one business'
              WHEN g."tier" = 'ACCOUNTANT' THEN 'Accountant plan given to a person'
              WHEN g."givenByUserId" IS NOT NULL AND g."cohort" IS NOT NULL THEN 'pilot, given by an accountant'
              WHEN g."givenByUserId" IS NOT NULL THEN 'accountant trial (after the pilot)'
              WHEN g."cohort" IS NOT NULL THEN 'pilot'
              ELSE 'grant to a person, no pilot' END AS kind,
         g."expiresAt" AS ends_at, g."userId" AS user_id
  FROM last_grant g WHERE g."expiresAt" IS NOT NULL
  UNION ALL
  SELECT 'own 30-day trial, nothing else covers', p."trialStartedAt" + interval '30 days', p."id" FROM person p, t
  WHERE p."trialStartedAt" + interval '30 days' > t.now AND p."id" NOT IN (SELECT id FROM paying)
    AND NOT EXISTS (SELECT 1 FROM live_grant g WHERE g."userId" = p."id" AND g."tier" <> 'ACCOUNTANT')
  UNION ALL
  SELECT CASE WHEN s."status" = 'trialing' AND NOT s."cancelAtPeriodEnd" THEN 'STRIPE CHARGES: card trial ends'
              WHEN s."cancelAtPeriodEnd" THEN 'paid plan, cancelled, ends'
              ELSE 'STRIPE CHARGES: paid plan renews' END, s."currentPeriodEnd", a."userId"
  FROM "billing_subscriptions" s JOIN "billing_accounts" a ON a."id" = s."billingAccountId", t
  WHERE s."status" IN ('active', 'trialing') AND s."currentPeriodEnd" > t.now
  UNION ALL
  SELECT 'app switched on for one business', e."endsAt", NULL FROM "profile_entitlements" e, t
  WHERE e."revokedAt" IS NULL AND e."endsAt" > t.now
  UNION ALL
  SELECT 'pilot or grant moved to one business (Barmajiyat)', ((g.value ->> 'until')::date + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem' AT TIME ZONE 'UTC', NULL
  FROM "suite_orgs" o, jsonb_array_elements(COALESCE(o."state" -> 'planGrants', '[]'::jsonb)) g, t
  WHERE g.value ->> 'until' IS NOT NULL AND ((g.value ->> 'until')::date + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem' AT TIME ZONE 'UTC' > t.now),
ends AS (SELECT kind, ((ends_at - interval '1 millisecond') AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Jerusalem')::date AS last_day,
                COALESCE(user_id IN (SELECT id FROM paying), false) AS has_subscription FROM raw)
SELECT kind, count(*) AS pilots, min(last_day - 30) AS earliest_first_mail FROM ends
WHERE kind IN ('pilot', 'pilot, given by an accountant') AND last_day - 30 < DATE :'before' GROUP BY 1 ORDER BY 1;
\echo '4. Pilots that ended in the last 38 days: in the 7 days after, or still due the "You''re now on Starter" mail'
SELECT count(DISTINCT g."userId") AS people FROM "entitlement_grants" g JOIN "users" u ON u."id" = g."userId"
WHERE u."status" = 'ACTIVE' AND u."deleteAfter" IS NULL AND g."cohort" IS NOT NULL AND g."tier" <> 'ACCOUNTANT' AND g."revokedAt" IS NULL
  AND g."expiresAt" <= (now() AT TIME ZONE 'UTC') AND g."expiresAt" > (now() AT TIME ZONE 'UTC') - interval '38 days'
  AND NOT EXISTS (SELECT 1 FROM "entitlement_grants" l WHERE l."userId" = g."userId" AND l."tier" <> 'ACCOUNTANT' AND l."revokedAt" IS NULL
                  AND (l."expiresAt" IS NULL OR l."expiresAt" > (now() AT TIME ZONE 'UTC')));
ROLLBACK;
