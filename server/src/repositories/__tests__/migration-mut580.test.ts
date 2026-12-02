import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { insertUserWithPersonalRow } from './fixtures/raw-rows.js';

/**
 * MUT-580 (ADR-374): partner links and referrals. Additive: a database at the migration before keeps its signup links
 * (with no partner link); afterwards a partner holds one active link (a second is refused by the partial index), a
 * person one referral (unique), a VOID row must name its reason (CHECK), and the schema matches.
 */
vi.setConfig({ testTimeout: 120_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = '20261202140000_mut580_partner_referrals';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');

function execute(dbUrl: string, sql: string): void {
  execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
}

if (!url) {
  describe.skip('MUT-580 partner referrals migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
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

  describe('MUT-580 partner referrals migration', () => {
    it('keeps signup links, enforces one active link, one referral and a VOID reason, and matches the schema', async () => {
      const name = `mut580_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      created.push(name);
      const u = new URL(url);
      u.pathname = `/${name}`;
      const dbUrl = u.toString();
      const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
      clients.push(db);

      const dirs = migrationDirs();
      expect(dirs).toContain(MIGRATION);
      execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION))));
      const tokenId = randomUUID();
      await db.$executeRawUnsafe(
        `INSERT INTO account_setup_tokens (id, email, locale, "tokenDigest", purpose, mailed, "createdAt", "expiresAt", "domainReasons") VALUES ('${tokenId}', 'new@cafe.ps', 'en', '${'a'.repeat(64)}', 'SIGNUP', true, now(), now() + interval '1 day', '{}')`,
      );

      execute(dbUrl, inTransactions([MIGRATION]));

      const [token] = await db.$queryRawUnsafe<Array<{ partnerLinkId: string | null }>>(`SELECT "partnerLinkId" FROM account_setup_tokens WHERE id = '${tokenId}'`);
      expect(token?.partnerLinkId).toBeNull();

      const partner = await insertUserWithPersonalRow(db, []);
      const referred = await insertUserWithPersonalRow(db, []);
      const link = (code: string, rotated: boolean) =>
        db.$executeRawUnsafe(`INSERT INTO partner_links (id, "partnerUserId", code, "createdAt", "rotatedAt") VALUES ('${randomUUID()}', '${partner.userId}', '${code}', now(), ${rotated ? 'now()' : 'NULL'})`);
      await link('AAAAAAAAAA', true);
      await link('BBBBBBBBBB', false);
      // A unique violation (23505) on the one-active index: Postgres names the key, not the index, in the message.
      await expect(link('CCCCCCCCCC', false)).rejects.toThrow(/23505[\s\S]*partnerUserId/);
      await expect(link('BBBBBBBBBB', true)).rejects.toThrow(/23505[\s\S]*code/);

      const referral = (status: string, voidReason: string | null) =>
        db.$executeRawUnsafe(
          `INSERT INTO referrals (id, "referredUserId", "partnerUserId", "partnerKey", source, status, "voidReason", "createdAt", "updatedAt", "expiresAt") VALUES ('${randomUUID()}', '${referred.userId}', '${partner.userId}', 'k', 'PARTNER_LINK', '${status}', ${voidReason ? `'${voidReason}'` : 'NULL'}, now(), now(), now() + interval '90 days')`,
        );
      await expect(referral('VOID', null)).rejects.toThrow(/referrals_void_reason_check/);
      await expect(referral('SIGNED_UP', 'SELF')).rejects.toThrow(/referrals_void_reason_check/);
      await referral('SIGNED_UP', null);
      await expect(referral('SIGNED_UP', null)).rejects.toThrow(/23505[\s\S]*referredUserId/);

      const rest = dirs.slice(dirs.indexOf(MIGRATION) + 1);
      if (rest.length > 0) execute(dbUrl, inTransactions(rest));
      execFileSync(PRISMA, ['migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', join(SERVER, 'prisma/schema.prisma'), '--exit-code'], { cwd: SERVER, stdio: 'pipe' });
    });
  });
}
