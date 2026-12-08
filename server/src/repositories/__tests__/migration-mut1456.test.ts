import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';

/**
 * MUT-1456 (ADR-475): a project's customer and currency become optional, it gains dates and notes, and every live
 * expense group becomes a project with no customer whose members join it. The same group step runs again by
 * `npm run projects:migrate-groups`, so the two copies must stay identical.
 */
vi.setConfig({ testTimeout: 120_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const TARGET = '20261208120000_mut1456_projects_v2';
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const migrationSql = readFileSync(join(MIGRATIONS, TARGET, 'migration.sql'), 'utf8');
const groupsSql = readFileSync(join(SERVER, 'prisma/sql/mut1456_groups_to_projects.sql'), 'utf8');
const schema = readFileSync(join(SERVER, 'prisma/schema.prisma'), 'utf8');

describe('MUT-1456 migration text', () => {
  it('carries the re-runnable group step verbatim, and only adds, relaxes and indexes', () => {
    expect(migrationSql).toContain(groupsSql);
    expect(migrationSql).toMatch(/ALTER COLUMN "customerId" DROP NOT NULL/);
    expect(migrationSql).toMatch(/ALTER COLUMN "currency" DROP NOT NULL/);
    expect(migrationSql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "projects_no_customer_name_key" ON "projects" \("organizationId", lower\("name"\)\) WHERE "customerId" IS NULL AND "archivedAt" IS NULL/);
    expect(migrationSql).toMatch(/CREATE INDEX IF NOT EXISTS "projects_active_list_idx"[\s\S]*WHERE "archivedAt" IS NULL/);
    // The group tables stay for one release (MUT-1460 drops them).
    expect(migrationSql).not.toMatch(/DROP TABLE|DELETE FROM expense_groups|DELETE FROM expense_group_overrides/i);
  });

  it('runs after the last migration before it and matches the Prisma model', () => {
    const dirs = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    expect(dirs.indexOf(TARGET)).toBeGreaterThan(dirs.indexOf('20261207180000_mut1240_support_desk'));
    const model = /model Project \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? '';
    expect(model).toMatch(/customerId\s+String\?\s+@db\.Uuid/);
    expect(model).toMatch(/currency\s+String\?\s+@db\.VarChar\(3\)/);
    expect(model).toMatch(/startOn\s+String\?\s+@db\.VarChar\(10\)/);
    expect(schema).toMatch(/@@map\("mut1456_group_project_map"\)/);
  });
});

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');

function execute(dbUrl: string, sql: string): void {
  execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
}

if (!url) {
  describe.skip('MUT-1456 groups to projects migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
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

  describe('MUT-1456 groups to projects migration', () => {
    it('turns live groups into projects with their members, keeps matters, picks the shorter window, renames clashes, and runs twice the same', async () => {
      const name = `mut1456_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      created.push(name);
      const u = new URL(url);
      u.pathname = `/${name}`;
      const dbUrl = u.toString();
      const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
      clients.push(db);

      execute(dbUrl, inTransactions(migrationDirs().filter((d) => d < TARGET)));
      const org = randomUUID();
      const user = randomUUID();
      const cust = randomUUID();
      const matter = randomUUID();
      const [A, B, C] = [randomUUID(), randomUUID(), randomUUID()];
      const e = Array.from({ length: 9 }, () => randomUUID());
      const at = '2026-10-18T10:00:00Z';
      const exec = (sql: string) => db.$executeRawUnsafe(sql);
      await exec(`INSERT INTO organizations (id, name, slug, "defaultCurrency", timezone, "updatedAt") VALUES ('${org}', 'F', 'f-${org.slice(0, 8)}', 'ILS', 'Asia/Jerusalem', '${at}')`);
      await exec(`INSERT INTO users (id, email, "displayName", "passwordHash", locale, "passwordChangedAt", "createdAt", "updatedAt") VALUES ('${user}', 'n-${user.slice(0, 8)}@f.ps', 'N', 'x', 'en', '${at}', '${at}', '${at}')`);
      await exec(`INSERT INTO customers (id, "organizationId", name, "updatedAt") VALUES ('${cust}', '${org}', 'Orbit', '${at}')`);
      await exec(`INSERT INTO projects (id, "organizationId", "customerId", name, currency, "updatedAt") VALUES ('${matter}', '${org}', '${cust}', 'Website', 'ILS', '${at}')`);
      // A: 10 days; B: open-ended (365 days), newer, same name in another case; C: deleted.
      await exec(`INSERT INTO expense_groups (id, "organizationId", name, "startOn", "endOn", "createdByUserId", "createdAt", "updatedAt", "deletedAt") VALUES
        ('${A}', '${org}', 'Trip', '2026-10-01', '2026-10-10', '${user}', '2026-10-01T00:00:00Z', '${at}', NULL),
        ('${B}', '${org}', 'trip', '2026-10-05', NULL, '${user}', '2026-10-02T00:00:00Z', '${at}', NULL),
        ('${C}', '${org}', 'Gone', '2026-10-01', '2026-12-31', '${user}', '2026-10-03T00:00:00Z', '${at}', '${at}')`);
      const expense = (id: string, on: string, projectId: string | null) =>
        `('${id}', '${org}', '${on}', 100, 'ILS', '${user}', '${at}', '${at}', ${projectId ? `'${projectId}'` : 'NULL'})`;
      await exec(`INSERT INTO expenses (id, "organizationId", "occurredOn", "amountMinor", currency, "createdByUserId", "createdAt", "updatedAt", "projectId") VALUES
        ${[expense(e[1]!, '2026-10-03', null), expense(e[2]!, '2026-10-07', null), expense(e[3]!, '2026-12-01', null), expense(e[4]!, '2026-10-04', matter), expense(e[5]!, '2026-11-01', null), expense(e[6]!, '2025-01-01', null), expense(e[7]!, '2026-10-02', null), expense(e[8]!, '2027-10-06', null)].join(', ')}`);
      await exec(`INSERT INTO expense_group_overrides ("groupId", "expenseId", "organizationId", mode, "createdAt", "updatedAt") VALUES
        ('${B}', '${e[5]}', '${org}', 'excluded', '${at}', '${at}'), ('${B}', '${e[6]}', '${org}', 'included', '${at}', '${at}'), ('${A}', '${e[7]}', '${org}', 'excluded', '${at}', '${at}')`);

      execute(dbUrl, `BEGIN;\n${migrationSql}\n;\nCOMMIT;`);
      execFileSync(PRISMA, ['migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', join(SERVER, 'prisma/schema.prisma'), '--exit-code'], { cwd: SERVER, stdio: 'pipe' });

      const map = await db.$queryRawUnsafe<Array<{ groupId: string; projectId: string; name: string; customerId: string | null; startOn: string; endOn: string | null }>>(
        `SELECT m."groupId", m."projectId", p.name, p."customerId", p."startOn", p."endOn" FROM mut1456_group_project_map m JOIN projects p ON p.id = m."projectId"`,
      );
      const byGroup = new Map(map.map((m) => [m.groupId, m]));
      expect(byGroup.has(C)).toBe(false);
      expect(byGroup.get(A)).toMatchObject({ name: 'Trip', customerId: null, startOn: '2026-10-01', endOn: '2026-10-10' });
      expect(byGroup.get(B)).toMatchObject({ name: 'trip (2)', customerId: null, endOn: null });
      const projectOf = async (id: string) => (await db.$queryRawUnsafe<Array<{ projectId: string | null }>>(`SELECT "projectId" FROM expenses WHERE id = '${id}'`))[0]!.projectId;
      expect(await projectOf(e[1]!)).toBe(byGroup.get(A)!.projectId); // in A only
      expect(await projectOf(e[2]!)).toBe(byGroup.get(A)!.projectId); // in both: A's window is shorter
      expect(await projectOf(e[3]!)).toBe(byGroup.get(B)!.projectId); // in B only
      expect(await projectOf(e[4]!)).toBe(matter); // a matter beats a group
      expect(await projectOf(e[5]!)).toBeNull(); // left out of B
      expect(await projectOf(e[6]!)).toBe(byGroup.get(B)!.projectId); // kept in B from outside its window
      expect(await projectOf(e[7]!)).toBeNull(); // left out of A, before B
      expect(await projectOf(e[8]!)).toBeNull(); // a day past B's 365-day window
      const audits = await db.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT count(*) FROM audit_events WHERE action = 'project.migrated_from_group'`);
      expect(Number(audits[0]!.count)).toBe(2);

      execute(dbUrl, groupsSql);
      const projects = await db.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT count(*) FROM projects`);
      expect(Number(projects[0]!.count)).toBe(3);
      await expect(exec(`INSERT INTO projects (id, "organizationId", name, "updatedAt") VALUES ('${randomUUID()}', '${org}', 'TRIP', '${at}')`)).rejects.toThrow(/projects_no_customer_name_key/);
      await exec(`INSERT INTO projects (id, "organizationId", "customerId", name, currency, "updatedAt") VALUES ('${randomUUID()}', '${org}', '${cust}', 'Website', 'ILS', '${at}')`);
    });
  });
}
