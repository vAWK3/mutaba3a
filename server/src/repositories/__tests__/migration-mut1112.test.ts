import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { insertUserWithPersonalRow } from './fixtures/raw-rows.js';

/**
 * MUT-1112 (ADR-386): the consent tables. Additive; afterwards a person has one answer per consent, the answer takes
 * only YES or NO, a deleted person takes their answers along (cascade) while the anonymous counters stay, a counter is
 * unique per consent, version, surface and choice, the rollback in the migration's header drops it all cleanly, and
 * the schema matches.
 */
vi.setConfig({ testTimeout: 120_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = '20261203150000_mut1112_consent';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');
/** The `-- Rollback:` line of the migration's header, as SQL. */
const rollbackOf = (dir: string) => /^-- Rollback: (.+)$/m.exec(sqlOf(dir))?.[1] ?? '';

function execute(dbUrl: string, sql: string): void {
  execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
}

if (!url) {
  describe.skip('MUT-1112 consent migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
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
    const name = `mut1112_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    created.push(name);
    const u = new URL(url!);
    u.pathname = `/${name}`;
    const dbUrl = u.toString();
    const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    clients.push(db);
    return { db, dbUrl };
  }

  describe('MUT-1112 consent migration', () => {
    it('keeps one answer per person and consent, cascades with the person, keeps the counters, and matches the schema', async () => {
      const { db, dbUrl } = await freshDatabase();
      const dirs = migrationDirs();
      expect(dirs).toContain(MIGRATION);
      execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION) + 1)));
      const { userId } = await insertUserWithPersonalRow(db, []);

      const insertAnswer = (choice: string) =>
        db.$executeRawUnsafe(`INSERT INTO consent_answers ("userId", "consentId", version, choice, source, surface, "answeredAt") VALUES ('${userId}', 'usage_analytics', 2, '${choice}', 'prompt', 'ios', now())`);
      await insertAnswer('YES');
      await expect(insertAnswer('NO')).rejects.toThrow(/23505/);
      await expect(db.$executeRawUnsafe(`INSERT INTO consent_answers ("userId", "consentId", version, choice, source, surface, "answeredAt") VALUES ('${userId}', 'other', 1, 'MAYBE', 'prompt', 'ios', now())`)).rejects.toThrow(/ConsentChoice|22P02/);

      const insertCount = () => db.$executeRawUnsafe(`INSERT INTO consent_counts ("consentId", version, surface, choice, count) VALUES ('usage_analytics', 2, 'ios', 'YES', 1)`);
      await insertCount();
      await expect(insertCount()).rejects.toThrow(/23505/);

      await db.$executeRawUnsafe(`DELETE FROM memberships WHERE "userId" = '${userId}'`);
      await db.$executeRawUnsafe(`DELETE FROM organizations WHERE "personalOwnerUserId" = '${userId}'`);
      await db.$executeRawUnsafe(`DELETE FROM users WHERE id = '${userId}'`);
      expect(await db.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM consent_answers`)).toEqual([{ n: 0n }]);
      expect(await db.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM consent_counts`)).toEqual([{ n: 1n }]);

      const rest = dirs.slice(dirs.indexOf(MIGRATION) + 1);
      if (rest.length > 0) execute(dbUrl, inTransactions(rest));
      execFileSync(PRISMA, ['migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', join(SERVER, 'prisma/schema.prisma'), '--exit-code'], { cwd: SERVER, stdio: 'pipe' });
    });

    it('rolls back with the statements in its header', async () => {
      const { db, dbUrl } = await freshDatabase();
      const dirs = migrationDirs();
      execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION) + 1)));
      const rollback = rollbackOf(MIGRATION);
      expect(rollback).toContain('DROP TABLE "consent_answers"');
      execute(dbUrl, rollback);
      const left = await db.$queryRawUnsafe<Array<{ name: string }>>(
        `SELECT table_name AS name FROM information_schema.tables WHERE table_name IN ('consent_answers', 'consent_counts') UNION ALL SELECT typname AS name FROM pg_type WHERE typname = 'ConsentChoice'`,
      );
      expect(left).toEqual([]);
    });
  });
}
