import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { insertUserWithPersonalRow } from './fixtures/raw-rows.js';

/**
 * MUT-2375 (epic MUT-2316, ADR-728): who recorded a consent, and Malafat's held choice. Only nullable columns: rows
 * written before stay as they were (recorded by the person), and the rollback in the header drops them cleanly.
 */
vi.setConfig({ testTimeout: 120_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = readdirSync(MIGRATIONS).find((d) => d.endsWith('_mut2375_provisioned_marketing_consent'))!;
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');

it('MUT-2375 adds columns only', () => {
  const statements = sqlOf(MIGRATION).split('\n').filter((l) => !l.startsWith('--')).join('\n');
  expect(statements).not.toMatch(/\b(DROP|DELETE FROM|UPDATE "|INSERT|CREATE TABLE|NOT NULL)\b/);
});

if (!url) {
  describe.skip('MUT-2375 migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const admin = new PrismaClient({ datasources: { db: { url } } });
  const name = `mut2375_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const target = new URL(url);
  target.pathname = `/${name}`;
  const dbUrl = target.toString();
  const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  const execute = (sql: string) => execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });

  afterAll(async () => {
    await db.$disconnect();
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$disconnect();
  });

  it('MUT-2375 keeps earlier rows, matches the schema and rolls back', async () => {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    const dirs = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    execute(inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION))));
    const { userId } = await insertUserWithPersonalRow(db, []);
    await db.$executeRawUnsafe(`INSERT INTO consent_events (id, "userId", "consentId", version, choice, source, surface, at) VALUES (gen_random_uuid(), '${userId}', 'marketing_email', 1, 'YES', 'signup', 'portal', now())`);
    execute(inTransactions(dirs.slice(dirs.indexOf(MIGRATION))));
    expect(await db.$queryRawUnsafe(`SELECT source, "recordedByUserId", "recordedByRef" FROM consent_events`)).toEqual([{ source: 'signup', recordedByUserId: null, recordedByRef: null }]);
    execFileSync(PRISMA, ['migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', join(SERVER, 'prisma/schema.prisma'), '--exit-code'], { cwd: SERVER, stdio: 'pipe' });
    execute(/^-- Rollback: (.+)$/m.exec(sqlOf(MIGRATION))![1]!);
    expect(await db.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE column_name LIKE 'recordedBy%' AND table_name = 'consent_events' OR column_name LIKE 'marketingEmail%'`)).toEqual([]);
  });
}
