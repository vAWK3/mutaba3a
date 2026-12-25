import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { insertFirmRow } from './fixtures/raw-rows.js';

/**
 * MUT-2612 (ADR-793): the backfill of projects.isMatter. A project Malafat names, or one announced to it as
 * `matter.created`, is a matter; every other project stays one; nothing else on the row changes; running it again changes
 * nothing.
 */
vi.setConfig({ testTimeout: 120_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = '20261226010000_mut2612_project_is_matter';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');

function execute(dbUrl: string, sql: string): void {
  execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
}

if (!url) {
  describe.skip('MUT-2612 matter flag migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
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

  describe('MUT-2612 matter flag migration', () => {
    it('flags what Malafat names or was told of, and touches nothing else', async () => {
      const name = `mut2612_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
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

      const org = (await insertFirmRow(db, 'Firm')).id;
      const other = (await insertFirmRow(db, 'Other')).id;
      const project = async (label: string) => {
        const id = randomUUID();
        await db.$executeRawUnsafe(`INSERT INTO projects (id, "organizationId", name, version) VALUES ('${id}', '${org}', '${label}', 3)`);
        return id;
      };
      const linked = await project('linked');
      const announced = await project('announced');
      const plain = await project('plain');
      const foreign = await project('foreign');
      const reference = (organizationId: string, entityId: string) =>
        db.$executeRawUnsafe(`INSERT INTO external_references (id, "organizationId", provider, "entityType", "entityId", "externalId") VALUES ('${randomUUID()}', '${organizationId}', 'MALAFAT', 'PROJECT', '${entityId}', '${randomUUID()}')`);
      await reference(org, linked);
      await reference(other, foreign);
      await db.$executeRawUnsafe(`INSERT INTO partner_events (provider, "integrationId", "organizationId", type, version, "entityId", "createdAt") VALUES ('MALAFAT', '${randomUUID()}', '${org}', 'matter.created', 1, '${announced}', now())`);

      const flags = async () => Object.fromEntries((await db.$queryRawUnsafe<Array<{ id: string; isMatter: boolean; version: number }>>(`SELECT id, "isMatter", version FROM projects`)).map((r) => [r.id, [r.isMatter, r.version]]));
      const expected = { [linked]: [true, 3], [announced]: [true, 3], [plain]: [false, 3], [foreign]: [false, 3] };

      execute(dbUrl, inTransactions([MIGRATION]));
      expect(await flags()).toEqual(expected);
      execute(dbUrl, inTransactions([MIGRATION]));
      expect(await flags()).toEqual(expected);
    });
  });
}
