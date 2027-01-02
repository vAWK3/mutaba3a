import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { engineConformance } from '../contract/__tests__/conformance.js';
import { PrismaLedgerStore } from '../../../repositories/prisma.js';
import { entitlementsFor } from '../../coverage.js';
import { SUITE_CATALOG } from '../catalog.js';
import { personFacts } from '../facts.js';
import { emptyState } from '../ledger.js';
import { BillHeld } from '../collector.js';
import { PrismaEngineStore } from '../prisma-store.js';
import { CARD, harness } from './harness.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('the billing engine on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const store = new PrismaEngineStore(prisma);
  const TABLES = ['suite_events', 'suite_answers', 'suite_payments', 'suite_charges', 'suite_documents', 'suite_payer_requests', 'suite_orgs', 'suite_people', 'suite_manager_invites', 'suite_accounts'];
  const empty = () => prisma.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(', ')}`);
  // A year of days, each its own writes. A test cut off by the clock would go on writing under the next one.
  vi.setConfig({ testTimeout: 60_000 });
  let last: ReturnType<typeof harness> | undefined;
  beforeAll(empty);
  // Nothing the engine only logs may pass unseen.
  afterEach(() => { expect(last?.errors ?? []).toEqual([]); });
  afterAll(async () => { await empty(); await prisma.$disconnect(); });

  engineConformance(async (start) => { await empty(); last = harness(start, { store, newOrg: randomUUID }); return last.adapter; });

  describe('MUT-2885: a held upgrade to a plan with the add-on in it, retried', () => {
    it('takes the add-on’s unasked charge back, and asks for it no more', async () => {
      await empty();
      last = harness('2027-03-10', { store, newOrg: randomUUID });
      const h = last, { uid } = await h.adapter.seedPerson(), orgId = randomUUID();
      h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a', 'malafat'] }]));
      const { body } = await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'A', currency: 'ILS', billTo: { legalName: 'A', email: 'a@example.test', address: { country: 'IL' } } } });
      const accountId = (body as { id: string }).id;
      // The operator's note goes in its audit log.
      await prisma.organization.create({ data: { id: orgId, name: 'A', slug: `org-${orgId}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } });
      await h.engine.saveCard(accountId, CARD);
      await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
      const take = (line: string, choice: object = {}) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: choice });
      expect((await take('malafat.starter', { interval: 'year' })).status).toBeLessThan(300);
      expect((await take('malafat.custom_domain')).status).toBeLessThan(300);
      h.setNow(new Date('2027-04-02T05:00:00Z')); await h.engine.job();
      h.collector.failBefore = new BillHeld('total');
      expect((await take('malafat.professional', { interval: 'year' })).status).toBe(503);
      h.collector.failBefore = null;
      const asked = h.collector.charged.length, [held] = await store.heldPayments();
      const april = () => prisma.suiteCharge.findMany({ where: { orgId, line: 'malafat.custom_domain', month: '2027-04' } });
      h.setNow(new Date('2027-04-04T12:00:00Z')); await h.engine.job();
      expect(await april()).toMatchObject([{ status: 'due' }]);
      h.collector.results.set(held!.id, { paid: true, stripeInvoiceId: 'in_seen' });
      await h.engine.retryHeld(held!.id, { stripeInvoiceId: 'in_seen' }, { reason: 'test', facts: {} });
      h.setNow(new Date('2027-04-05T12:00:00Z')); await h.engine.job();
      expect(await store.heldPayments()).toEqual([]);
      expect(await april()).toEqual([]);
      expect(h.collector.charged).toHaveLength(asked);
      // The one error is the held payment's own line for the operator.
      h.errors.length = 0;
    });
  });

  describe('MUT-2886: a held monthly upgrade, retried after the smaller plan’s charge day', () => {
    it('takes that month’s unasked charge back with its row and its bill, and both months are paid for once', async () => {
      await empty();
      last = harness('2027-03-10', { store, newOrg: randomUUID });
      const h = last, { uid } = await h.adapter.seedPerson(), orgId = randomUUID();
      h.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['malafat'] }]));
      const { body } = await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'A', currency: 'ILS', billTo: { legalName: 'A', email: 'a@example.test', address: { country: 'IL' } } } });
      const accountId = (body as { id: string }).id;
      await prisma.organization.create({ data: { id: orgId, name: 'A', slug: `org-${orgId}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } });
      await h.engine.saveCard(accountId, CARD);
      await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
      const take = (line: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, body: {} });
      const at = async (t: string) => { h.setNow(new Date(t)); await h.engine.job(); };
      expect((await take('malafat.starter')).status).toBeLessThan(300);
      await at('2027-04-02T05:00:00Z');
      h.collector.failBefore = new BillHeld('total');
      expect((await take('malafat.professional')).status).toBe(503);
      h.collector.failBefore = null;
      const asked = h.collector.charged.length, [held] = await store.heldPayments();
      await at('2027-04-04T12:00:00Z');
      await at('2027-05-04T12:00:00Z');
      h.collector.results.set(held!.id, { paid: true, stripeInvoiceId: 'in_seen' });
      await h.engine.retryHeld(held!.id, { stripeInvoiceId: 'in_seen' }, { reason: 'test', facts: {} });
      await at('2027-05-05T12:00:00Z');
      expect(await store.heldPayments()).toEqual([]);
      const rows = await prisma.suiteCharge.findMany({ where: { orgId, month: { gte: '2027-04' } }, orderBy: { month: 'asc' } });
      expect(rows.map((c) => [c.line, c.month, c.status, c.totalMinor])).toEqual([['malafat.professional', '2027-04', 'paid', held!.totalMinor], ['malafat.starter', '2027-05', 'paid', 28320]]);
      expect(await prisma.suiteDocument.count({ where: { accountId, status: { in: ['due', 'open'] } } })).toBe(0);
      await at('2027-06-04T12:00:00Z');
      expect(h.collector.charged.slice(asked)).toEqual([28320, Math.round(72000 * 1.18)]);
      h.errors.length = 0;
    });
  });

  describe('Postgres itself', () => {
    it('refuses a second charge for one organization, line and month, whatever the rules let through', async () => {
      await empty();
      const orgId = randomUUID();
      const charge = { orgId, line: 'hr.seats', month: '2027-01', accountId: null, currency: 'ILS', amountMinor: 100, taxMinor: 0, totalMinor: 100, status: 'open' as const, invoiceId: null };
      const write = () => store.write((tx) => tx.save(emptyState(), { ...emptyState(), charges: { x: charge } }, new Date()));
      await write();
      await expect(write()).rejects.toMatchObject({ code: 'P2002' });
    });
    it('writes one at a time, and nothing of a write that throws', async () => {
      const order: string[] = [];
      const slow = store.write(async () => { order.push('a'); await new Promise((r) => setTimeout(r, 100)); order.push('a done'); });
      await new Promise((r) => setTimeout(r, 30));
      await Promise.all([slow, store.write(async () => { order.push('b'); })]);
      expect(order).toEqual(['a', 'a done', 'b']);
      await expect(store.write(async (tx) => { await tx.keepAnswer('gone', 'h', { status: 200, body: {} }, new Date()); throw new Error('no'); })).rejects.toThrow('no');
      expect(await store.write((tx) => tx.answer('gone'))).toBeNull();
    });
  });

  describe('MUT-2740: a purchase paid with 18%, and the tax off before it was finished', () => {
    it.each([['its rule kept with it', false], ['written by api 0.44.7, with none', true]])('%s: finished as it was paid, and nothing is stuck', async (_, old) => {
      await empty();
      last = harness('2027-03-10', { store, newOrg: randomUUID });
      const h = last, { uid } = await h.adapter.seedPerson(), orgId = randomUUID();
      const { body } = await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'A', currency: 'ILS', billTo: { legalName: 'A', email: 'a@example.test', address: { country: 'IL' } } } });
      const accountId = (body as { id: string }).id;
      await h.engine.saveCard(accountId, CARD);
      await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
      const buy = (line: string, key: string) => h.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid, key, body: {} });
      h.collector.failAfter = new Error('lost');
      expect((await buy('makhzan.plus', 'k1')).status).toBe(503);
      h.collector.failAfter = null;
      if (old) await prisma.$executeRaw`UPDATE "suite_payments" SET "command" = "command" - 'vat'`;
      h.options.rules.vat = {};
      expect((await buy('makhzan.plus', 'k1')).status).toBe(200);
      const [charge] = await prisma.suiteCharge.findMany({ where: { orgId } });
      expect(charge).toMatchObject({ status: 'paid', totalMinor: h.collector.bills[0]!.totalMinor });
      expect(charge!.taxMinor).toBeGreaterThan(0);
      expect((await buy('makhzan.pro', 'k2')).status).toBe(200);
      expect(h.collector.bills.map((b) => b.taxMinor > 0)).toEqual([true, false]);
    });
  });

  describe('MUT-2748: a held payment settled by the operator', () => {
    it('is listed, settled once and in the audit log; with no organization to log it on, nothing is written', async () => {
      await empty();
      last = harness('2027-03-10', { store, newOrg: randomUUID });
      const { engine } = last, at = new Date('2027-03-10T10:00:00Z'), orgId = randomUUID();
      await prisma.suiteAccount.create({ data: { id: 'acc_held', name: 'Held', billTo: {}, currency: 'ILS', ownerUid: 'u' } });
      const payment = (id: string, orgIds: string[]) => ({ id, kind: 'step' as const, accountId: 'acc_held', orgIds, documentId: null, command: null, billTo: null, currency: 'ILS', lines: [], taxMinor: 0, totalMinor: 100, carriedMinor: 0, status: 'held' as const, stripeInvoiceId: null, createdAt: at, finishedAt: at });
      await prisma.organization.create({ data: { id: orgId, name: 'Held', slug: `held-${orgId}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } });
      await store.write(async (tx) => { for (const p of [payment('pay_a', [orgId]), payment('pay_b', [orgId]), payment('pay_c', [randomUUID()])]) await tx.putPayment(p); });
      const note = { reason: 'seen in Stripe', facts: { totalMinor: 100 } };
      await engine.closeHeld('pay_a', note);
      await engine.retryHeld('pay_b', { stripeInvoiceId: 'in_1', owed: { from: 0, to: 30 } }, note);
      await expect(engine.closeHeld('pay_a', note)).rejects.toThrow('not held');
      await expect(engine.retryHeld('pay_b', { stripeInvoiceId: 'in_1' }, note)).rejects.toThrow('not held');
      await expect(engine.closeHeld('pay_c', note)).rejects.toThrow('audit log');
      expect((await store.heldPayments()).map((p) => p.id)).toEqual(['pay_b', 'pay_c']);
      expect(await store.payment('pay_a')).toMatchObject({ status: 'declined' });
      expect(await store.payment('pay_b')).toMatchObject({ status: 'pending', stripeInvoiceId: 'in_1', finishedAt: null });
      expect(await prisma.suiteAccount.findUnique({ where: { id: 'acc_held' } })).toMatchObject({ carriedMinor: 30 });
      const log = await prisma.auditEvent.findMany({ where: { organizationId: orgId }, orderBy: { action: 'asc' } });
      expect(log.map((e) => [e.action, e.entityId, e.metadata])).toEqual([['billing.payment_closed', 'pay_a', { totalMinor: 100, reason: 'seen in Stripe' }], ['billing.payment_retried', 'pay_b', { totalMinor: 100, reason: 'seen in Stripe' }]]);
      await prisma.auditEvent.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } });
    });
  });

  describe('what the 0.7.0 engine wrote', () => {
    it('is read as it is: the same bill, no event, nothing charged again', async () => {
      await empty();
      last = harness('2027-03-10', { store, newOrg: randomUUID });
      const h = last, { uid } = await h.adapter.seedPerson(), orgId = randomUUID();
      const { body } = await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'A', currency: 'ILS', billTo: { legalName: 'A', email: 'a@example.test', address: { country: 'IL' } } } });
      const accountId = (body as { id: string }).id;
      await h.engine.saveCard(accountId, CARD);
      await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
      expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/makhzan.plus`, { uid, body: {} })).status).toBe(200);
      const bill = async () => (await h.call('GET', `/engine/v1/orgs/${orgId}/subscription`)).body;
      const before = [await bill(), await h.engine.entitlements(orgId), await prisma.suiteEvent.count()];
      // The fields that version didn't have.
      await prisma.$executeRaw`UPDATE "suite_orgs" SET "state" = "state" - 'planGrants' - 'planned' - 'fees' WHERE "orgId" = ${orgId}::uuid`;
      const row = await prisma.suiteOrg.findUniqueOrThrow({ where: { orgId } });
      expect(row.state).not.toHaveProperty('planGrants');
      await h.engine.job();
      expect([await bill(), await h.engine.entitlements(orgId), await prisma.suiteEvent.count()]).toEqual(before);
      expect(await prisma.suiteOrg.findUniqueOrThrow({ where: { orgId } })).toEqual(row);
      expect(h.collector.bills).toHaveLength(1);
    });
  });

  describe('BAR-219: who a bill is made out to', () => {
    it('a firm’s client, and the firm’s change of country, are read from rows; what an older server wrote is read at the account’s address', async () => {
      await empty();
      last = harness('2027-03-02', { store, newOrg: randomUUID });
      const h = last, { uid } = await h.adapter.seedPerson(), firm = randomUUID(), client = randomUUID();
      const { body } = await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'A', currency: 'ILS', billTo: { legalName: 'Office', email: 'a@example.test', address: { country: 'IL' } } } });
      const accountId = (body as { id: string }).id;
      await h.engine.saveCard(accountId, CARD);
      const party = (legalName: string, country = 'IL') => ({ legalName, address: { country } });
      expect((await h.call('POST', `/engine/v1/orgs/${firm}`, { uid, body: { soldTo: party('Firm'), accountId } })).status).toBe(201);
      expect((await h.call('POST', `/engine/v1/orgs/${client}`, { uid, body: { soldTo: party('Client'), accountId, group: firm } })).status).toBe(201);
      expect((await h.call('PUT', `/engine/v1/orgs/${client}/lines/makhzan.plus`, { uid, body: {} })).status).toBeLessThan(300);
      expect((await h.call('PUT', `/engine/v1/orgs/${firm}/sold-to`, { body: { soldTo: party('Firm', 'JO') } })).status).toBe(200);
      // The client is billed as it was until April, though only the firm was written to.
      expect((await prisma.suiteOrg.findUniqueOrThrow({ where: { orgId: client } })).state).toMatchObject({ billed: { [`${accountId}|2027-03`]: { to: party('Firm'), of: firm } } });
      await h.adapter.advanceTo('2027-04-05');
      expect(h.collector.bills.map((b) => [b.billTo.legalName, b.billTo.address.country])).toEqual([['Firm', 'IL'], ['Firm', 'JO']]);
      expect(await prisma.suitePayment.count({ where: { billTo: { not: Prisma.DbNull } } })).toBe(0);
      await prisma.$executeRaw`UPDATE "suite_documents" SET "billTo" = NULL, "provider" = NULL, "seller" = NULL, "issuedBy" = NULL`;
      const invoices = (await h.call('GET', `/engine/v1/accounts/${accountId}/invoices`, { uid })).body as { items: unknown[] };
      expect(invoices.items).toHaveLength(2);
      for (const i of invoices.items) expect(i).toMatchObject({ billTo: party('Office'), provider: 'stripe', seller: 'Barmajiyat Ltd' });
      expect((await prisma.suiteEvent.findMany({ where: { orgId: firm, type: 'jurisdiction.changed' }, orderBy: { version: 'asc' } })).map((e) => e.version)).toEqual([1, 2]);
    });
  });

  describe('BAR-219: a firm’s details while a payment in its name waits', () => {
    it('the payment is finished first, though its account isn’t linked to either yet', async () => {
      await empty();
      last = harness('2027-03-02', { store, newOrg: randomUUID });
      const h = last, { uid } = await h.adapter.seedPerson(), firm = randomUUID(), client = randomUUID();
      const party = (legalName: string) => ({ legalName, address: { country: 'IL' } });
      const account = async (name: string) => {
        const { body } = await h.call('POST', '/engine/v1/accounts', { uid, body: { name, currency: 'ILS', billTo: { ...party(name), email: 'a@example.test' } } });
        const { id } = body as { id: string };
        await h.engine.saveCard(id, CARD);
        return id;
      };
      const a = await account('A'), b = await account('B');
      await h.call('POST', `/engine/v1/orgs/${firm}`, { uid, body: { soldTo: party('Firm'), accountId: a } });
      await h.call('POST', `/engine/v1/orgs/${client}`, { uid, body: { soldTo: party('Client'), accountId: a } });
      await h.call('PUT', `/engine/v1/orgs/${client}/lines/makhzan.plus`, { uid, body: {} });
      await h.adapter.setCard(a, 'declines');
      await h.adapter.advanceTo('2027-04-05');
      // B takes what is open, in the firm's name, and the answer is lost.
      h.collector.failAfter = new Error('lost');
      expect((await h.engine.write({ op: 'setPayer', args: [client, uid, { accountId: b, group: firm }], orgId: client, accountId: b, person: { uid }, key: 'move', request: {} }).catch((e: Error) => e.constructor.name))).toBe('EngineBusy');
      h.collector.failAfter = null;
      await h.engine.write({ op: 'setSoldTo', args: [firm, party('Firm renamed')], orgId: firm, person: { uid }, key: 'rename', request: {} });
      const paid = await prisma.suiteDocument.findFirstOrThrow({ where: { accountId: b } });
      expect([paid.status, paid.billTo, paid.billToOf]).toEqual(['paid', party('Firm'), firm]);
      expect(h.collector.bills.at(-1)!.billTo.legalName).toBe('Firm');
      expect(await prisma.suitePayment.count({ where: { status: { in: ['pending', 'held'] } } })).toBe(0);
      // A's refused bill is void now, and still says whose it was: closing the client's profile clears it too.
      const voided = await prisma.suiteDocument.findFirstOrThrow({ where: { accountId: a, status: 'void' } });
      expect([voided.billTo, voided.billToOf]).toEqual([party('Client'), client]);
    });
  });

  describe('MUT-2827: what a bill too small to charge left owing', () => {
    it('is kept on the account, asked with the next bill and written on it', async () => {
      await empty();
      last = harness('2027-03-31', { store, newOrg: randomUUID, vat: {} });
      const h = last, { uid } = await h.adapter.seedPerson(), orgId = randomUUID();
      h.collector.minimum = 500;
      const { body } = await h.call('POST', '/engine/v1/accounts', { uid, body: { name: 'A', currency: 'ILS', billTo: { legalName: 'A', email: 'a@example.test', address: { country: 'IL' } } } });
      const accountId = (body as { id: string }).id;
      await h.engine.saveCard(accountId, CARD);
      await h.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid, body: { accountId } });
      expect((await h.call('PUT', `/engine/v1/orgs/${orgId}/lines/makhzan.basic`, { uid, body: {} })).status).toBeLessThan(300);
      const owed = async () => (await prisma.suiteAccount.findUniqueOrThrow({ where: { id: accountId } })).carriedMinor;
      const left = await owed();
      expect(left).toBe(h.collector.owed.get(`cus_${accountId}`));
      expect(left).toBeGreaterThan(0);
      await h.adapter.advanceTo('2027-04-05');
      const document = await prisma.suiteDocument.findFirstOrThrow({ where: { accountId, period: '2027-04' } });
      expect(document.carriedMinor).toBe(left);
      expect(h.collector.charged).toEqual([document.totalMinor + left]);
      expect(await owed()).toBe(0);
      expect((await prisma.suitePayment.findMany({ where: { accountId }, orderBy: { createdAt: 'asc' } })).map((p) => p.carriedMinor)).toEqual([0, left]);
    });
  });

  describe('MTB3A’s own grants, moved', () => {
    const mtb3a = PrismaLedgerStore.connect(url, { billingEngine: true, starterPlan: true });
    afterAll(() => mtb3a.disconnect());
    it('the engine and MTB3A’s gates say the same before, after, once it is over and when it is put back', async () => {
      await empty();
      const at = new Date(), day = (n: number) => new Date(at.getTime() + n * 86_400_000).toISOString().slice(0, 10), name = randomUUID().slice(0, 8);
      const { user } = await mtb3a.users.create({
        email: `pilot-${name}@example.test`, displayName: 'Pilot', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', locale: 'en',
        personal: { name: 'Personal', slug: `pilot-${name}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at,
      });
      const uid = `uid-${name}`;
      const [one, two] = await Promise.all(['a', 'b'].map((x) => prisma.organization.create({ data: { name: x, slug: `${x}-${name}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', ownerUserId: user.id } })));
      const grant = await prisma.entitlementGrant.create({ data: { userId: user.id, tier: 'BUSINESS', reason: 'pilot', grantedBy: 'admin' } });
      last = harness(day(0), { store, newOrg: randomUUID });
      const h = last;
      // The gates read the real clock.
      h.setNow(at);
      Object.assign(h.options.facts, personFacts({ store: mtb3a, catalog: SUITE_CATALOG, idsAfter: async () => [] }));
      const gate = async (o: { id: string }) => { const organization = (await mtb3a.organizations.getById(o.id))!; return (await entitlementsFor(mtb3a, [{ organization, malafatConnected: false }], new Date())).get(o.id)!; };
      const on = async (o: { id: string }) => (await h.engine.entitlements(o.id)).items.length > 0;
      const plan = async () => (await h.call('GET', `/engine/v1/people/${uid}/move-plan`)).body as { check: string; lines: { orgId: string; moved: boolean }[] };
      const move = (until: string) => h.call('POST', `/engine/v1/orgs/${one!.id}/cover/move`, { operator: true, body: { grantRef: grant.id, until } });

      expect(await plan()).toEqual({ uid, check: 'ok', lines: [] });
      expect((await move(day(9))).status).toBe(404);
      await mtb3a.barmajiyatIdentities.link({ uid, userId: user.id, proof: 'PASSWORD', at, audit: [] });
      const before = await plan();
      expect(before.check).toBe('ok');
      expect(before.lines.map((l) => l.orgId)).toEqual(expect.arrayContaining([one!.id, two!.id]));
      expect([await on(one!), (await gate(one!)).source]).toEqual([true, 'OPERATOR']);

      expect(await move(day(9))).toMatchObject({ status: 200, body: { app: 'mtb3a', plan: 'business', until: day(9) } });
      expect((await plan()).lines.find((l) => l.orgId === one!.id)).toMatchObject({ moved: true, until: day(9) });
      expect(await gate(one!)).toMatchObject({ source: 'OPERATOR', tier: 'BUSINESS', until: expect.any(Date) });
      expect((await gate(two!)).until).toBeNull();
      expect([await on(one!), await on(two!)]).toEqual([true, true]);

      // Its last day was yesterday: over for this business alone, in the engine and in MTB3A.
      await prisma.$executeRaw`UPDATE "suite_orgs" SET "state" = jsonb_set("state", '{planGrants,0,until}', to_jsonb(${day(-2)}::text)) WHERE "orgId" = ${one!.id}::uuid`;
      expect([await on(one!), (await gate(one!)).source]).toEqual([false, 'STARTER']);
      expect([await on(two!), (await gate(two!)).source]).toEqual([true, 'OPERATOR']);

      expect((await h.call('POST', `/engine/v1/orgs/${one!.id}/cover/move/undo`, { operator: true, body: { grantRef: grant.id } })).status).toBe(200);
      expect([await on(one!), (await gate(one!)).source]).toEqual([true, 'OPERATOR']);
    });
  });
}
