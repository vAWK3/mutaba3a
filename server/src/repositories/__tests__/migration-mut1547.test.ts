import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it, vi } from 'vitest';

/**
 * MUT-1547 (ADR-512, accountant office 1): each accountant with an ACTIVE grant or an unexpired PENDING invite gets an
 * office (their oldest owned Business profile, never a Malafat one, else a new Business profile named from their
 * accountant set-up), and their grants, client records and numbering ranges gain the office key. Nothing is lost
 * (row counts per accountant before and after), it runs twice without change, the header's rollback undoes it, and
 * the schema matches.
 */
vi.setConfig({ testTimeout: 180_000 });

const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');
const MIGRATION = '20261211230000_mut1547_accountant_office';

const migrationDirs = () => readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (dir: string) => readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8');
const inTransactions = (dirs: string[]) => dirs.map((dir) => `BEGIN;\n${sqlOf(dir)}\n;\nCOMMIT;`).join('\n');
const rollbackOf = (dir: string) => /^-- Rollback: (.+)$/m.exec(sqlOf(dir))?.[1] ?? '';
const statements = sqlOf(MIGRATION)
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

function execute(dbUrl: string, sql: string): void {
  execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
}

describe('MUT-1547 migration (static)', () => {
  it('is additive: new nullable columns, office indexes, SET NULL keys; drops nothing', () => {
    expect(statements).toMatch(/ADD COLUMN "accountantOfficeAt" TIMESTAMP\(3\);/);
    expect(statements.match(/ADD COLUMN "officeOrganizationId" UUID;/g)).toHaveLength(3);
    expect(statements.match(/ON DELETE SET NULL/g)).toHaveLength(3);
    expect(statements).toMatch(/"accountant_client_records_office_number_key"[^;]+WHERE "clientNumber" IS NOT NULL AND "officeOrganizationId" IS NOT NULL/);
    expect(statements).not.toMatch(/DROP |RENAME|DELETE FROM/i);
  });

  it('comes after MUT-960', () => {
    const dirs = migrationDirs();
    expect(dirs.indexOf(MIGRATION)).toBeGreaterThan(dirs.indexOf('20261211200000_mut960_retire_firm_flag'));
  });
});

if (!url) {
  describe.skip('MUT-1547 accountant office migration (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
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
    const name = `mut1547_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    created.push(name);
    const u = new URL(url!);
    u.pathname = `/${name}`;
    const dbUrl = u.toString();
    const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    clients.push(db);
    return { db, dbUrl };
  }

  type Db = PrismaClient;
  const q = <T>(db: Db, sql: string) => db.$queryRawUnsafe<T[]>(sql);

  async function person(db: Db, name: string, email = `${randomUUID().slice(0, 8)}@x.ps`): Promise<string> {
    const id = randomUUID();
    await db.$executeRawUnsafe(
      `INSERT INTO users (id, email, "displayName", "passwordHash", locale, "passwordChangedAt", "createdAt", "updatedAt") VALUES ('${id}', '${email}', '${name}', 'x', 'en', now(), now(), now())`,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO organizations (id, name, slug, "defaultCurrency", timezone, "updatedAt", "personalOwnerUserId", "ownerUserId", "profileType") VALUES ('${randomUUID()}', 'Personal', 'personal-${id.slice(0, 8)}', 'USD', 'Asia/Hebron', now(), '${id}', '${id}', 'PERSONAL')`,
    );
    return id;
  }

  async function business(db: Db, ownerId: string, name: string, opts: { createdAt?: string; malafat?: boolean } = {}): Promise<string> {
    const id = randomUUID();
    await db.$executeRawUnsafe(
      `INSERT INTO organizations (id, name, slug, "defaultCurrency", timezone, "updatedAt", "createdAt", "ownerUserId", "profileType", "memberSyncAt") VALUES ('${id}', '${name}', 'p-${id}', 'ILS', 'Asia/Jerusalem', now(), ${opts.createdAt ? `'${opts.createdAt}'` : 'now()'}, '${ownerId}', 'BUSINESS', ${opts.malafat ? 'now()' : 'NULL'})`,
    );
    await db.$executeRawUnsafe(`INSERT INTO memberships ("userId", "organizationId", role, "createdAt") VALUES ('${ownerId}', '${id}', 'OWNER', now())`);
    return id;
  }

  async function grant(db: Db, clientId: string, opts: { accountantId?: string; email?: string; status: 'ACTIVE' | 'PENDING' | 'REVOKED'; expires?: string }): Promise<string> {
    const id = randomUUID();
    await db.$executeRawUnsafe(
      `INSERT INTO accountant_grants (id, "organizationId", "inviteEmail", locale, "accountantUserId", status, "inviteExpiresAt", "acceptedAt", "createdAt") VALUES ('${id}', '${clientId}', '${opts.email ?? `acc-${id.slice(0, 8)}@x.ps`}', 'ar', ${opts.accountantId ? `'${opts.accountantId}'` : 'NULL'}, '${opts.status}', ${opts.expires ?? "now() + interval '10 days'"}, ${opts.accountantId ? 'now()' : 'NULL'}, now())`,
    );
    return id;
  }

  async function record(db: Db, accountantId: string, clientId: string, clientNumber: number, notes: string): Promise<void> {
    await db.$executeRawUnsafe(
      `INSERT INTO accountant_client_records ("accountantUserId", "organizationId", "clientNumber", notes, version, "createdAt", "updatedAt") VALUES ('${accountantId}', '${clientId}', ${clientNumber}, '${notes}', 3, now(), now())`,
    );
  }

  async function ranges(db: Db, accountantId: string): Promise<void> {
    let start = 100;
    for (const category of ['COMPANY', 'LICENSED', 'EXEMPT', 'PARTNERSHIP', 'NONPROFIT', 'OTHER']) {
      await db.$executeRawUnsafe(`INSERT INTO accountant_numbering_ranges ("accountantUserId", category, "rangeStart", "rangeEnd", "updatedAt") VALUES ('${accountantId}', '${category}', ${start}, ${start + 99}, now())`);
      start += 100;
    }
  }

  async function officesOf(db: Db, userId: string) {
    return q<{ id: string; name: string; profileType: string; accountantOfficeAt: Date | null }>(
      db,
      `SELECT id, name, "profileType"::text AS "profileType", "accountantOfficeAt" FROM organizations WHERE "ownerUserId" = '${userId}' AND "accountantOfficeAt" IS NOT NULL`,
    );
  }

  /** What one accountant keeps, by the old key: what must survive untouched. */
  async function keptBy(db: Db, userId: string) {
    const [records] = await q<{ n: bigint; numbers: string | null }>(db, `SELECT count(*) AS n, string_agg("clientNumber"::text || ':' || coalesce(notes, ''), ',' ORDER BY "clientNumber") AS numbers FROM accountant_client_records WHERE "accountantUserId" = '${userId}'`);
    const [range] = await q<{ n: bigint; spans: string | null }>(db, `SELECT count(*) AS n, string_agg(category || '=' || "rangeStart" || '-' || "rangeEnd", ',' ORDER BY category) AS spans FROM accountant_numbering_ranges WHERE "accountantUserId" = '${userId}'`);
    const [grants] = await q<{ n: bigint }>(db, `SELECT count(*) AS n FROM accountant_grants WHERE "accountantUserId" = '${userId}'`);
    return { records, range, grants };
  }

  describe('MUT-1547 accountant office migration', () => {
    it('gives each accountant an office and the office key to everything they keep, losing nothing', async () => {
      const { db, dbUrl } = await freshDatabase();
      const dirs = migrationDirs();
      execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION))));

      // Rana owns two businesses: the older is her office.
      const rana = await person(db, 'Rana');
      const older = await business(db, rana, 'Rana & Co', { createdAt: '2026-01-01' });
      const newer = await business(db, rana, 'Rana Side', { createdAt: '2026-06-01' });
      const client1 = await business(db, await person(db, 'Owner 1'), 'Client 1');
      const client2 = await business(db, await person(db, 'Owner 2'), 'Client 2');
      const g1 = await grant(db, client1, { accountantId: rana, status: 'ACTIVE' });
      const g2 = await grant(db, client2, { accountantId: rana, status: 'REVOKED' });
      await record(db, rana, client1, 101, 'pays late');
      await record(db, rana, client2, 102, '');
      await ranges(db, rana);

      // Dalia has no business; her set-up named the office.
      const dalia = await person(db, 'Dalia');
      await db.$executeRawUnsafe(`INSERT INTO accountant_message_settings ("accountantUserId", "officeName", "updatedAt") VALUES ('${dalia}', ' Dar Accounting ', now())`);
      const client3 = await business(db, await person(db, 'Owner 3'), 'Client 3');
      await grant(db, client3, { accountantId: dalia, status: 'ACTIVE' });
      await record(db, dalia, client3, 300, 'n');

      // Eyad only has an unexpired invite to his address; Fadi's invite expired; Ghada's only business is a Malafat one.
      const eyad = await person(db, 'Eyad', 'eyad@x.ps');
      const pending = await grant(db, client3, { email: 'eyad@x.ps', status: 'PENDING' });
      const fadi = await person(db, 'Fadi', 'fadi@x.ps');
      await grant(db, client2, { email: 'fadi@x.ps', status: 'PENDING', expires: "now() - interval '1 day'" });
      const ghada = await person(db, 'Ghada');
      const malafat = await business(db, ghada, 'Malafat Firm', { malafat: true });
      await grant(db, client1, { accountantId: ghada, status: 'ACTIVE' });

      const before = { rana: await keptBy(db, rana), dalia: await keptBy(db, dalia) };
      const [orgsBefore] = await q<{ n: bigint }>(db, `SELECT count(*) AS n FROM organizations`);

      execute(dbUrl, inTransactions([MIGRATION]));

      // Rana: her older business, nothing new made.
      expect((await officesOf(db, rana)).map((o) => o.id)).toEqual([older]);
      expect((await officesOf(db, rana)).some((o) => o.id === newer)).toBe(false);
      // Dalia, Eyad, Ghada: a new Business profile each, owned and a member, created in the audit log.
      const [daliaOffice] = await officesOf(db, dalia);
      expect(daliaOffice).toMatchObject({ name: 'Dar Accounting', profileType: 'BUSINESS' });
      const [eyadOffice] = await officesOf(db, eyad);
      expect(eyadOffice).toMatchObject({ name: 'Eyad', profileType: 'BUSINESS' });
      const [ghadaOffice] = await officesOf(db, ghada);
      expect(ghadaOffice!.id).not.toBe(malafat);
      expect(await officesOf(db, fadi)).toEqual([]);
      const [orgsAfter] = await q<{ n: bigint }>(db, `SELECT count(*) AS n FROM organizations`);
      expect(orgsAfter!.n - orgsBefore!.n).toBe(3n);
      const [membership] = await q<{ role: string; currency: string }>(
        db,
        `SELECT m.role::text AS role, o."defaultCurrency" AS currency FROM memberships m JOIN organizations o ON o.id = m."organizationId" WHERE m."organizationId" = '${daliaOffice!.id}' AND m."userId" = '${dalia}'`,
      );
      expect(membership).toEqual({ role: 'OWNER', currency: 'USD' });
      const audits = await q<{ action: string; actor: string }>(db, `SELECT action, "actorType"::text AS actor FROM audit_events WHERE "organizationId" = '${daliaOffice!.id}'`);
      expect(audits).toEqual([{ action: 'organization.created', actor: 'SYSTEM' }]);

      // Grants (any status), the pending invite, records and ranges name the office.
      const grants = await q<{ id: string; office: string | null }>(db, `SELECT id, "officeOrganizationId"::text AS office FROM accountant_grants`);
      const officeOfGrant = new Map(grants.map((g) => [g.id, g.office]));
      expect(officeOfGrant.get(g1)).toBe(older);
      expect(officeOfGrant.get(g2)).toBe(older);
      expect(officeOfGrant.get(pending)).toBe(eyadOffice!.id);
      const [unkeyed] = await q<{ n: bigint }>(db, `SELECT count(*) AS n FROM accountant_client_records WHERE "officeOrganizationId" IS NULL`);
      expect(unkeyed!.n).toBe(0n);
      const [rangesKeyed] = await q<{ n: bigint }>(db, `SELECT count(*) AS n FROM accountant_numbering_ranges WHERE "officeOrganizationId" = '${older}'`);
      expect(rangesKeyed!.n).toBe(6n);

      // Every number, note and range is intact under the old key.
      expect(await keptBy(db, rana)).toEqual(before.rana);
      expect(await keptBy(db, dalia)).toEqual(before.dalia);

      // A second run changes nothing.
      execute(dbUrl, `BEGIN;\n${sqlOf(MIGRATION).replace(/^ALTER TABLE .*ADD (COLUMN|CONSTRAINT).*$/gm, '').replace(/^CREATE (UNIQUE )?INDEX.*$/gm, '')}\n;\nCOMMIT;`);
      const [orgsAgain] = await q<{ n: bigint }>(db, `SELECT count(*) AS n FROM organizations`);
      expect(orgsAgain!.n).toBe(orgsAfter!.n);

      // A number is unique per office.
      await expect(
        db.$executeRawUnsafe(`UPDATE accountant_client_records SET "clientNumber" = 101 WHERE "organizationId" = '${client2}' AND "accountantUserId" = '${rana}'`),
      ).rejects.toThrow();

      const rest = dirs.slice(dirs.indexOf(MIGRATION) + 1);
      if (rest.length > 0) execute(dbUrl, inTransactions(rest));
      // The schema matches for every table this migration touches (other drift on the branch is not this ticket's).
      const drift = execFileSync(PRISMA, ['migrate', 'diff', '--from-url', dbUrl, '--to-schema-datamodel', join(SERVER, 'prisma/schema.prisma'), '--script'], { cwd: SERVER, stdio: 'pipe' }).toString();
      expect(drift).not.toMatch(/accountant_|"organizations"/);
    });

    it('rolls back with the statements in its header', async () => {
      const { db, dbUrl } = await freshDatabase();
      const dirs = migrationDirs();
      execute(dbUrl, inTransactions(dirs.slice(0, dirs.indexOf(MIGRATION) + 1)));
      execute(dbUrl, rollbackOf(MIGRATION));
      const left = await q<{ name: string }>(
        db,
        `SELECT table_name || '.' || column_name AS name FROM information_schema.columns WHERE column_name IN ('accountantOfficeAt', 'officeOrganizationId')`,
      );
      expect(left).toEqual([]);
    });
  });
}
