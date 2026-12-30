-- Read-only. Counts only: no ids, names or addresses. Who may have made a second MTB3A account by mistake after
-- Continue with Barmajiyat (ADR-810). A time in Jerusalem: psql -v since='2026-12-31 08:00' -f …; the last 24 hours without it.
\if :{?since}
\else
SELECT to_char(now() AT TIME ZONE 'Asia/Jerusalem' - interval '24 hours', 'YYYY-MM-DD HH24:MI') AS since \gset
\endif
\echo Made or linked since :since (Jerusalem)
BEGIN TRANSACTION READ ONLY;
WITH linked AS (
  SELECT u."id", u."createdAt", u."email", u."displayName", b."proof",
         -- The account and its connection were saved together: it was made on the choice screen.
         EXISTS (SELECT 1 FROM "audit_events" a WHERE a."actorId" = u."id"::text AND a."action" = 'user.identity_linked' AND a."metadata" ->> 'created' = 'true') AS made
  FROM "barmajiyat_identities" b JOIN "users" u ON u."id" = b."userId"
  WHERE b."linkedAt" >= (TIMESTAMP :'since' AT TIME ZONE 'Asia/Jerusalem' AT TIME ZONE 'UTC')
), n AS (
  SELECT l.*,
    NOT EXISTS (
      SELECT 1 FROM "memberships" m JOIN "organizations" o ON o."id" = m."organizationId"
      WHERE m."userId" = l."id" AND (
        o."personalOwnerUserId" IS DISTINCT FROM l."id"
        OR EXISTS (SELECT 1 FROM "customers" x WHERE x."organizationId" = o."id")
        OR EXISTS (SELECT 1 FROM "projects" x WHERE x."organizationId" = o."id")
        OR EXISTS (SELECT 1 FROM "payments" x WHERE x."organizationId" = o."id")
        OR EXISTS (SELECT 1 FROM "expenses" x WHERE x."organizationId" = o."id")
        OR EXISTS (SELECT 1 FROM "expense_receipts" x WHERE x."organizationId" = o."id")
        OR EXISTS (SELECT 1 FROM "issued_documents" x WHERE x."organizationId" = o."id"))) AS empty,
    EXISTS (SELECT 1 FROM "users" e WHERE e."id" <> l."id" AND e."createdAt" < l."createdAt"
      AND split_part(lower(e."email"), '@', 1) = split_part(lower(l."email"), '@', 1)) AS same_mailbox_name,
    EXISTS (SELECT 1 FROM "users" e WHERE e."id" <> l."id" AND e."createdAt" < l."createdAt"
      AND lower(btrim(e."displayName")) = lower(btrim(l."displayName"))) AS same_display_name
  FROM linked l
)
SELECT what, count FROM (
  SELECT 1 AS ord, 'connected' AS what, count(*) AS count FROM n
  UNION ALL SELECT 2, 'an account that was already here', count(*) FILTER (WHERE NOT made) FROM n
  UNION ALL SELECT 3, 'an account made at the link', count(*) FILTER (WHERE made) FROM n
  UNION ALL SELECT 4, 'made at the link, still empty', count(*) FILTER (WHERE made AND empty) FROM n
  UNION ALL SELECT 5, 'made at the link, an older account has the same mailbox name', count(*) FILTER (WHERE made AND same_mailbox_name) FROM n
  UNION ALL SELECT 6, 'made at the link, an older account has the same display name', count(*) FILTER (WHERE made AND same_display_name) FROM n
  UNION ALL SELECT 7, 'LOOK: made at the link, an older account has either', count(*) FILTER (WHERE made AND (same_mailbox_name OR same_display_name)) FROM n
  UNION ALL SELECT 8, 'LOOK: the same, and still empty', count(*) FILTER (WHERE made AND empty AND (same_mailbox_name OR same_display_name)) FROM n
) c ORDER BY ord;
ROLLBACK;
