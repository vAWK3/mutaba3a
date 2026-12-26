import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closureDeadline } from '../../accounts/closure.js';
import { CARD, harness, noon } from '../../billing/engine/__tests__/harness.js';
import { PrismaEngineStore } from '../../billing/engine/prisma-store.js';
import { PrismaLedgerStore } from '../prisma.js';

/**
 * MUT-2653 (ADR-797) against Postgres: the billing engine's own writes, then the account closure and purge over its rows.
 * A paying account refuses the closure; a stopped one holds the purge until its days end; then the person leaves it.
 *
 * In a database of its own: the engine's Postgres test truncates the same `suite_*` tables, and on the shared database
 * the two files wiped each other's rows.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MIGRATIONS = join(SERVER, 'prisma/migrations');
const PRISMA = join(SERVER, 'node_modules/.bin/prisma');

if (!url) {
  describe.skip('account purge and the billing engine on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const name = `mut2653_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const own = new URL(url);
  own.pathname = `/${name}`;
  const dbUrl = own.toString();
  const admin = new PrismaClient({ datasources: { db: { url } } });
  const db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  const store = PrismaLedgerStore.connect(dbUrl, { billingEngine: true });
  const engineStore = new PrismaEngineStore(db);
  const TABLES = ['suite_events', 'suite_answers', 'suite_payments', 'suite_charges', 'suite_documents', 'suite_payer_requests', 'suite_orgs', 'suite_people', 'suite_manager_invites', 'suite_accounts'];
  beforeAll(async () => {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    const dirs = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    const sql = dirs.map((dir) => `BEGIN;\n${readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8')}\n;\nCOMMIT;`).join('\n');
    execFileSync(PRISMA, ['db', 'execute', '--stdin', '--url', dbUrl], { input: sql, cwd: SERVER, stdio: ['pipe', 'pipe', 'pipe'] });
  }, 120_000);
  afterAll(async () => {
    await db.$disconnect();
    await store.disconnect();
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.$disconnect();
  });

  describe('closing an account that pays through Barmajiyat (MUT-2653)', () => {
    it('refuses it, waits for a stopped subscription, then leaves bills that name no one', async () => {
      const unique = randomUUID().slice(0, 8);
      const h = harness('2027-03-10', { store: engineStore, newOrg: randomUUID });
      h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a'] }]));
      const T0 = noon('2027-03-10');
      const email = `payer-${unique}@catalog.ps`;
      const firm = await store.organizations.create({ name: 'Firm', slug: `pay-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const { user } = await store.users.create({
        email, displayName: 'Payer', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', locale: 'en', organizationId: firm.id,
        personal: { name: `Personal ${unique}`, slug: `pp-${unique}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0,
      });
      const uid = `uid-${unique}`;
      await store.barmajiyatIdentities.link({ uid, userId: user.id, proof: 'EMAIL', at: T0, audit: [] });
      // They pay with another address than the account's: only the Identity link says it is them.
      h.people.set(uid, { uid, email: `other-${unique}@catalog.ps` });
      const made = await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Payer', currency: 'ILS', billTo: { legalName: 'Payer', email, address: { country: 'IL' } } } });
      const accountId = (made.body as { id: string }).id;
      await h.engine.saveCard(accountId, CARD);
      const orgId = randomUUID();
      expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } })).status).toBe(200);
      expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/mtb3a.solo`, { uid, body: {} })).status).toBeLessThan(300);

      expect(await store.users.billingPayerHoldsOf(user.id, T0)).toEqual([{ id: accountId, name: 'Payer' }]);
      expect((await h.call('DELETE', `/engine/v1/orgs/${orgId}/payer`, { uid })).status).toBe(200);
      expect(await store.users.billingPayerHoldsOf(user.id, T0)).toEqual([]);

      const session = await store.sessions.create({ userId: user.id, tokenDigest: randomUUID().replace(/-/g, '').padEnd(64, '0'), kind: 'cookie', at: T0, idleExpiresAt: closureDeadline(T0), absoluteExpiresAt: closureDeadline(T0), userAgent: null });
      await store.users.requestClosure({ userId: user.id, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const early = noon('2027-04-10');
      await store.accountPurge.claim(user.id, early);
      expect(await store.accountPurge.planOf(user.id, early)).toMatchObject({ billingWaits: true });
      await expect(store.accountPurge.purge(user.id, early)).rejects.toMatchObject({ reason: 'BILLING_PAYER' });
      expect(await store.users.getById(user.id)).not.toBeNull();

      const later = noon('2027-05-01');
      expect(await store.accountPurge.planOf(user.id, later)).toMatchObject({ billingWaits: false, sharedBillingAccountIds: [] });
      expect(await store.accountPurge.purge(user.id, later)).not.toBeNull();
      expect(await db.suiteAccount.findUnique({ where: { id: accountId } })).toMatchObject({ name: '', ownerUid: '', paymentMethod: null, stripeCustomerId: null });
      expect(await db.suitePerson.count({ where: { uid } })).toBe(0);
      expect(await db.suiteCharge.count({ where: { accountId } })).toBeGreaterThan(0);
      const org = await db.suiteOrg.findUniqueOrThrow({ where: { orgId } });
      expect((org.state as { links: Array<{ to?: string }> }).links.every((l) => l.to !== undefined && l.to < '2027-05-01')).toBe(true);
      for (const table of TABLES) {
        const [row] = await db.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM "${table}" t WHERE t::text LIKE $1 OR t::text LIKE $2`, `%${uid}%`, `%${email}%`);
        expect(row!.n, table).toBe(0n);
      }
    }, 60_000);
  });
}
