import { PLAN_LIMITS } from '../billing/plans.js';
import { describe, expect, it } from 'vitest';
import { harness as engineHarness, CARD } from '../billing/engine/__tests__/harness.js';
import { SUITE_CATALOG } from '../billing/engine/catalog.js';
import { personFacts } from '../billing/engine/facts.js';
import { organizationLines } from '../billing/engine/lines.js';
import { MemoryEngineStore } from '../billing/engine/store.js';
import { buildRouteAccessIndex } from '../auth/middleware.js';
import { entitlementsFor } from '../billing/coverage.js';
import { profileOwnerCap } from '../billing/owner-cap.js';
import { OWNERS_CEILING } from '../co-owners.js';
import { LOCKED_OPEN_ENDPOINTS, READ_POSTS } from '../billing/gate.js';
import { MALAFAT_GRANTED_BY } from '../billing/entitlement.js';
import { FakeCheckoutGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { usageStampFor } from '../usage/plan-of.js';
import { accountantHarness, idem, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-2630 / MUT-2634 (wireframe A): every business buys its own line on Barmajiyat billing. A second business can be
 * made and paid for, its line pays for it alone, nobody is charged twice, and it is metered on its own with its packs.
 */
const DAY = '2027-01-10';
const NOW = new Date(`${DAY}T09:00:00Z`);

function setup(options: { engine?: boolean; gate?: boolean } = {}) {
  const store = new MemoryLedgerStore({ starterPlan: true, paidBusinessCaps: true });
  const engineStore = new MemoryEngineStore();
  const engine = engineHarness(DAY, { store: engineStore });
  engine.options.facts.of = async (ids) => new Map(ids.map((id) => [id, { covered: [], granted: [], trialled: ['mtb3a'] }]));
  if (options.engine !== false) {
    store.billingEngine = engineStore;
    store.organizationLines = organizationLines(engineStore, () => h.now());
  }
  const registered: { organizationId: string; uid: string }[] = [];
  const stripe = new FakeStripeGateway(() => NOW);
  const checkoutGateway = new FakeCheckoutGateway();
  const h = accountantHarness({
    billingEngine: { engine: engine.engine, routes: { fetch: () => new Response(null, { status: 404 }) }, cardPageDone: async () => false, job: async () => ({ finished: 0, tried: 0, busy: 0, sent: 0, failed: 0 }) },
    store,
    planCheckout: true,
    planSales: true,
    paymentsOpen: true,
    billingGate: options.gate ?? false,
    // What a switched-off feature answers (404) says nothing about the gate.
    ...(options.gate ? { cheques: true, supplierCredits: true, ownWithdrawals: true, booksCheck: { fx: null } } : {}),
    stripe: { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway },
    registerBusinessTeam: async ({ organizationId, uid }) => {
      registered.push({ organizationId, uid });
      await store.businessTeams.record({ organizationId, source: 'MIRROR', mirroredMemberIds: [uid], at: NOW });
      return true;
    },
  });
  h.setNow(NOW);
  return { ...h, engine, registered, checkoutGateway };
}
type Setup = ReturnType<typeof setup>;

async function owner(h: Setup, linked = true): Promise<Person & { uid: string }> {
  const p = await person(h as AccountantHarness);
  const uid = `uid-${p.userId}`;
  h.engine.people.set(uid, { uid, email: p.email });
  if (linked) await h.store.barmajiyatIdentities.link({ uid, userId: p.userId, proof: 'EMAIL', at: NOW, audit: [] });
  return { ...p, uid };
}
const create = (h: Setup, p: Person, name: string, extra: Record<string, unknown> = {}) =>
  h.app.request('/v1/profiles', json({ name, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', ...extra }, { ...p.auth, ...idem() }));
async function created(h: Setup, p: Person, name: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await create(h, p, name, extra);
  const body = await read(res);
  expect(res.status, JSON.stringify(body)).toBe(201);
  return body.id as string;
}
/** The bill page: a card, this business's payer, and a line. */
async function buy(h: Setup, p: { uid: string; email: string }, orgId: string, line = 'mtb3a.solo', body: Record<string, unknown> = {}) {
  const account = await h.engine.call('POST', '/engine/v1/accounts', { uid: p.uid, body: { name: 'Rana', currency: 'ILS', billTo: { legalName: 'Rana', email: p.email, address: { country: 'IL', city: 'Haifa' } } } });
  const accountId = (account.body as { id: string }).id;
  await h.engine.engine.saveCard(accountId, CARD);
  expect((await h.engine.call('PUT', `/engine/v1/orgs/${orgId}/payer`, { uid: p.uid, body: { accountId } })).status).toBe(200);
  const bought = await h.engine.call('PUT', `/engine/v1/orgs/${orgId}/lines/${line}`, { uid: p.uid, body });
  expect(bought.status, JSON.stringify(bought.body)).toBeLessThan(300);
}
async function entitlements(h: Setup, ids: string[]) {
  const organizations = await Promise.all(ids.map(async (id) => ({ organization: (await h.store.organizations.getById(id))!, malafatConnected: false })));
  const all = await entitlementsFor(h.store, organizations, NOW);
  return ids.map((id) => all.get(id)!);
}
const me = async (h: Setup, p: Person) => read(await h.app.request('/v1/me', { headers: p.auth }));

describe('a second business is paid for on its own line', () => {
  it('is made only when asked for as a paid one; the free business stays open, the new one waits for its line', async () => {
    const h = setup();
    const p = await owner(h);
    const free = await created(h, p, 'Free studio');
    expect((await read(await create(h, p, 'Second'))).error).toMatchObject({ code: 'PLAN_LIMIT', details: { used: 1, cap: 1 } });
    expect((await me(h, p)).limits.businesses).toMatchObject({ owned: 1, cap: 1, plan: 'starter', payPerBusiness: true });

    const paid = await created(h, p, 'Second', { billedSeparately: true });
    expect(h.registered).toContainEqual({ organizationId: paid, uid: p.uid });
    expect(await entitlements(h, [free, paid])).toMatchObject([{ state: 'ACTIVE', source: 'STARTER' }, { state: 'READ_ONLY', planLimit: true }]);
    // One waits at a time: a third isn't made while the second is unpaid.
    expect((await create(h, p, 'Third', { billedSeparately: true })).status).toBe(409);

    await buy(h, p, paid);
    expect(await entitlements(h, [free, paid])).toMatchObject([{ state: 'ACTIVE', source: 'STARTER' }, { state: 'ACTIVE', source: 'ORGANIZATION', tier: 'SOLO' }]);
    expect(h.engine.collector.bills).toHaveLength(1);
    // The paid one no longer counts, so the next can be made and paid for.
    expect((await me(h, p)).limits.businesses).toMatchObject({ owned: 1, cap: 1, plan: 'starter', payPerBusiness: true });
    await created(h, p, 'Third', { billedSeparately: true });
  });

  it('the first business bought leaves the person on Starter: a second one stays free to make', async () => {
    const h = setup();
    const p = await owner(h);
    const first = await created(h, p, 'Studio');
    await buy(h, p, first);
    const second = await created(h, p, 'Another');
    expect(await entitlements(h, [first, second])).toMatchObject([{ source: 'ORGANIZATION', tier: 'SOLO' }, { state: 'ACTIVE', source: 'STARTER' }]);
  });

  it('a plan for the whole person isn’t sold beside it', async () => {
    const h = setup();
    const p = await owner(h);
    await created(h, p, 'Studio', {});
    h.registered.length = 0;
    const paid = await created(h, p, 'Second', { billedSeparately: true });
    await buy(h, p, paid);
    const res = await h.app.request('/v1/billing/checkout-session', json({ plan: 'solo', interval: 'month', country: 'IL', buyer: 'person', returnPath: '/' }, p.auth));
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'BILLED_PER_BUSINESS' });
  });

  const checkout = (h: Setup, p: Person, body: Record<string, unknown>) =>
    h.app.request('/v1/billing/checkout-session', json({ interval: 'month', country: 'IL', buyer: 'person', returnPath: '/', address: { country: 'IL', line1: '1 Test St', city: 'Haifa', postalCode: '3100000' }, ...body }, p.auth));

  it.each([
    ['nobody without a Barmajiyat account', false, true, 'CONNECT_BARMAJIYAT_FIRST'],
    ['nobody without a business', true, false, 'BUSINESS_FIRST'],
    ['nobody with a business', true, true, 'BILLED_PER_BUSINESS'],
  ] as const)('a plan for the whole person is sold to %s', async (_, linked, business, reason) => {
    const h = setup();
    const p = await owner(h, linked);
    if (business) await created(h, p, 'Studio');
    for (const body of [{ plan: 'solo' }, { plan: 'business' }, { plan: 'firm' }, {}]) {
      const res = await checkout(h, p, body);
      expect(res.status).toBe(409);
      expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason } });
    }
    expect(h.checkoutGateway.checkoutSessions).toHaveLength(0);
    expect(await read(await h.app.request('/v1/billing', { headers: p.auth }))).toMatchObject({ planRefusal: reason });
  });

  it('with the engine off Pro is still sold to the person', async () => {
    const h = setup({ engine: false });
    const p = await owner(h, false);
    await created(h, p, 'Studio');
    expect((await read(await checkout(h, p, { plan: 'solo' }))).error?.details?.reason).not.toMatch(/FIRST|BUSINESS/);
    expect(await read(await h.app.request('/v1/billing', { headers: p.auth }))).not.toHaveProperty('planRefusal');
  });

  it.each([['the billing engine off', { engine: false }, true], ['no Barmajiyat account', {}, false]] as const)('with %s nothing changes', async (_, options, linked) => {
    const h = setup(options);
    const p = await owner(h, linked);
    await created(h, p, 'Free studio');
    expect((await create(h, p, 'Second', { billedSeparately: true })).status).toBe(409);
    expect((await me(h, p)).limits.businesses).not.toHaveProperty('payPerBusiness');
  });
});

describe('past a pilot’s or a plan’s count (MUT-2855)', () => {
  /** A Business pilot (three businesses) on the owner, and the engine reading MTB3A's own facts. */
  async function pilot(businesses = 3) {
    const h = setup();
    const p = await owner(h);
    const give = (o: { userId: string | null; organizationId: string | null; tier?: 'BUSINESS' | 'SOLO'; expiresAt?: Date }) =>
      h.store.billing.createGrant({ id: crypto.randomUUID(), tier: 'BUSINESS', reason: 'pilot', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [], ...o });
    await give({ userId: p.userId, organizationId: null });
    h.engine.options.facts.of = personFacts({ store: h.store, catalog: SUITE_CATALOG, idsAfter: async () => [] }).of;
    const ids: string[] = [];
    for (let i = 0; i < businesses; i++) ids.push(await created(h, p, `Business ${i + 1}`));
    const states = async (...of: string[]) => (await entitlements(h, of)).map((e) => (e.unpaid ? 'waits' : e.state));
    return { h, p, ids, give, states };
  }
  const extra = (h: Setup, p: Person) => created(h, p, 'Extra', { billedSeparately: true });

  it('one more is made to be bought: it waits, the others stay open, and it opens when it is bought', async () => {
    const { h, p, ids, states } = await pilot();
    expect((await create(h, p, 'Extra')).status).toBe(409);
    expect((await me(h, p)).limits.businesses).toMatchObject({ owned: 3, cap: 3, plan: 'business', payPerBusiness: true });
    const id = await extra(h, p);
    expect(await states(...ids, id)).toEqual(['ACTIVE', 'ACTIVE', 'ACTIVE', 'waits']);
    const view = await me(h, p);
    expect(view.profiles.find((x: { id: string }) => x.id === id).billing).toMatchObject({ state: 'READ_ONLY', onBill: true });
    expect(view.limits.businesses).toMatchObject({ owned: 4, cap: 3 });
    expect((await read(await h.app.request('/v1/billing/businesses', { headers: p.auth }))).items.find((b: { profileId: string }) => b.profileId === id)).toMatchObject({ readOnly: true, plan: 'starter', billPage: true });
    // One waits at a time.
    expect(view.limits.businesses).not.toHaveProperty('payPerBusiness');
    expect((await create(h, p, 'Another', { billedSeparately: true })).status).toBe(409);

    await buy(h, p, id);
    expect(h.engine.collector.bills).toHaveLength(1);
    // What was bought is what it has, with its own meters, though the pilot gives more.
    expect((await entitlements(h, [id]))[0]).toMatchObject({ state: 'ACTIVE', source: 'ORGANIZATION', tier: 'SOLO' });
    expect(await usageStampFor(h.store, { organization: (await h.store.organizations.getById(id))!, principal: { kind: 'job' }, actorUserId: null }, NOW)).toMatchObject({ subjectKey: `org:${id}`, plan: 'solo' });
    expect((await me(h, p)).limits.businesses).toMatchObject({ owned: 3, cap: 3, payPerBusiness: true });
  });

  it('the plan can’t be bought for a business the pilot already covers', async () => {
    const { h, p, ids } = await pilot();
    await expect(buy(h, p, ids[0]!)).rejects.toThrow();
  });

  it('when its line ends it waits again, and nobody else’s business does', async () => {
    const { h, p, ids, states } = await pilot();
    const id = await extra(h, p);
    h.store.organizationLines = async (of) => (of.includes(id) ? [{ organizationId: id, tier: 'SOLO', until: null }] : []);
    expect(await states(...ids, id)).toEqual(['ACTIVE', 'ACTIVE', 'ACTIVE', 'ACTIVE']);
    h.store.organizationLines = async () => [];
    expect(await states(...ids, id)).toEqual(['ACTIVE', 'ACTIVE', 'ACTIVE', 'waits']);
    h.store.organizationLines = async (of) => (of.includes(id) ? [{ organizationId: id, tier: 'SOLO', until: null, unpaid: true }] : []);
    expect(await states(...ids, id)).toEqual(['ACTIVE', 'ACTIVE', 'ACTIVE', 'waits']);
  });

  it('bought while it waited, it is billed once a month also after its owner is under the count, and follows the count when it ends', async () => {
    const { h, p, ids } = await pilot();
    const id = await extra(h, p);
    await buy(h, p, id);
    // The owner is under the count until 20 March.
    withLine(h, ids[0]!, new Date('2027-03-20T00:00:00Z'));
    const to = async (d: string) => {
      await h.engine.adapter.advanceTo(d);
      await h.engine.engine.job();
      h.setNow(new Date(`${d}T09:00:00Z`));
    };
    const state = async (d: string) => (await entitlementsFor(h.store, (await h.store.organizations.getByIds([id])).map((organization) => ({ organization, malafatConnected: false })), new Date(`${d}T09:00:00Z`))).get(id);
    await to('2027-02-20');
    expect(h.engine.collector.bills).toHaveLength(2);
    expect(await state('2027-02-20')).toMatchObject({ state: 'ACTIVE', source: 'ORGANIZATION', tier: 'SOLO' });
    expect((await h.engine.call('DELETE', `/engine/v1/orgs/${id}/lines/mtb3a.solo`, { uid: p.uid })).status).toBeLessThan(300);
    await to('2027-03-15');
    expect(h.engine.collector.bills).toHaveLength(2);
    expect(await state('2027-03-15')).toMatchObject({ state: 'ACTIVE', source: 'OPERATOR' });
    h.setNow(new Date('2027-03-25T09:00:00Z'));
    expect(await state('2027-03-25')).toMatchObject({ state: 'READ_ONLY', unpaid: true });
  });

  it('the engine is told nothing of the owner’s for it, waiting or bought; a grant on the business itself stays', async () => {
    const { h, p, ids, give } = await pilot();
    const id = await extra(h, p);
    const facts = async (of: string) => (await h.engine.options.facts.of([of], NOW)).get(of)!;
    expect((await facts(ids[1]!)).given).toMatchObject([{ plan: 'business' }]);
    expect(await facts(id)).toMatchObject({ covered: [], granted: [], given: [] });
    await buy(h, p, id);
    withLine(h, ids[0]!);
    // Under the count now, and its line runs: nothing of the owner's to move to it or to stop its bill.
    expect(await facts(id)).toMatchObject({ covered: [], granted: [], given: [] });
    await give({ userId: null, organizationId: id, tier: 'SOLO' });
    expect((await facts(id)).given).toMatchObject([{ plan: 'solo' }]);
  });

  it('a plan given to it, or Malafat’s cover, keeps it open', async () => {
    const given = await pilot();
    const id = await extra(given.h, given.p);
    await given.give({ userId: null, organizationId: id, tier: 'SOLO' });
    expect(await given.states(id)).toEqual(['ACTIVE']);

    const { h, p } = await pilot();
    const firm = await extra(h, p);
    await h.store.integrations.connect({ organizationId: firm, provider: 'MALAFAT', externalTenantId: 't', displayName: 'Firm', connectedByApiKeyId: null, at: NOW });
    const verdict = async () => (await entitlementsFor(h.store, [{ organization: (await h.store.organizations.getById(firm))!, malafatConnected: true }], NOW)).get(firm);
    expect(await verdict()).toMatchObject({ state: 'ACTIVE', source: 'MALAFAT' });
    // MALAFAT_PAYS: only while Malafat's grant runs.
    h.store.setMalafatPays(true);
    expect(await verdict()).toMatchObject({ state: 'READ_ONLY', unpaid: true });
    await h.store.billing.createGrant({ id: crypto.randomUUID(), userId: null, organizationId: firm, tier: 'FIRM', reason: 'test', expiresAt: null, grantedBy: MALAFAT_GRANTED_BY, at: NOW, audit: [] });
    expect(await verdict()).toMatchObject({ state: 'ACTIVE', source: 'MALAFAT' });
  });

  it.each([
    ['ends after the gift', new Date('2027-04-01T00:00:00Z')],
    ['has no end', null],
  ])('MUT-2858: open by a gift of its own past a pilot that %s, its plan is bought ahead and starts when the gift ends', async (_, expiresAt) => {
    const h = setup();
    const p = await owner(h);
    await h.store.billing.createGrant({ id: crypto.randomUUID(), userId: p.userId, organizationId: null, tier: 'SOLO', reason: 'pilot', expiresAt, grantedBy: 'admin', at: NOW, audit: [] });
    h.engine.options.facts.of = personFacts({ store: h.store, catalog: SUITE_CATALOG, idsAfter: async () => [] }).of;
    const first = await created(h, p, 'Studio');
    const id = await extra(h, p);
    const given = await h.engine.call('POST', `/engine/v1/orgs/${id}/gift`, { operator: true, body: { app: 'mtb3a', plan: 'solo', until: '2027-01-31', reason: 'gift', by: 'op' } });
    expect(given.status, JSON.stringify(given.body)).toBeLessThan(300);
    const facts = async (of: string) => (await h.engine.options.facts.of([of], NOW)).get(of)!;
    expect((await facts(id)).given).toEqual([]);
    // One within the count keeps its owner's cover.
    expect((await facts(first)).given).toHaveLength(1);
    expect((await entitlements(h, [id]))[0]).toMatchObject({ state: 'ACTIVE', source: 'OPERATOR' });

    await buy(h, p, id);
    expect(h.engine.collector.bills).toHaveLength(0);
    await h.engine.adapter.advanceTo('2027-02-01');
    await h.engine.engine.job();
    expect(h.engine.collector.bills).toHaveLength(1);
    h.setNow(new Date('2027-02-01T09:00:00Z'));
    const organization = (await h.store.organizations.getById(id))!;
    expect((await entitlementsFor(h.store, [{ organization, malafatConnected: false }], new Date('2027-02-01T09:00:00Z'))).get(id)).toMatchObject({ state: 'ACTIVE', source: 'ORGANIZATION', tier: 'SOLO' });
  });

  /** A line of its own takes a business out of its owner's count; given here, since the bill page sells none beside a pilot. */
  const withLine = (h: Setup, id: string, until: Date | null = null) => {
    const before = h.store.organizationLines!;
    h.store.organizationLines = async (of) => [...(await before(of)), ...(of.includes(id) && (until === null || h.now() < until) ? [{ organizationId: id, tier: 'SOLO' as const, until }] : [])];
  };

  it('opens under the owner’s own plan once another business leaves the count', async () => {
    const { h, p, ids, states } = await pilot();
    const id = await extra(h, p);
    withLine(h, ids[0]!);
    expect(await states(...ids, id)).toEqual(['ACTIVE', 'ACTIVE', 'ACTIVE', 'ACTIVE']);
  });

  it('a grant of their own takes the others out of no count: it still waits, and no more are made', async () => {
    const { h, p, ids, give, states } = await pilot();
    const id = await extra(h, p);
    for (const organizationId of ids) await give({ userId: null, organizationId });
    expect(await states(...ids, id)).toEqual(['ACTIVE', 'ACTIVE', 'ACTIVE', 'waits']);
    expect((await create(h, p, 'Another', { billedSeparately: true })).status).toBe(409);
  });

  it('businesses a person already had are never locked, past the count too, and one more can still be bought', async () => {
    const { h, p, ids, states } = await pilot();
    // Carried over, as before the count was enforced.
    for (const name of ['Fourth', 'Fifth']) ids.push(await created(h, p, name, { carriedOver: true }));
    expect(await states(...ids)).toEqual(ids.map(() => 'ACTIVE'));
    const id = await extra(h, p);
    expect(await states(...ids, id)).toEqual([...ids.map(() => 'ACTIVE'), 'waits']);
  });

  it('asked about alone it gets the same answer', async () => {
    const { h, p, states } = await pilot();
    const id = await extra(h, p);
    expect(await states(id)).toEqual(['waits']);
  });

  it('when the pilot ends, a single business stays open on Starter without a choice', async () => {
    const h = setup();
    const p = await owner(h);
    const grantId = crypto.randomUUID();
    await h.store.billing.createGrant({ id: grantId, userId: p.userId, organizationId: null, tier: 'SOLO', reason: 'pilot', expiresAt: new Date('2027-02-01T00:00:00Z'), grantedBy: 'admin', at: NOW, audit: [] });
    const first = await created(h, p, 'Studio');
    const id = await extra(h, p);
    const organizations = await h.store.organizations.getByIds([first, id]);
    const later = await entitlementsFor(h.store, organizations.map((organization) => ({ organization, malafatConnected: false })), new Date('2027-03-01T00:00:00Z'));
    expect([later.get(first), later.get(id)]).toMatchObject([{ state: 'ACTIVE', source: 'STARTER' }, { state: 'READ_ONLY', planLimit: true }]);
  });

  it('nothing is sold while payments are closed to this person: no Barmajiyat account, no extra business', async () => {
    const h = setup();
    const p = await owner(h, false);
    await h.store.billing.createGrant({ id: crypto.randomUUID(), userId: p.userId, organizationId: null, tier: 'SOLO', reason: 'pilot', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
    await created(h, p, 'Studio');
    expect((await create(h, p, 'Extra', { billedSeparately: true })).status).toBe(409);
  });
});

describe('a business with its own line is metered on its own', () => {
  it('counts under its own key against its plan’s limits, and its packs add to them', async () => {
    const h = setup();
    const p = await owner(h);
    const free = await created(h, p, 'Free studio');
    const paid = await created(h, p, 'Second', { billedSeparately: true });
    await buy(h, p, paid);
    const stamp = async (id: string) => usageStampFor(h.store, { organization: (await h.store.organizations.getById(id))!, principal: { kind: 'job' }, actorUserId: null }, NOW);
    expect(await stamp(free)).toMatchObject({ subjectKey: `user:${p.userId}`, plan: 'starter' });
    const before = await stamp(paid);
    expect(before).toMatchObject({ subjectKey: `org:${paid}`, plan: 'solo' });
    for (const [line, body] of [['mtb3a.pack_documents', {}], ['mtb3a.pack_receipts', {}]] as const)
      expect((await h.engine.call('PUT', `/engine/v1/orgs/${paid}/lines/${line}`, { uid: p.uid, body })).status).toBeLessThan(300);
    const base = before.limits!.solo, after = (await stamp(paid)).limits!.solo;
    expect(after).toMatchObject({
      documentsPerMonth: base.documentsPerMonth + 250,
      scansPerMonth: base.scansPerMonth + 500,
      aiReadsPerMonth: base.aiReadsPerMonth + 250,
      aiReadsPerWeek: base.aiReadsPerWeek + 250,
    });
    // Pro's own row is the business's alone: the person-wide one is as it was.
    expect(base).toMatchObject({ documentsPerMonth: 100, scansPerMonth: 200 });
    expect((await stamp(free)).limits!.solo).toEqual(PLAN_LIMITS.solo);
  });
});

describe('how many owners each business may have', () => {
  it('a business paid on its own line lifts only its own number', async () => {
    const h = setup();
    const p = await owner(h);
    const free = await created(h, p, 'Free studio');
    const paid = await created(h, p, 'Second', { billedSeparately: true });
    await buy(h, p, paid);
    const shown = new Map((await me(h, p)).profiles.map((x: { id: string; ownerLimit: number }) => [x.id, x.ownerLimit]));
    for (const id of [free, paid]) expect(shown.get(id)).toBe((await profileOwnerCap(h.store, { id }, p.userId, NOW)).cap);
    expect([shown.get(free), shown.get(paid)]).toEqual([1, OWNERS_CEILING]);
  });
});

describe('a business connected to Malafat, with MALAFAT_PAYS on (MUT-2812)', () => {
  const connect = (h: Setup, organizationId: string) => h.store.integrations.connect({ organizationId, provider: 'MALAFAT', externalTenantId: `t-${organizationId}`, displayName: 'Firm', connectedByApiKeyId: null, at: NOW });
  const verdict = async (h: Setup, organizationId: string) => (await entitlementsFor(h.store, [{ organization: (await h.store.organizations.getById(organizationId))!, malafatConnected: true }], NOW)).get(organizationId)!;
  const stamp = async (h: Setup, organizationId: string, principal: Parameters<typeof usageStampFor>[1]['principal']) => usageStampFor(h.store, { organization: (await h.store.organizations.getById(organizationId))!, principal, actorUserId: null }, NOW);
  const DELEGATED = { kind: 'session', sessionKind: null, delegated: true } as const;

  it('buys Pro and a pack on the bill, is charged once for each, and is metered by them', async () => {
    const h = setup();
    h.store.setMalafatPays(true);
    const p = await owner(h);
    const firm = await created(h, p, 'Firm');
    await connect(h, firm);
    expect(await verdict(h, firm)).toMatchObject({ source: 'STARTER' });
    await buy(h, p, firm);
    expect(h.engine.collector.bills).toHaveLength(1);
    expect((await h.engine.call('PUT', `/engine/v1/orgs/${firm}/lines/mtb3a.pack_documents`, { uid: p.uid, body: {} })).status).toBeLessThan(300);
    expect(h.engine.collector.bills).toHaveLength(2);
    expect(await verdict(h, firm)).toMatchObject({ state: 'ACTIVE', source: 'ORGANIZATION', tier: 'SOLO' });
    // Its people in Malafat have the plan's limits; Malafat's own sync is never refused.
    expect(await stamp(h, firm, DELEGATED)).toMatchObject({ plan: 'solo', subjectKey: `org:${firm}`, limits: { solo: { documentsPerMonth: 350 } } });
    expect(await stamp(h, firm, { kind: 'apiKey' })).toMatchObject({ plan: 'malafat' });
  });

  it('a firm nobody created has its packs too', async () => {
    const h = setup();
    h.store.setMalafatPays(true);
    const firm = (await h.store.organizations.create({ name: 'Firm', slug: 'firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
    await connect(h, firm);
    expect(await verdict(h, firm)).toMatchObject({ state: 'READ_ONLY', source: 'NONE' });
    h.store.organizationLines = async () => [{ organizationId: firm, tier: 'SOLO', until: null, packs: { documentsPerMonth: 250 } }];
    expect(await stamp(h, firm, DELEGATED)).toMatchObject({ plan: 'solo', limits: { solo: { documentsPerMonth: 350 } } });
  });

  it('with its Malafat grant nothing changes: the same answer, limits and seats, and it counts against nobody’s plan', async () => {
    const h = setup();
    const p = await owner(h);
    const firm = await created(h, p, 'Firm');
    await connect(h, firm);
    const read3 = async () => [await verdict(h, firm), await stamp(h, firm, DELEGATED), await stamp(h, firm, { kind: 'job' }), (await me(h, p)).limits.businesses, (await me(h, p)).profiles];
    const before = await read3();
    await h.store.billing.createGrant({ id: crypto.randomUUID(), userId: null, organizationId: firm, tier: 'FIRM', reason: 'test', expiresAt: null, grantedBy: MALAFAT_GRANTED_BY, at: NOW, audit: [] });
    expect(await read3()).toEqual(before);
    h.store.setMalafatPays(true);
    expect(await read3()).toEqual(before);
  });
});

describe('a bill that is not paid (MUT-2813)', () => {
  /**
   * Pro bought on 10 January. Every charge before `declines` is paid, the next one is refused (they are made on the 4th), and it is
   * `day` now. By default February, a whole month, was paid and March was refused: 14 days, so read-only from 18 March.
   */
  async function unpaid({ declines = '2027-02-05', day = '2027-03-18', yearly = false, pack = false, makhzan = false } = {}) {
    const h = setup({ gate: true });
    const p = await owner(h);
    const id = await created(h, p, 'Studio');
    await buy(h, p, id, 'mtb3a.solo', yearly ? { interval: 'year' } : {});
    if (pack) expect((await h.engine.call('PUT', `/engine/v1/orgs/${id}/lines/mtb3a.pack_receipts`, { uid: p.uid, body: { interval: 'month' } })).status).toBeLessThan(300);
    if (makhzan) expect((await h.engine.call('PUT', `/engine/v1/orgs/${id}/lines/makhzan.basic`, { uid: p.uid, body: {} })).status).toBeLessThan(300);
    const [accountId] = Object.keys((await h.engine.store.read({ orgIds: [id] })).accounts);
    const to = async (d: string) => {
      await h.engine.adapter.advanceTo(d);
      await h.engine.engine.job();
      h.setNow(new Date(`${d}T09:00:00Z`));
    };
    const card = async (answer: 'pays' | 'declines') => { await h.engine.adapter.setCard(accountId!, answer); await h.engine.engine.job(); };
    await to(declines);
    await card('declines');
    await to(day);
    return { h, p, id, to, card, pay: () => card('pays') };
  }
  const billing = async (h: Setup, p: Person, id: string) => (await me(h, p)).profiles.find((x: { id: string }) => x.id === id).billing;
  const spend = (h: Setup, p: Person, id: string) => h.app.request('/v1/expenses', json({ amount: '12.00', currency: 'ILS', occurredOn: '2027-01-05', title: 'Paper' }, { ...p.on(id), ...idem() }));

  it('works as before for the 14 days the card is tried, once a whole month was paid for', async () => {
    const { h, p, id, to } = await unpaid({ day: '2027-03-04' });
    for (const day of ['2027-03-04', '2027-03-17']) {
      await to(day);
      expect(await billing(h, p, id), day).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'SOLO' });
      expect((await spend(h, p, id)).status, day).toBe(201);
    }
    await to('2027-03-18');
    expect(await billing(h, p, id)).toMatchObject({ state: 'READ_ONLY', tier: 'SOLO', onBill: true });
    expect((await spend(h, p, id)).status).toBe(402);
  });

  // BAR-348 (Basel, 1 January 2027): the days of the month it was bought in aren't a whole month.
  it('before a whole month was paid for there are no 14 days: it works to the end of the next day', async () => {
    const { h, p, id, to, pay } = await unpaid({ declines: DAY, day: '2027-02-04' });
    for (const day of ['2027-02-04', '2027-02-05']) {
      await to(day);
      expect(await billing(h, p, id), day).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'SOLO' });
      expect((await spend(h, p, id)).status, day).toBe(201);
    }
    await to('2027-02-06');
    expect(await billing(h, p, id)).toMatchObject({ state: 'READ_ONLY', tier: 'SOLO', onBill: true });
    expect((await spend(h, p, id)).status).toBe(402);
    await pay();
    expect(await billing(h, p, id)).toMatchObject({ state: 'ACTIVE', tier: 'SOLO' });
  });

  it('a card refused again makes it read-only at once before a whole month was paid for, and never shortens the 14 days', async () => {
    const first = await unpaid({ declines: DAY, day: '2027-02-04' });
    await first.card('declines');
    expect(await billing(first.h, first.p, first.id)).toMatchObject({ state: 'READ_ONLY', tier: 'SOLO', onBill: true });
    const later = await unpaid({ day: '2027-03-05' });
    await later.card('declines');
    await later.to('2027-03-17');
    expect(await billing(later.h, later.p, later.id)).toMatchObject({ state: 'ACTIVE', tier: 'SOLO' });
    await later.to('2027-03-18');
    expect(await billing(later.h, later.p, later.id)).toMatchObject({ state: 'READ_ONLY', tier: 'SOLO', onBill: true });
  });

  // BAR-371 (Basel, 2 January 2027): yearly bought 10 January, the pack refused on 4 February.
  it('a pack alone beside a plan paid by the year: nothing is read-only, and only what the pack added is gone until it is paid', async () => {
    const { h, p, id, to, pay } = await unpaid({ declines: DAY, day: '2027-02-05', yearly: true, pack: true });
    const scans = async (day: string) => (await usageStampFor(h.store, { organization: (await h.store.organizations.getById(id))!, principal: { kind: 'job' }, actorUserId: null }, new Date(`${day}T09:00:00Z`))).limits!.solo.scansPerMonth;
    expect(await scans('2027-02-05')).toBe(700);
    for (const day of ['2027-02-06', '2027-03-20']) {
      await to(day);
      expect(await billing(h, p, id), day).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'SOLO' });
      expect((await spend(h, p, id)).status, day).toBe(201);
      expect(await scans(day), day).toBe(200);
    }
    await pay();
    expect(await scans('2027-03-20')).toBe(700);
  });
  it('another app unpaid on the same bill: MTB3A, paid by the year, stays open; paid by the month, it is read-only with it', async () => {
    const { h, p, id, to } = await unpaid({ declines: DAY, day: '2027-02-06', yearly: true, makhzan: true });
    for (const day of ['2027-02-06', '2027-03-20']) {
      await to(day);
      expect(await billing(h, p, id), day).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'SOLO' });
      expect((await spend(h, p, id)).status, day).toBe(201);
    }
    const monthly = await unpaid({ declines: DAY, day: '2027-02-06', makhzan: true });
    expect(await billing(monthly.h, monthly.p, monthly.id)).toMatchObject({ state: 'READ_ONLY', tier: 'SOLO', onBill: true });
    expect((await spend(monthly.h, monthly.p, monthly.id)).status).toBe(402);
  });
  it('a pack beside a plan by the month is on its bill: read-only, as before', async () => {
    const { h, p, id } = await unpaid({ declines: DAY, day: '2027-02-06', pack: true });
    expect(await billing(h, p, id)).toMatchObject({ state: 'READ_ONLY', tier: 'SOLO', onBill: true });
    expect((await spend(h, p, id)).status).toBe(402);
  });

  it('is then read-only, never the free plan, and opens as soon as it is paid', async () => {
    const { h, p, id, pay } = await unpaid();
    expect(await billing(h, p, id)).toMatchObject({ state: 'READ_ONLY', source: 'STRIPE', tier: 'SOLO', onBill: true });
    const refused = await spend(h, p, id);
    expect(refused.status).toBe(402);
    const { error } = await read(refused);
    expect(error).toMatchObject({ code: 'SUBSCRIPTION_LAPSED', details: { profileId: id, state: 'READ_ONLY', source: 'STRIPE' } });
    // Everyone in the business can meet it: it says neither that a bill is open nor who pays.
    expect(JSON.stringify(error)).not.toMatch(/bill|paid|pay|subscri(?!PTION_LAPSED)/);
    // The owner has the way to the bill.
    expect((await read(await h.app.request('/v1/billing/businesses', { headers: p.auth }))).items).toMatchObject([{ profileId: id, readOnly: true, plan: 'solo', line: {} }]);
    await pay();
    expect(await billing(h, p, id)).toMatchObject({ state: 'ACTIVE', tier: 'SOLO' });
    expect((await spend(h, p, id)).status).toBe(201);
  });

  it('every write is refused with the one answer; reads and downloads are not', async () => {
    const { h, p, id } = await unpaid();
    const routes = [...buildRouteAccessIndex(h.app.openAPIRegistry.definitions, h.app.routes)].filter(([key, r]) => key.includes(' /v1/') && r.scopes.length > 0 && r.principals.has('session'));
    const answers = new Map<string, string>();
    for (const [key] of routes) {
      const [method, path] = key.split(' ') as [string, string];
      const res = await h.app.request(path.replace(/:[A-Za-z]+/g, '00000000-0000-4000-8000-000000000000'), {
        method, headers: { ...p.on(id), ...idem(), 'content-type': 'application/json', 'if-match': '1' }, ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{}' }),
      });
      answers.set(key, res.status === 402 ? (await read(res)).error.code : `let through (${res.status})`);
    }
    const reads = (key: string) => key.startsWith('GET ') || READ_POSTS.has(key) || LOCKED_OPEN_ENDPOINTS.has(key);
    expect([...answers].filter(([key, a]) => !reads(key) && a !== 'SUBSCRIPTION_LAPSED')).toEqual([]);
    expect([...answers].filter(([key, a]) => reads(key) && !a.startsWith('let through'))).toEqual([]);
    expect([...answers.keys()].filter((key) => !reads(key)).length).toBeGreaterThan(150);
  });

  it('ending the plan while the bill is open leaves it read-only, and the free plan only once it is paid', async () => {
    const { h, p, id, to, pay } = await unpaid();
    expect((await h.engine.call('DELETE', `/engine/v1/orgs/${id}/lines/mtb3a.solo`, { uid: p.uid })).status).toBeLessThan(300);
    await to('2027-05-02');
    expect(await billing(h, p, id)).toMatchObject({ state: 'READ_ONLY', tier: 'SOLO', onBill: true });
    expect((await spend(h, p, id)).status).toBe(402);
    await pay();
    expect(await billing(h, p, id)).toMatchObject({ state: 'ACTIVE', source: 'STARTER' });
  });

  it('what others gave the business, or its owner’s own plan, keeps it open', async () => {
    const { h, p, id } = await unpaid();
    await h.store.billing.createGrant({ id: crypto.randomUUID(), userId: null, organizationId: id, tier: 'SOLO', reason: 'pilot', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
    expect(await billing(h, p, id)).toMatchObject({ state: 'ACTIVE', source: 'OPERATOR' });
  });
});

describe('Billing by business, and its pack switches (wireframe A)', () => {
  const bills = async (h: Setup, p: Person) => read(await h.app.request('/v1/billing/businesses', { headers: p.auth }));
  const packAt = (h: Setup, p: Person, id: string, pack: string, method: string, body?: unknown, suffix = '') =>
    h.app.request(`/v1/billing/businesses/${id}/packs/${pack}${suffix}`, { method, headers: { ...p.auth, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });

  it('shows each business, previews a pack, switches it on in full and off from next month', async () => {
    const h = setup();
    const p = await owner(h);
    const free = await created(h, p, 'Free studio');
    const paid = await created(h, p, 'Second', { billedSeparately: true });
    await buy(h, p, paid);
    expect((await bills(h, p)).items).toMatchObject([
      { profileId: free, plan: 'starter', readOnly: false, packs: [] },
      { profileId: paid, plan: 'solo', billPage: true, line: { interval: 'month', amountMinor: 3900, totalMinor: 4602 }, staffLimit: null, meters: [{ meter: 'documents', limit: 100 }, { meter: 'receipts', limit: 200 }, { meter: 'aiReads', limit: 200 }], packs: [{ pack: 'documents', quantity: 0, priceMinor: 1900, many: false }, { pack: 'receipts', quantity: 0 }] },
    ]);
    expect(await read(await packAt(h, p, paid, 'documents', 'POST', {}, '/preview'))).toMatchObject({ amountMinor: 1900, totalMinor: 2242, currency: 'ILS' });

    const on = await read(await packAt(h, p, paid, 'documents', 'PUT', {}));
    expect(on.packs.find((x: { pack: string }) => x.pack === 'documents')).toMatchObject({ quantity: 1 });
    expect(h.engine.collector.bills.at(-1)!.totalMinor).toBe(2242);
    const off = await read(await packAt(h, p, paid, 'documents', 'DELETE'));
    expect(off.packs.find((x: { pack: string }) => x.pack === 'documents')).toMatchObject({ quantity: 1, endsOn: '2027-01-31' });
    // MUT-2634: no Seat pack is sold.
    expect((await packAt(h, p, paid, 'seat', 'PUT', {})).status).toBe(422);
  });

  it('MUT-2827: the charge it previews has what a small bill left owing, and is what the card is asked for', async () => {
    const h = setup();
    const p = await owner(h);
    const paid = await created(h, p, 'Second', { billedSeparately: true });
    await buy(h, p, paid);
    (h.engine.store as MemoryEngineStore).amend((s) => { for (const [id, a] of Object.entries(s.accounts)) { a.carriedMinor = 39; h.engine.collector.owed.set(`cus_${id}`, 39); } });
    const price = await read(await packAt(h, p, paid, 'documents', 'POST', {}, '/preview'));
    expect(price).toMatchObject({ amountMinor: 1900, totalMinor: 2242 + 39, carriedMinor: 39 });
    const before = h.engine.collector.charged.length;
    const refused = await packAt(h, p, paid, 'documents', 'PUT', { carriedMinor: 38 });
    expect([refused.status, (await read(refused)).error.details.reason, h.engine.collector.charged.length]).toEqual([409, 'PRICE_CHANGED', before]);
    await packAt(h, p, paid, 'documents', 'PUT', { carriedMinor: price.carriedMinor });
    expect(h.engine.collector.charged.at(-1)).toBe(price.totalMinor);
  });

  it('a pack needs the business’s plan, another’s business isn’t found, and with the engine off there is nothing', async () => {
    const h = setup();
    const p = await owner(h);
    const free = await created(h, p, 'Free studio');
    const refused = await packAt(h, p, free, 'documents', 'PUT', {});
    expect(refused.status).toBe(409);
    const other = await owner(h);
    expect((await packAt(h, other, free, 'documents', 'PUT', {})).status).toBe(404);
    const off = setup({ engine: false });
    const q = await owner(off);
    expect((await off.app.request('/v1/billing/businesses', { headers: q.auth })).status).toBe(404);
  });
});
