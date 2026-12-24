import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { FEE_MATTER_NAME } from '../../client-fees/fees.js';

/**
 * MUT-1780: `projects.officeClientId`, backfilled for the fee matters that exist: by the fee agreements that charge on
 * them, and by the client-charge audit events for a client with one-off charges only. The rollback drops it cleanly.
 */
vi.setConfig({ testTimeout: 120_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = readdirSync(MIGRATIONS).find((d) => d.endsWith('_mut1780_office_matter'))!;
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');

if (!url) {
  describe.skip('MUT-1780 migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const admin = new PrismaClient({ datasources: { db: { url } } });
  const name = `mut1780_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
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

  it('MUT-1780 marks the matters that exist, one per client, customer and currency, matches the schema and rolls back', async () => {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    const dirs = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    execute(inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION))));

    const office = randomUUID();
    const [clientA, clientB] = [randomUUID(), randomUUID()];
    const insert = (table: string, row: Record<string, string>) => db.$executeRawUnsafe(`INSERT INTO "${table}" (${Object.keys(row).map((k) => `"${k}"`).join(', ')}) VALUES (${Object.values(row).join(', ')})`);
    const s = (v: string) => `'${v}'`;
    await insert('organizations', { id: s(office), name: s('Office'), slug: s(`office-${name}`), defaultCurrency: s('ILS'), timezone: s('Asia/Jerusalem'), updatedAt: 'now()' });
    const customer = async (label: string) => {
      const id = randomUUID();
      await insert('customers', { id: s(id), organizationId: s(office), name: s(label) });
      return id;
    };
    const [custA, custB] = [await customer('A'), await customer('B')];
    const project = async (customerId: string, label: string, currency = 'ILS') => {
      const id = randomUUID();
      await insert('projects', { id: s(id), organizationId: s(office), customerId: s(customerId), name: s(label), currency: s(currency) });
      return id;
    };
    const agreement = (projectId: string, customerId: string, officeClientId: string | null, status: string, createdAt: string) =>
      insert('agreements', { id: s(randomUUID()), organizationId: s(office), projectId: s(projectId), customerId: s(customerId), type: s('RECURRING'), status: s(status), currency: s('ILS'), pricingBasis: s('VAT_EXCLUSIVE'), vatTreatment: s('OUT_OF_SCOPE'), vatRateBasisPoints: '0', amountMinor: '1', netMinor: '1', vatMinor: '0', grossMinor: '1', agreementDate: s('2026-11-01'), officeClientId: officeClientId ? s(officeClientId) : 'NULL', createdAt: s(createdAt) });
    const charge = async (projectId: string, customerId: string, clientId: string) => {
      const id = randomUUID();
      await insert('receivables', { id: s(id), organizationId: s(office), customerId: s(customerId), projectId: s(projectId), origin: s('ADJUSTMENT'), currency: s('ILS'), netMinor: '1', vatMinor: '0', grossMinor: '1', vatTreatment: s('OUT_OF_SCOPE'), vatRateBasisPoints: '0', dueDate: s('2026-11-01'), postingDate: s('2026-11-01'), postedAt: 'now()', number: s(id.slice(0, 12)) });
      await insert('audit_events', { id: s(randomUUID()), organizationId: s(office), actorType: s('USER'), action: s('income.owed'), entityType: s('receivable'), entityId: s(id), metadata: s(JSON.stringify({ via: 'client_charge', clientProfileId: clientId })) });
    };

    // Client A: an older matter under another name (its fee stopped) and the running fee's matter, both under one key.
    const stale = await project(custA, 'Old fee matter');
    const running = await project(custA, FEE_MATTER_NAME);
    await agreement(stale, custA, clientA, 'CANCELLED', '2026-10-01 00:00:00');
    await agreement(running, custA, clientA, 'ACTIVE', '2026-11-01 00:00:00');
    const ordinary = await project(custA, 'Website');
    await agreement(ordinary, custA, null, 'ACTIVE', '2026-11-01 00:00:00');
    // Client B: one-off charges only. A charge moved to an ordinary project leaves that project alone.
    const chargesOnly = await project(custB, FEE_MATTER_NAME);
    await charge(chargesOnly, custB, clientB);
    const moved = await project(custB, 'Audit work');
    await charge(moved, custB, clientB);

    execute(inTransactions(dirs.slice(dirs.indexOf(MIGRATION))));
    const marked = await db.$queryRawUnsafe<Array<{ id: string; officeClientId: string }>>(`SELECT "id", "officeClientId" FROM "projects" WHERE "officeClientId" IS NOT NULL`);
    expect(new Map(marked.map((r) => [r.id, r.officeClientId]))).toEqual(new Map([[running, clientA], [chargesOnly, clientB]]));

    execFileSync(PRISMA, ['migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', join(SERVER, 'prisma/schema.prisma'), '--exit-code'], { cwd: SERVER, stdio: 'pipe' });
    execute(/^-- Rollback: (.+)$/m.exec(sqlOf(MIGRATION))![1]!);
    expect(await db.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE column_name = 'officeClientId' AND table_name = 'projects'`)).toEqual([]);
  });
}
