#!/usr/bin/env bash
# Mutaba3a API — subscriptions tied to one profile, before and after MUT-962 (ADR-512).
#
# MUT-962 makes Firm a person's plan: a subscription covers the profiles its payer owns, and a stored tie
# (billing_subscriptions.organizationId) is kept only on an owner-less operator firm. Read-only: it lists
#
#   ties     every stored tie: tier, status, the profile, its owner, the payer, and what MUT-962's migration does with
#            it (cleared: the payer's own profile, or a stranger's that it never covered; kept: an operator firm), with
#            whether that profile is covered by the subscription before and after (must be equal)
#   untied   every Firm subscription with no tie (the old FIRM_WITHOUT_ORG note): after MUT-962 the normal case
#
# Exit 3 when an operator firm still holds a tie (the compat branch is still needed: give that firm an owner first).
#
#   DATABASE_URL=… scripts/firm-bindings.sh
#   TF_STATE_BUCKET=<bucket> npm run db:run -- scripts/firm-bindings.sh      # production, through the proxy
#
# Bash 3.2 compatible (macOS /bin/bash).
set -euo pipefail

die() { printf '\033[0;31m[firm-bindings] %s\033[0m\n' "$*" >&2; exit 1; }
[ -n "${DATABASE_URL:-}" ] || die 'DATABASE_URL is not set'
command -v psql >/dev/null || die 'psql not found'

PSQL=(psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 --pset=pager=off)

echo '== ties'
"${PSQL[@]}" <<'SQL'
SELECT s."stripeSubscriptionId" AS subscription, s."tier", s."status", s."organizationId" AS profile, o."name",
       COALESCE(o."ownerUserId", o."personalOwnerUserId") AS owner, a."userId" AS payer,
       CASE WHEN COALESCE(o."ownerUserId", o."personalOwnerUserId") IS NULL THEN 'kept (operator firm, compat)'
            WHEN a."userId" = COALESCE(o."ownerUserId", o."personalOwnerUserId") THEN 'cleared (payer''s own)'
            ELSE 'cleared (someone else''s: never covered)' END AS mut962,
       (COALESCE(o."ownerUserId", o."personalOwnerUserId") IS NULL OR a."userId" = COALESCE(o."ownerUserId", o."personalOwnerUserId")) AS covered_before,
       (COALESCE(o."ownerUserId", o."personalOwnerUserId") IS NULL OR a."userId" = COALESCE(o."ownerUserId", o."personalOwnerUserId")) AS covered_after
FROM "billing_subscriptions" s
JOIN "billing_accounts" a ON a."id" = s."billingAccountId"
LEFT JOIN "organizations" o ON o."id" = s."organizationId"
WHERE s."organizationId" IS NOT NULL
ORDER BY s."tier", s."status";
SQL

echo '== untied Firm subscriptions'
"${PSQL[@]}" <<'SQL'
SELECT s."stripeSubscriptionId" AS subscription, s."status", a."userId" AS payer,
       (SELECT count(*) FROM "organizations" o WHERE o."ownerUserId" = a."userId" OR o."personalOwnerUserId" = a."userId") AS payer_profiles
FROM "billing_subscriptions" s
JOIN "billing_accounts" a ON a."id" = s."billingAccountId"
WHERE s."tier" = 'FIRM' AND s."organizationId" IS NULL
ORDER BY s."status";
SQL

operator_ties=$("${PSQL[@]}" -tA -c "SELECT count(*) FROM \"billing_subscriptions\" s JOIN \"organizations\" o ON o.\"id\" = s.\"organizationId\" WHERE o.\"ownerUserId\" IS NULL AND o.\"personalOwnerUserId\" IS NULL")
if [ "$operator_ties" != "0" ]; then
  printf '\033[0;33m[firm-bindings] %s operator firm(s) still tied: the compat branch stays until each has an owner.\033[0m\n' "$operator_ties" >&2
  exit 3
fi
