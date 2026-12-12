-- MUT-1711 (ADR-508 §3): MUT-977's messages move onto accountant threads. A function, so the API can run it again
-- (accountant-messages/dispatch.ts: for each send it writes while ACCOUNTANT_THREADS is on, `p_send` = that send; and once
-- per process with no send, for the messages written while the switch was off). Idempotent: a second run changes nothing.
-- One run holds one advisory lock (two instances never race).
--
--   1. The rows a thread carries: every accountant_messages row except an accountant's own test (no send, read by the
--      accountant). The rows of one send to one profile (one per owner) collapse to one thread message: the first by
--      (createdAt, id), which keeps its id. The dispatcher's write-through picks the same id, so it is never doubled.
--   2. One `accountant` thread per (profile, accountant); a deleted accountant's messages go to the profile's thread with
--      no accountant (read-only).
--   3. The messages, with their ids, the accountant's name and the send.
--   4. One read row per owner: seen up to just before that owner's first unread message (all of it when none is unread),
--      so each owner's unread count is what it was (reads made out of order count from the first unread one). A later
--      run only moves a read forward; a run for one send leaves reads alone (its rows are new and unread).
--   5. Deliveries: each row's reader and per-owner row were named by the previous migration; a collapsed sibling's rows now
--      point at the surviving thread message (no row is orphaned; the key stays unique: one row per send, profile, owner).
-- The legacy table is untouched (the contract step, MUT-1715, drops it).

CREATE OR REPLACE FUNCTION mut1711_backfill_accountant_threads(p_send uuid DEFAULT NULL) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  moved integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('mut1711_accountant_threads_backfill'));

  CREATE TEMP TABLE IF NOT EXISTS mut1711_legacy (
    id uuid PRIMARY KEY,
    survivor uuid NOT NULL,
    organization_id uuid NOT NULL,
    accountant_user_id uuid,
    recipient_user_id uuid NOT NULL,
    locale varchar(5) NOT NULL,
    read_at timestamp(3),
    created_at timestamp(3) NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE mut1711_legacy;

  -- 1.
  INSERT INTO mut1711_legacy
  SELECT m."id",
    first_value(m."id") OVER (PARTITION BY COALESCE(m."sendId", m."id"), m."organizationId" ORDER BY m."createdAt", m."id"),
    m."organizationId", m."accountantUserId", m."recipientUserId", m."locale", m."readAt", m."createdAt"
  FROM "accountant_messages" m
  WHERE NOT (m."sendId" IS NULL AND m."recipientUserId" = m."accountantUserId")
    AND (p_send IS NULL OR m."sendId" = p_send);

  -- 2.
  INSERT INTO "support_threads" ("id", "kind", "organizationId", "counterpartyUserId", "locale", "category", "priority", "status", "channel", "lastMessageAt", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), 'accountant', l.organization_id, l.accountant_user_id,
    (array_agg(l.locale ORDER BY l.created_at DESC, l.id DESC))[1], 'other', 'P3', 'open', 'web', max(l.created_at), min(l.created_at), max(l.created_at)
  FROM mut1711_legacy l
  WHERE l.accountant_user_id IS NOT NULL
  GROUP BY l.organization_id, l.accountant_user_id
  ON CONFLICT ("organizationId", "counterpartyUserId") WHERE "kind" = 'accountant' DO NOTHING;

  INSERT INTO "support_threads" ("id", "kind", "organizationId", "counterpartyUserId", "locale", "category", "priority", "status", "channel", "lastMessageAt", "createdAt", "updatedAt")
  SELECT gen_random_uuid(), 'accountant', l.organization_id, NULL,
    (array_agg(l.locale ORDER BY l.created_at DESC, l.id DESC))[1], 'other', 'P3', 'open', 'web', max(l.created_at), min(l.created_at), max(l.created_at)
  FROM mut1711_legacy l
  WHERE l.accountant_user_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM "support_threads" t WHERE t."kind" = 'accountant' AND t."organizationId" = l.organization_id AND t."counterpartyUserId" IS NULL)
  GROUP BY l.organization_id;

  -- 3.
  INSERT INTO "support_messages" ("id", "threadId", "authorKind", "authorUserId", "kind", "body", "draftUsed", "authorName", "sendId", "createdAt")
  SELECT DISTINCT ON (m."id") m."id", t."id", 'accountant', m."accountantUserId", 'message', m."body", false, m."accountantName", m."sendId", m."createdAt"
  FROM mut1711_legacy l
  JOIN "accountant_messages" m ON m."id" = l.id
  JOIN "support_threads" t ON t."kind" = 'accountant' AND t."organizationId" = l.organization_id AND t."counterpartyUserId" IS NOT DISTINCT FROM l.accountant_user_id
  WHERE l.id = l.survivor
  ORDER BY m."id", t."createdAt", t."id"
  ON CONFLICT ("id") DO NOTHING;
  GET DIAGNOSTICS moved = ROW_COUNT;

  UPDATE "support_threads" t
  SET "lastMessageAt" = GREATEST(t."lastMessageAt", s.last_at), "createdAt" = LEAST(t."createdAt", s.first_at)
  FROM (SELECT "threadId", max("createdAt") AS last_at, min("createdAt") AS first_at FROM "support_messages" GROUP BY "threadId") s
  WHERE s."threadId" = t."id" AND t."kind" = 'accountant' AND (t."lastMessageAt" < s.last_at OR t."createdAt" > s.first_at);

  -- 4. (Not for one send: its rows are new and unread, and a read never moves back.)
  IF p_send IS NULL THEN
  INSERT INTO "support_thread_reads" ("threadId", "userId", "seenAt")
  SELECT t."id", r.recipient_user_id,
    CASE WHEN r.first_unread IS NULL THEN r.last_at ELSE r.first_unread - interval '1 millisecond' END
  FROM (
    SELECT l.organization_id, l.accountant_user_id, l.recipient_user_id,
      min(l.created_at) FILTER (WHERE l.read_at IS NULL) AS first_unread, max(l.created_at) AS last_at
    FROM mut1711_legacy l
    GROUP BY l.organization_id, l.accountant_user_id, l.recipient_user_id
  ) r
  JOIN "support_threads" t ON t."kind" = 'accountant' AND t."organizationId" = r.organization_id AND t."counterpartyUserId" IS NOT DISTINCT FROM r.accountant_user_id
  JOIN "users" u ON u."id" = r.recipient_user_id
  ON CONFLICT ("threadId", "userId") DO UPDATE SET "seenAt" = GREATEST("support_thread_reads"."seenAt", EXCLUDED."seenAt")
  WHERE EXCLUDED."seenAt" > "support_thread_reads"."seenAt";
  END IF;

  -- 5.
  UPDATE "accountant_message_deliveries" d
  SET "legacyMessageId" = d."messageId"
  WHERE d."legacyMessageId" IS NULL AND EXISTS (SELECT 1 FROM "accountant_messages" m WHERE m."id" = d."messageId");

  UPDATE "accountant_message_deliveries" d
  SET "messageId" = l.survivor
  FROM mut1711_legacy l
  WHERE d."messageId" = l.id AND l.id <> l.survivor;

  RETURN moved;
END;
$$;

SELECT mut1711_backfill_accountant_threads();
