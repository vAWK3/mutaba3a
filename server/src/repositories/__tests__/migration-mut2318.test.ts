import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { insertUserWithPersonalRow } from './fixtures/raw-rows.js';

/**
 * MUT-2318 (epic MUT-2316, ADR-724): consent_events and the marketing_email backfill. Every account that existed gets
 * one answer under existing_account: NO when it had turned Product news or offers off, YES otherwise, each with one
 * history row; running the backfill again changes nothing and never overrides an answer already there; a deleted
 * person takes the history along; the rollback in the header drops it cleanly; the schema matches.
 */
vi.setConfig({ testTimeout: 120_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = '20261222120000_mut2318_consent_events_marketing';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');
const rollbackOf = (dir: string) => /^-- Rollback: (.+)$/m.exec(sqlOf(dir))?.[1] ?? '';
/** The backfill alone: the migration's statements from its "-- Backfill" line on. */
const backfillOf = (dir: string) => sqlOf(dir).slice(sqlOf(dir).indexOf('\n-- Backfill (idempotent)'));

function execute(dbUrl: string, sql: string): void {
  execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
}

if (!url) {
  describe.skip('MUT-2318 consent events migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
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

  async function freshDatabase(): Promise<{ db: PrismaClient; dbUrl: string }> {
    const name = `mut2318_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    created.push(name);
    const u = new URL(url!);
    u.pathname = `/${name}`;
    const dbUrl = u.toString();
    const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    clients.push(db);
    return { db, dbUrl };
  }

  type Row = { userId: string; choice: string; source: string };
  const answers = (db: PrismaClient) => db.$queryRawUnsafe<Row[]>(`SELECT "userId", choice::text AS choice, source FROM consent_answers WHERE "consentId" = 'marketing_email' ORDER BY "userId"`);
  const history = (db: PrismaClient) => db.$queryRawUnsafe<Row[]>(`SELECT "userId", choice::text AS choice, source FROM consent_events WHERE "consentId" = 'marketing_email' ORDER BY "userId"`);

  describe('MUT-2318 consent events migration', () => {
    it('backfills existing accounts (an earlier opt-out stays out), is idempotent, cascades with the person and matches the schema', async () => {
      const { db, dbUrl } = await freshDatabase();
      const dirs = migrationDirs();
      expect(dirs).toContain(MIGRATION);
      execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION))));
      const plain = (await insertUserWithPersonalRow(db, [])).userId;
      const newsOff = (await insertUserWithPersonalRow(db, [])).userId;
      const offersOff = (await insertUserWithPersonalRow(db, [])).userId;
      const answered = (await insertUserWithPersonalRow(db, [])).userId;
      await db.$executeRawUnsafe(`UPDATE users SET "mailPrefs" = '{"productNews":"OFF","dailyCheckin":"OFF"}'::jsonb WHERE id = '${newsOff}'`);
      await db.$executeRawUnsafe(`UPDATE users SET "offerMail" = 'OFF' WHERE id = '${offersOff}'`);
      await db.$executeRawUnsafe(`UPDATE users SET "mailPrefs" = '{"dailyCheckin":"OFF"}'::jsonb WHERE id = '${plain}'`);

      execute(dbUrl, inTransactions([MIGRATION]));
      const expected = [
        { userId: plain, choice: 'YES', source: 'existing_account' },
        { userId: newsOff, choice: 'NO', source: 'existing_account' },
        { userId: offersOff, choice: 'NO', source: 'existing_account' },
        { userId: answered, choice: 'YES', source: 'existing_account' },
      ].sort((a, b) => a.userId.localeCompare(b.userId));
      expect(await answers(db)).toEqual(expected);
      expect(await history(db)).toEqual(expected);

      // A later answer is never overridden by running the backfill again, and nothing is written twice.
      await db.$executeRawUnsafe(`UPDATE consent_answers SET choice = 'NO', source = 'settings' WHERE "userId" = '${answered}' AND "consentId" = 'marketing_email'`);
      execute(dbUrl, `BEGIN;\n${backfillOf(MIGRATION)}\n;\nCOMMIT;`);
      expect((await answers(db)).find((r) => r.userId === answered)).toEqual({ userId: answered, choice: 'NO', source: 'settings' });
      expect(await history(db)).toHaveLength(4);

      await db.$executeRawUnsafe(`DELETE FROM memberships WHERE "userId" = '${plain}'`);
      await db.$executeRawUnsafe(`DELETE FROM organizations WHERE "personalOwnerUserId" = '${plain}'`);
      await db.$executeRawUnsafe(`DELETE FROM users WHERE id = '${plain}'`);
      expect((await history(db)).some((r) => r.userId === plain)).toBe(false);

      const rest = dirs.slice(dirs.indexOf(MIGRATION) + 1);
      if (rest.length > 0) execute(dbUrl, inTransactions(rest));
      execFileSync(PRISMA, ['migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', join(SERVER, 'prisma/schema.prisma'), '--exit-code'], { cwd: SERVER, stdio: 'pipe' });
    });

    it('rolls back with the statements in its header', async () => {
      const { db, dbUrl } = await freshDatabase();
      const dirs = migrationDirs();
      execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION) + 1)));
      await insertUserWithPersonalRow(db, []);
      const rollback = rollbackOf(MIGRATION);
      expect(rollback).toContain('DROP TABLE "consent_events"');
      execute(dbUrl, rollback);
      expect(await db.$queryRawUnsafe(`SELECT table_name FROM information_schema.tables WHERE table_name = 'consent_events'`)).toEqual([]);
      expect(await db.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_name = 'account_setup_tokens' AND column_name = 'consent'`)).toEqual([]);
      expect(await answers(db)).toEqual([]);
    });
  });
}
