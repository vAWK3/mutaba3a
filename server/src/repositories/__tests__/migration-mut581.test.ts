import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { insertUserWithPersonalRow } from './fixtures/raw-rows.js';

/**
 * MUT-581 (ADR-375): the paid-invoice mirror's table. Additive; afterwards an invoice id is unique, amounts are never
 * negative and a refund never exceeds what was paid (CHECK), a deleted person leaves the row (SET NULL), and the
 * schema matches.
 */
vi.setConfig({ testTimeout: 120_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = '20261202150000_mut581_billing_invoices';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');

function execute(dbUrl: string, sql: string): void {
  execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
}

if (!url) {
  describe.skip('MUT-581 billing invoices migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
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

  describe('MUT-581 billing invoices migration', () => {
    it('enforces one row per invoice and sane amounts, keeps rows when the person goes, and matches the schema', async () => {
      const name = `mut581_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      created.push(name);
      const u = new URL(url);
      u.pathname = `/${name}`;
      const dbUrl = u.toString();
      const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
      clients.push(db);

      const dirs = migrationDirs();
      expect(dirs).toContain(MIGRATION);
      execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION) + 1)));
      const { userId } = await insertUserWithPersonalRow(db, []);
      const insert = (invoiceId: string, amounts: { net: number; tax: number; refunded: number }) =>
        db.$executeRawUnsafe(
          `INSERT INTO billing_invoices (id, "providerInvoiceId", "userId", "amountNet", tax, currency, "paidAt", "refundedAmount", "updatedAt") VALUES ('${randomUUID()}', '${invoiceId}', '${userId}', ${amounts.net}, ${amounts.tax}, 'ILS', now(), ${amounts.refunded}, now())`,
        );
      await insert('in_1', { net: 3900, tax: 702, refunded: 4602 });
      await expect(insert('in_1', { net: 1, tax: 0, refunded: 0 })).rejects.toThrow(/billing_invoices_providerInvoiceId_key/);
      await expect(insert('in_2', { net: 100, tax: 0, refunded: 101 })).rejects.toThrow(/billing_invoices_amounts_check/);
      await expect(insert('in_3', { net: -1, tax: 0, refunded: 0 })).rejects.toThrow(/billing_invoices_amounts_check/);

      await db.$executeRawUnsafe(`DELETE FROM memberships WHERE "userId" = '${userId}'`);
      await db.$executeRawUnsafe(`DELETE FROM organizations WHERE "personalOwnerUserId" = '${userId}'`);
      await db.$executeRawUnsafe(`DELETE FROM users WHERE id = '${userId}'`);
      const [row] = await db.$queryRawUnsafe<Array<{ userId: string | null }>>(`SELECT "userId" FROM billing_invoices WHERE "providerInvoiceId" = 'in_1'`);
      expect(row?.userId).toBeNull();

      const rest = dirs.slice(dirs.indexOf(MIGRATION) + 1);
      if (rest.length > 0) execute(dbUrl, inTransactions(rest));
      execFileSync(PRISMA, ['migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', join(SERVER, 'prisma/schema.prisma'), '--exit-code'], { cwd: SERVER, stdio: 'pipe' });
    });
  });
}
