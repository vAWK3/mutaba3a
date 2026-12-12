import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { insertFirmRow, insertUserWithPersonalRow } from './fixtures/raw-rows.js';

/**
 * MUT-1711 (ADR-508 §3, AC1 and AC7): the expand migration and the backfill of MUT-977's messages onto accountant threads.
 * A scratch database built from the history before them, MUT-977 rows written raw (two co-owners of one profile, read and
 * unread, a second send, a deleted accountant, an accountant's own test, deliveries on every channel), then the two files
 * as `prisma migrate deploy` applies them. Every owner's unread count is the same before and after, no delivery row is
 * orphaned, a second run changes nothing, and the database ends at the schema.
 */
vi.setConfig({ testTimeout: 300_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const EXPAND = '20261211160000_mut1711_accountant_threads';
const BACKFILL = '20261211160100_mut1711_accountant_threads_backfill';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const execute = (dbUrl: string, sql: string) => execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });

const at = (minute: number) => `'2026-12-05T09:${String(minute).padStart(2, '0')}:00.000Z'`;

describe('MUT-1711 migrations (static)', () => {
  const expand = sqlOf(EXPAND);
  it('keeps every support row as it was: kind defaults to support, replyBy stays required for it', () => {
    expect(expand).toContain(`"kind" "SupportThreadKind" NOT NULL DEFAULT 'support'`);
    expect(expand).toContain(`CHECK (("kind" = 'support') = ("replyBy" IS NOT NULL))`);
    expect(expand).toContain(`CHECK ("kind" = 'support' OR "organizationId" IS NOT NULL)`);
    expect(expand).toContain(`CHECK ("kind" = 'support' OR "userId" IS NULL)`);
    expect(expand).toContain(`CREATE UNIQUE INDEX "support_threads_one_accountant_pair" ON "support_threads"("organizationId", "counterpartyUserId") WHERE "kind" = 'accountant';`);
  });
  it('adds the enum values in a file that does not use them (Postgres refuses that in one transaction)', () => {
    expect(expand).not.toMatch(/'accountant'::"SupportAuthorKind"|"authorKind" = 'accountant'/);
    expect(sqlOf(BACKFILL)).not.toMatch(/ALTER TYPE/);
    expect(BACKFILL > EXPAND).toBe(true);
  });
});

if (!url) {
  describe.skip('MUT-1711 backfill (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const admin = new PrismaClient({ datasources: { db: { url } } });
  const created: string[] = [];
  const clients: PrismaClient[] = [];

  afterAll(async () => {
    await Promise.all(clients.map((c) => c.$disconnect()));
    for (const name of created) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$disconnect();
  });

  describe('MUT-1711 backfill', () => {
    it('moves the messages onto one thread per pair, keeps each owner\'s unread, orphans no delivery, and runs twice the same', async () => {
      const name = `mut1711_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      created.push(name);
      const u = new URL(url);
      u.pathname = `/${name}`;
      const dbUrl = u.toString();
      const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
      clients.push(db);

      const dirs = migrationDirs();
      expect(dirs.indexOf(BACKFILL)).toBe(dirs.indexOf(EXPAND) + 1);
      // One transaction per file, as `migrate deploy` runs them (a file that adds an enum value and a later one that uses it cannot share one).
      execute(dbUrl, dirs.slice(0, dirs.indexOf(EXPAND)).map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n'));

      // A profile with two co-owners, an accountant, a second accountant who is then deleted, and a stranger profile.
      const shop = await insertFirmRow(db, 'Shop');
      const other = await insertFirmRow(db, 'Other');
      const owner = await insertUserWithPersonalRow(db, [shop.id]);
      const coOwner = await insertUserWithPersonalRow(db, [shop.id]);
      const lone = await insertUserWithPersonalRow(db, [other.id]);
      const accountant = await insertUserWithPersonalRow(db, []);
      const gone = await insertUserWithPersonalRow(db, []);
      const send = async (accountantId: string, minute: number) => {
        const id = randomUUID();
        await db.$executeRawUnsafe(
          `INSERT INTO accountant_message_sends (id, "accountantUserId", bodies, filter, status, "scheduledFor", "recipientProfileIds", "recipientCount", "idempotencyKeyDigest", "materializedAt", "createdAt", "sentAt") VALUES ('${id}', '${accountantId}', '{}', '{"kind":"all"}', 'SENT', ${at(minute)}, ARRAY['${shop.id}']::uuid[], 1, '${id.replace(/-/g, '')}', ${at(minute)}, ${at(minute)}, ${at(minute)})`,
        );
        return id;
      };
      const message = async (input: { sendId: string | null; org: string; reader: string; accountantId: string; minute: number; read: boolean; body: string }) => {
        const id = randomUUID();
        await db.$executeRawUnsafe(
          `INSERT INTO accountant_messages (id, "sendId", "organizationId", "recipientUserId", "accountantUserId", "accountantName", locale, body, "missingVars", "readAt", "createdAt") VALUES ('${id}', ${input.sendId ? `'${input.sendId}'` : 'NULL'}, '${input.org}', '${input.reader}', '${input.accountantId}', 'Rana', 'ar', '${input.body}', '{}', ${input.read ? at(input.minute + 1) : 'NULL'}, ${at(input.minute)})`,
        );
        for (const channel of ['APP', 'PUSH', 'EMAIL']) {
          await db.$executeRawUnsafe(
            `INSERT INTO accountant_message_deliveries ("messageId", channel, status, reason, attempts, "updatedAt") VALUES ('${id}', '${channel}', '${channel === 'APP' ? 'SENT' : 'PENDING'}', NULL, 0, ${at(input.minute)})`,
          );
        }
        return id;
      };
      const s1 = await send(accountant.userId, 1);
      const s2 = await send(accountant.userId, 10);
      const s3 = await send(gone.userId, 20);
      // Send 1 reached both owners: the owner read it, the co-owner did not. Send 2: neither read it.
      await message({ sendId: s1, org: shop.id, reader: owner.userId, accountantId: accountant.userId, minute: 1, read: true, body: 'Hello Nour' });
      await message({ sendId: s1, org: shop.id, reader: coOwner.userId, accountantId: accountant.userId, minute: 1, read: false, body: 'Hello Sami' });
      await message({ sendId: s2, org: shop.id, reader: owner.userId, accountantId: accountant.userId, minute: 10, read: false, body: 'Receipts please' });
      await message({ sendId: s2, org: shop.id, reader: coOwner.userId, accountantId: accountant.userId, minute: 10, read: false, body: 'Receipts please' });
      // The deleted accountant's message (their account goes after it was received: accountantUserId SET NULL).
      await message({ sendId: s3, org: shop.id, reader: owner.userId, accountantId: gone.userId, minute: 20, read: true, body: 'Old office' });
      // The other profile, one owner, read.
      await message({ sendId: null, org: other.id, reader: lone.userId, accountantId: accountant.userId, minute: 30, read: true, body: 'Hi' });
      // The accountant's own test: never a thread message.
      const test = await message({ sendId: null, org: shop.id, reader: accountant.userId, accountantId: accountant.userId, minute: 40, read: false, body: 'Test' });
      await db.$executeRawUnsafe(`UPDATE accountant_messages SET "accountantUserId" = NULL WHERE "accountantUserId" = '${gone.userId}'`);

      const unreadBefore = await db.$queryRawUnsafe<Array<{ reader: string; n: bigint }>>(
        `SELECT "recipientUserId"::text AS reader, count(*) FILTER (WHERE "readAt" IS NULL) AS n FROM accountant_messages WHERE NOT ("sendId" IS NULL AND "recipientUserId" = "accountantUserId") GROUP BY 1`,
      );

      execute(dbUrl, `BEGIN;\n${sqlOf(EXPAND)}\nCOMMIT;`);
      execute(dbUrl, `BEGIN;\n${sqlOf(BACKFILL)}\nCOMMIT;`);

      const snapshot = async () => ({
        threads: await db.$queryRawUnsafe<Array<{ org: string; counterparty: string | null; n: bigint; last: Date }>>(
          `SELECT t."organizationId"::text AS org, t."counterpartyUserId"::text AS counterparty, (SELECT count(*) FROM support_messages m WHERE m."threadId" = t.id) AS n, t."lastMessageAt" AS last FROM support_threads t WHERE t.kind = 'accountant' ORDER BY 1, 2 NULLS LAST`,
        ),
        reads: await db.$queryRawUnsafe<Array<{ thread: string; reader: string; seen: Date }>>(`SELECT "threadId"::text AS thread, "userId"::text AS reader, "seenAt" AS seen FROM support_thread_reads ORDER BY 1, 2`),
        deliveries: await db.$queryRawUnsafe<Array<{ message: string; reader: string; channel: string; legacy: string | null }>>(
          `SELECT "messageId"::text AS message, "recipientUserId"::text AS reader, channel, "legacyMessageId"::text AS legacy FROM accountant_message_deliveries ORDER BY 1, 2, 3`,
        ),
      });
      const first = await snapshot();

      // One thread per (profile, accountant): shop × accountant (2 messages: the sends collapse per owner), shop × the
      // deleted accountant (no counterparty, read-only), other × accountant. The test is in none.
      const key = (row: readonly unknown[]) => row.map(String).join('|');
      const byKey = (rows: (readonly unknown[])[]) => [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
      expect(byKey(first.threads.map((t) => [t.org, t.counterparty, Number(t.n)]))).toEqual(
        byKey([
          [shop.id, accountant.userId, 2],
          [shop.id, null, 1],
          [other.id, accountant.userId, 1],
        ]),
      );
      expect(await db.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM support_messages WHERE id = '${test}'`)).toEqual([{ n: 0n }]);
      const messages = await db.$queryRawUnsafe<Array<{ author: string; name: string; kind: string }>>(`SELECT "authorKind"::text AS author, "authorName" AS name, kind::text AS kind FROM support_messages`);
      expect(messages.every((m) => m.author === 'accountant' && m.name === 'Rana' && m.kind === 'message')).toBe(true);

      // Every owner's unread is what it was: each read row against the thread's messages.
      const unreadAfter = await db.$queryRawUnsafe<Array<{ reader: string; n: bigint }>>(
        `SELECT r."userId"::text AS reader, count(m.id) AS n FROM support_thread_reads r JOIN support_messages m ON m."threadId" = r."threadId" AND m."createdAt" > r."seenAt" GROUP BY 1`,
      );
      const asMap = (rows: Array<{ reader: string; n: bigint }>) => Object.fromEntries(rows.filter((r) => r.n > 0n).map((r) => [r.reader, Number(r.n)]));
      expect(asMap(unreadAfter)).toEqual(asMap(unreadBefore));
      expect(asMap(unreadAfter)).toEqual({ [coOwner.userId]: 2, [owner.userId]: 1 });

      // No delivery is orphaned: every row names its reader and a thread message (or, for the test, its own legacy row).
      const orphans = await db.$queryRawUnsafe<Array<{ n: bigint }>>(
        `SELECT count(*) AS n FROM accountant_message_deliveries d WHERE NOT EXISTS (SELECT 1 FROM support_messages m WHERE m.id = d."messageId") AND NOT EXISTS (SELECT 1 FROM accountant_messages a WHERE a.id = d."messageId")`,
      );
      expect(orphans).toEqual([{ n: 0n }]);
      expect(first.deliveries).toHaveLength(7 * 3);
      expect(first.deliveries.every((d) => d.legacy !== null)).toBe(true);
      // The sibling of each two-owner send points at the surviving message, and still names its own row for the mail.
      const collapsed = first.deliveries.filter((d) => d.message !== d.legacy);
      expect(collapsed).toHaveLength(2 * 3);
      expect(new Set(collapsed.map((d) => d.reader)).size).toBeLessThanOrEqual(2);

      // The second run changes nothing.
      expect(await db.$queryRawUnsafe<Array<{ moved: number }>>(`SELECT mut1711_backfill_accountant_threads() AS moved`)).toEqual([{ moved: 0 }]);
      expect(await snapshot()).toEqual(first);

      // The CHECKs: an accountant thread without a profile, or with a reply-by, is refused; a support thread needs one.
      await expect(db.$executeRawUnsafe(`INSERT INTO support_threads (id, kind, locale, category, priority, status, channel, "lastMessageAt", "createdAt", "updatedAt") VALUES (gen_random_uuid(), 'accountant', 'ar', 'other', 'P3', 'open', 'web', now(), now(), now())`)).rejects.toThrow(/support_threads_profile_kind_check/);
      await expect(db.$executeRawUnsafe(`INSERT INTO support_threads (id, kind, "organizationId", locale, category, priority, status, channel, "replyBy", "lastMessageAt", "createdAt", "updatedAt") VALUES (gen_random_uuid(), 'accountant', '${other.id}', 'ar', 'other', 'P3', 'open', 'web', now(), now(), now(), now())`)).rejects.toThrow(/support_threads_reply_by_kind_check/);
      await expect(db.$executeRawUnsafe(`INSERT INTO support_threads (id, "userId", locale, category, priority, status, channel, "lastMessageAt", "createdAt", "updatedAt") VALUES (gen_random_uuid(), '${owner.userId}', 'ar', 'other', 'P3', 'open', 'web', now(), now(), now())`)).rejects.toThrow(/support_threads_reply_by_kind_check/);
      await expect(db.$executeRawUnsafe(`INSERT INTO support_threads (id, kind, "organizationId", "counterpartyUserId", locale, category, priority, status, channel, "lastMessageAt", "createdAt", "updatedAt") VALUES (gen_random_uuid(), 'accountant', '${shop.id}', '${accountant.userId}', 'ar', 'other', 'P3', 'open', 'web', now(), now(), now())`)).rejects.toThrow(/23505[\s\S]*organizationId[\s\S]*counterpartyUserId/); // Prisma's raw errors carry the unique violation's code and key, not the index name (support_threads_one_accountant_pair)

      // The rest of the history ends at the schema.
      execute(dbUrl, dirs.slice(dirs.indexOf(BACKFILL) + 1).map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n'));
      execFileSync(PRISMA, ['migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', join(SERVER, 'prisma/schema.prisma'), '--exit-code'], { cwd: SERVER, stdio: 'pipe' });
    });
  });
}
