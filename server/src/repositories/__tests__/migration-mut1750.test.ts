import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';

/** MUT-1750 (ADR-518 d3): every key that exists gets its partner app, and none may be without one from then on. */
vi.setConfig({ testTimeout: 180_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const MIGRATION = '20261223020100_mut1750_api_key_provider';
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const dirs = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();

describe('MUT-1750 migration (static)', () => {
  it('adds the enum value in a migration of its own, before the column', () => {
    const at = dirs.indexOf(MIGRATION);
    expect(dirs[at - 1]).toBe('20261223020000_mut1750_sondok_provider');
    expect(sqlOf(MIGRATION)).not.toContain('SONDOK');
  });
});

if (!url) {
  describe.skip('MUT-1750 key backfill (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const admin = new PrismaClient({ datasources: { db: { url } } });
  const name = `mut1750_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const target = new URL(url);
  target.pathname = `/${name}`;
  const db = new PrismaClient({ datasources: { db: { url: target.toString() } } });
  const run = (sql: string) =>
    execFileSync(join(SERVER, 'node_modules/.bin/prisma'), ['db', 'execute', '--stdin', '--url', target.toString()], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });

  afterAll(async () => {
    await db.$disconnect();
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$disconnect();
  });

  it('MUT-1750: backfills by the connection the key made, then by its scopes, then Malafat', async () => {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    run(dirs.slice(0, dirs.indexOf(MIGRATION)).map((d) => `BEGIN;\n${sqlOf(d)}\n;\nCOMMIT;`).join('\n'));
    const org = randomUUID();
    await db.$executeRawUnsafe(`INSERT INTO organizations (id, name, slug, "defaultCurrency", timezone, "updatedAt") VALUES ('${org}', 'Firm', 'firm', 'ILS', 'Asia/Jerusalem', now())`);
    let n = 0;
    const key = async (scopes: string[]) => {
      const id = randomUUID();
      const prefix = `k${String(++n).padStart(7, '0')}`;
      await db.$executeRawUnsafe(`INSERT INTO api_keys (id, "organizationId", name, environment, prefix, "keyHash", scopes) VALUES ('${id}', '${org}', 'k', 'test', '${prefix}', '${prefix}', ARRAY[${scopes.map((s) => `'${s}'`).join(',')}]::text[])`);
      return id;
    };
    const malafat = await key(['integration:read', 'customers:read']);
    const mthool = await key(['integration:read', 'people:read']);
    const everything = await key(['customers:read', 'people:read']);
    const bound = await key(['integration:read', 'integration:write']);
    await db.$executeRawUnsafe(`INSERT INTO integrations (id, "organizationId", provider, "externalTenantId", "displayName", status, "connectedByApiKeyId", "connectedAt", "updatedAt") VALUES ('${randomUUID()}', '${org}', 'MTHOOL', 't', 'Firm', 'CONNECTED', '${bound}', now(), now())`);
    run(sqlOf(MIGRATION));
    const rows = await db.$queryRawUnsafe<Array<{ id: string; provider: string }>>('SELECT id, provider::text FROM api_keys');
    expect(Object.fromEntries(rows.map((r) => [r.id, r.provider]))).toEqual({ [malafat]: 'MALAFAT', [mthool]: 'MTHOOL', [everything]: 'MALAFAT', [bound]: 'MTHOOL' });
    await expect(db.$executeRawUnsafe(`INSERT INTO api_keys (id, "organizationId", name, environment, prefix, "keyHash", scopes) VALUES ('${randomUUID()}', '${org}', 'k', 'test', 'nokeyapp', 'x', ARRAY[]::text[])`)).rejects.toThrow(/23502/);
  });
}
