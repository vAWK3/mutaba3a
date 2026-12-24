import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';

/**
 * MUT-1882's split, proven on rows (MUT-1822 AC1): every employee there was is a directory employee with the same id,
 * the job title is payroll's, and the rows that point at an employee still point at it.
 */
vi.setConfig({ testTimeout: 180_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = '20261213170300_mut1882_people_directory';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');
const execute = (dbUrl: string, sql: string) => void execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });

if (!url) {
  describe.skip('MUT-1882 people directory migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const admin = new PrismaClient({ datasources: { db: { url } } });
  const name = `mut1882_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const dbUrl = Object.assign(new URL(url), { pathname: `/${name}` }).toString();
  const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });

  afterAll(async () => {
    await db.$disconnect();
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$disconnect();
  });

  describe('MUT-1882 people directory migration', () => {
    it('keeps every employee under its id, with its checklist, and moves the job title to payroll’s row', async () => {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      const dirs = migrationDirs();
      execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION))));
      const org = randomUUID();
      const [titled, untitled] = [randomUUID(), randomUUID()];
      execute(
        dbUrl,
        `INSERT INTO "organizations" ("id", "name", "slug", "defaultCurrency", "timezone", "updatedAt") VALUES ('${org}', 'Studio', 's-${org}', 'ILS', 'Asia/Jerusalem', NOW());
         INSERT INTO "employees" ("id", "organizationId", "firstName", "lastName", "position", "startOn", "jurisdiction", "createdAt", "updatedAt") VALUES
           ('${titled}', '${org}', 'Lina', 'Khoury', 'Cashier', '2026-11-01', 'IL', NOW(), NOW()),
           ('${untitled}', '${org}', 'Omar', 'Nasser', NULL, '2026-11-01', 'IL', NOW(), NOW());
         INSERT INTO "employee_checklist_items" ("id", "organizationId", "employeeId", "group", "itemKey", "templateVersion", "required", "sortOrder") VALUES
           ('${randomUUID()}', '${org}', '${titled}', 'START', 'id_copy', 1, true, 1);`,
      );

      execute(dbUrl, inTransactions([MIGRATION]));

      const rows = await db.$queryRawUnsafe<Array<{ id: string; firstName: string; position: string | null }>>(
        `SELECT d."id"::text AS "id", d."firstName", p."position" FROM "directory_employees" d JOIN "employee_payroll" p ON p."employeeId" = d."id" ORDER BY d."firstName"`,
      );
      expect(rows).toEqual([
        { id: titled, firstName: 'Lina', position: 'Cashier' },
        { id: untitled, firstName: 'Omar', position: null },
      ]);
      const items = await db.$queryRawUnsafe<Array<{ employeeId: string }>>(`SELECT "employeeId"::text AS "employeeId" FROM "employee_checklist_items"`);
      expect(items).toEqual([{ employeeId: titled }]);
      // Payslips and upload links hang off the same renamed table, so their keys followed it.
      const keys = await db.$queryRawUnsafe<Array<{ table: string }>>(
        `SELECT conrelid::regclass::text AS "table" FROM pg_constraint WHERE contype = 'f' AND confrelid = 'directory_employees'::regclass`,
      );
      expect(keys.map((k) => k.table)).toEqual(expect.arrayContaining(['employee_checklist_items', 'employee_upload_links', 'payslips', 'employee_payroll']));
    });
  });
}
