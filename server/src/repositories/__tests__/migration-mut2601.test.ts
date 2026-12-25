import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { insertFirmRow } from './fixtures/raw-rows.js';

/**
 * MUT-2601: the backfill of numberingAnsweredAt. A firm that saved starting numbers is stamped with the time of its first
 * one, whether or not it has a setup row; an earlier answer stays; a firm that saved none stays unanswered; no counter
 * changes; running it again changes nothing.
 */
vi.setConfig({ testTimeout: 120_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = '20261225070000_mut2601_numbering_answered';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');

function execute(dbUrl: string, sql: string): void {
  execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
}

if (!url) {
  describe.skip('MUT-2601 numbering answered migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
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

  describe('MUT-2601 numbering answered migration', () => {
    it('stamps the firms that saved a number, once, and touches no counter', async () => {
      const name = `mut2601_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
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

      const noRow = (await insertFirmRow(db, 'No row')).id;
      const unanswered = (await insertFirmRow(db, 'Unanswered')).id;
      const answered = (await insertFirmRow(db, 'Answered')).id;
      const silent = (await insertFirmRow(db, 'Silent')).id;
      const saved = (org: string, at: string, action = 'issuing.starting_number_set') =>
        db.$executeRawUnsafe(`INSERT INTO audit_events (id, "organizationId", "actorType", action, "entityType", "createdAt") VALUES ('${randomUUID()}', '${org}', 'SYSTEM', '${action}', 'issuer_details', '${at}')`);
      await saved(noRow, '2026-12-20 10:00:00');
      await saved(noRow, '2026-12-22 10:00:00');
      await saved(unanswered, '2026-12-21 09:00:00');
      await saved(answered, '2026-12-21 09:00:00');
      await saved(silent, '2026-12-21 09:00:00', 'issuer_details.saved');
      await db.$executeRawUnsafe(`INSERT INTO issuing_setup ("organizationId", "introSeenAt", "updatedAt") VALUES ('${unanswered}', '2026-12-01', '2026-12-01')`);
      await db.$executeRawUnsafe(`INSERT INTO issuing_setup ("organizationId", "numberingAnsweredAt", "updatedAt") VALUES ('${answered}', '2026-12-02', '2026-12-02')`);
      await db.$executeRawUnsafe(`INSERT INTO issued_document_counters ("organizationId", "docType", start, next) VALUES ('${noRow}', 'TAX_INVOICE', 100, 100)`);

      const stamps = async () =>
        Object.fromEntries(
          (await db.$queryRawUnsafe<Array<{ id: string; at: string | null }>>(`SELECT "organizationId" AS id, to_char("numberingAnsweredAt", 'YYYY-MM-DD HH24:MI') AS at FROM issuing_setup`)).map((r) => [r.id, r.at]),
        );
      const expected = { [noRow]: '2026-12-20 10:00', [unanswered]: '2026-12-21 09:00', [answered]: '2026-12-02 00:00' };

      execute(dbUrl, inTransactions([MIGRATION]));
      expect(await stamps()).toEqual(expected);
      execute(dbUrl, inTransactions([MIGRATION]));
      expect(await stamps()).toEqual(expected);
      expect(await db.$queryRawUnsafe(`SELECT start, next FROM issued_document_counters`)).toEqual([{ start: 100, next: 100 }]);
    });
  });
}
