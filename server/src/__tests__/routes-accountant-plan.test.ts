import { describe, expect, it, vi } from 'vitest';
import { parseBillingCountries } from '../billing/checkout.js';
import { FakeCheckoutGateway, FakePlanGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { buildMe } from '../routes/me.js';
import {
  ADMIN,
  DAY,
  T0,
  acceptInvite,
  accountantHarness,
  businessOf,
  receiptedExpenseOn,
  inviteAccountant,
  inviteTokenFor,
  json,
  person,
  read,
  shared,
  type AccountantHarness,
  type Loose,
  type Person,
} from './helpers/accountants.js';

/**
 * MUT-565 (ADR-251): the Accountant plan through the real app: /v1/me carries `clientBooks`, the plan never covers the
 * accountant's personal profile, Checkout sells it monthly on its own lookup keys. MUT-1724 (ADR-512 §13.2–13.3): no
 * client-books cap at all (ACCOUNTANT_PLAN retired, so the harness's `on: true` config must change nothing), the plan
 * covers the subscriber's own Business profiles, and Checkout sells it at 0 with no card. Plan state is seeded with
 * operator grants and the Stripe mirror. Numbers in the describe names are the plan's tests.
 */
const PLAN_ON = { on: true, freeClients: 3, maxClients: 100 };
const COUNTRIES = parseBillingCountries({ consumerCountries: ['IL', 'GB'], customTaxIdCountries: ['IL', 'JO'] });

function planHarness(options: { on?: boolean; maxClients?: number; checkout?: FakeCheckoutGateway; plan?: FakePlanGateway } = {}) {
  const stripe = new FakeStripeGateway(() => T0);
  return accountantHarness({
    // MUT-314's period download is one more accountant GET; switched on so the door's matrix reaches it.
    periodDownloads: true,
    booksCheck: { fx: null },
    // MUT-1443: cheques are dark-launched (404 while off); switched on so the door answers 402 on them too.
    cheques: true,
    accountantPlan: { ...PLAN_ON, on: options.on ?? true, maxClients: options.maxClients ?? 100 },
    billingCountries: COUNTRIES,
    ...(options.checkout || options.plan
      ? { stripe: { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway: options.checkout ?? new FakeCheckoutGateway(), ...(options.plan ? { planGateway: options.plan } : {}) } }
      : {}),
  });
}

const later = (h: AccountantHarness, ms = 60_000) => h.setNow(new Date(h.now().getTime() + ms));
const me = async (h: AccountantHarness, p: Person) => read(await h.app.request('/v1/me', { headers: p.auth }));

/** A fresh owner's Business profile, shared with `accountant`, a minute after the last. */
async function client(h: AccountantHarness, accountant: Person, name: string): Promise<{ owner: Person; profileId: string }> {
  later(h);
  const owner = await person(h, { displayName: `Owner ${name}` });
  const profileId = await businessOf(h, owner, name);
  await receiptedExpenseOn(h, owner, profileId, `${name} paper`);
  await shared(h, owner, profileId, accountant);
  return { owner, profileId };
}

/** An invite to `accountant` on a fresh profile, not yet accepted; its token. */
async function pendingInvite(h: AccountantHarness, accountant: Person, name = 'Fourth Studio') {
  later(h);
  const owner = await person(h);
  const profileId = await businessOf(h, owner, name);
  expect((await inviteAccountant(h, owner, profileId, accountant.email)).status).toBe(201);
  return { owner, profileId, token: inviteTokenFor(h, accountant.email) };
}

const grantPlan = async (h: AccountantHarness, userId: string, extra: Record<string, unknown> = {}) => {
  const res = await h.app.request('/admin/v1/billing/grants', json({ userId, tier: 'ACCOUNTANT', reason: 'pilot accountant', ...extra }, ADMIN));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
};
const revokePlan = async (h: AccountantHarness, grantId: string) => expect((await h.app.request(`/admin/v1/billing/grants/${grantId}`, { method: 'DELETE', headers: ADMIN })).status).toBe(200);

async function subscribe(h: AccountantHarness, userId: string, tier: 'ACCOUNTANT' | 'FREELANCER', status = 'active', key = tier === 'ACCOUNTANT' ? 'accountant_list_monthly_ils' : 'freelancer_list_monthly_ils') {
  const customer = `cus_${userId.slice(0, 8)}`;
  await h.store.billing.saveAccount({ stripeCustomerId: customer, userId, country: 'IL', currency: 'ILS', at: h.now(), linkAudit: [] });
  await h.store.billing.saveSubscription({
    stripeCustomerId: customer,
    stripeSubscriptionId: `sub_${tier}_${userId.slice(0, 8)}_${status}`,
    tier,
    organizationId: null,
    status,
    currentPeriodEnd: new Date(h.now().getTime() + 20 * DAY),
    cancelAtPeriodEnd: false,
    priceLookupKey: key,
    founderUntil: null,
    stripeUpdatedAt: h.now(),
    at: h.now(),
    audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
  });
  return customer;
}

describe('MUT-1724: client books are never capped (ACCOUNTANT_PLAN retired)', () => {
  it('a 4th and a 5th accept go through with no plan, whatever the retired config says, and nothing reads billing at the door', async () => {
    const h = planHarness();
    const acc = await person(h);
    for (const n of ['One', 'Two', 'Three']) await client(h, acc, n);
    const fourth = await pendingInvite(h, acc, 'Four');
    const fifth = await pendingInvite(h, acc, 'Five');
    expect((await acceptInvite(h, acc, fourth.token)).status).toBe(200);
    const accepted = await acceptInvite(h, acc, fifth.token);
    expect(accepted.status).toBe(200);
    expect(await read(accepted)).toMatchObject({ profileId: fifth.profileId, status: 'active', needsPlan: false });
    const factsFor = vi.spyOn(h.store.billing, 'factsFor');
    expect((await h.app.request('/v1/expenses', { headers: acc.on(fifth.profileId) })).status).toBe(200);
    expect(factsFor).not.toHaveBeenCalled();
  });

  it('a lapsed plan locks nothing: every client book reads 200; a write is still 403', async () => {
    const h = planHarness();
    const acc = await person(h);
    const grantId = await grantPlan(h, acc.userId);
    const clients = [];
    for (const n of ['One', 'Two', 'Three', 'Four']) clients.push(await client(h, acc, n));
    await revokePlan(h, grantId);
    for (const c of clients) {
      expect((await h.app.request('/v1/expenses', { headers: acc.on(c.profileId) })).status).toBe(200);
      expect((await h.app.request('/v1/profile-entries', { headers: acc.on(c.profileId) })).status).toBe(200);
    }
    const write = await h.app.request('/v1/expenses', json({ amount: '1.00', currency: 'ILS', occurredOn: '2026-11-01', title: 'x' }, { ...acc.on(clients[3]!.profileId), 'idempotency-key': crypto.randomUUID() }));
    expect(write.status).toBe(403);
  });

  it('/v1/me and /v1/clients: cap null, all readable, no row needs the plan; the plan state still reported', async () => {
    const h = planHarness();
    const acc = await person(h);
    for (const n of ['One', 'Two', 'Three', 'Four']) await client(h, acc, n);
    const body = await me(h, acc);
    expect(body.clientBooks).toEqual({ count: 4, freeLimit: 3, cap: null, readable: 4, plan: { state: 'NONE', source: null, until: null, cancelAtPeriodEnd: false } });
    expect(body.clients.every((c: Loose) => c.needsPlan === false)).toBe(true);
    const list = (await read(await h.app.request('/v1/clients', { headers: acc.auth }))).items as Loose[];
    expect(list.every((r) => r.needsPlan === false && r.entriesThisMonth === 1)).toBe(true);
  });

  it('/v1/me resolves the plan from its one billing read (no query of its own)', async () => {
    const h = planHarness();
    const acc = await person(h);
    await client(h, acc, 'One');
    const factsFor = vi.spyOn(h.store.billing, 'factsFor');
    await me(h, acc);
    expect(factsFor).toHaveBeenCalledTimes(1);
  });
});

/**
 * MUT-1724 (ADR-512 §13.2, amends ADR-251 d2): the Accountant plan covers the subscriber's own Business profiles with the
 * accountant limits row; never their personal profile.
 */
describe('MUT-1724: the Accountant plan covers the office’s own books', () => {
  it('a Business profile the subscriber owns resolves ACTIVE / STRIPE / ACCOUNTANT; the personal profile is untouched', async () => {
    const h = planHarness({ checkout: new FakeCheckoutGateway().withGaPrices() });
    const acc = await person(h);
    const office = await businessOf(h, acc, 'Hadi Accounting');
    const before = (await me(h, acc)).profiles.find((p: Loose) => p.id === acc.personalId).billing;
    await subscribe(h, acc.userId, 'ACCOUNTANT', 'active', 'accountant_pilot_monthly_ils');
    const after = await me(h, acc);
    expect(after.profiles.find((p: Loose) => p.id === office).billing).toMatchObject({ state: 'ACTIVE', source: 'STRIPE', tier: 'ACCOUNTANT' });
    expect(after.profiles.find((p: Loose) => p.id === acc.personalId).billing).toEqual(before);
    expect(after.clientBooks.plan).toMatchObject({ state: 'ACTIVE', source: 'STRIPE' });
  });

  it('GET /v1/billing reads the office’s limits from the accountant row and names the plan', async () => {
    const h = planHarness({ checkout: new FakeCheckoutGateway().withGaPrices() });
    const acc = await person(h);
    const office = await businessOf(h, acc, 'Hadi Accounting');
    await subscribe(h, acc.userId, 'ACCOUNTANT', 'active', 'accountant_pilot_monthly_ils');
    const billing = await read(await h.app.request('/v1/billing', { headers: acc.on(office) }));
    expect(billing.currentPlan).toBe('accountant');
    expect(billing.subscription).toBeNull();
    expect(billing.usage).toMatchObject({ plan: 'accountant' });
  });

  it('a profile someone else owns is never covered by my Accountant plan (a client book stays on its owner’s plan)', async () => {
    const h = planHarness();
    const acc = await person(h);
    const c = await client(h, acc, 'Cohen Ltd');
    await subscribe(h, acc.userId, 'ACCOUNTANT', 'active', 'accountant_pilot_monthly_ils');
    const ownerView = (await me(h, c.owner)).profiles.find((p: Loose) => p.id === c.profileId).billing;
    expect(ownerView.tier).not.toBe('ACCOUNTANT');
  });
});

describe('2. the plan never reaches the accountant’s personal profile (MUT-565, MUT-1724)', () => {
  it('an ACCOUNTANT subscription or grant leaves the personal profile’s billing and /v1/billing.subscription as they were', async () => {
    const h = planHarness({ checkout: new FakeCheckoutGateway().withGaPrices() });
    const acc = await person(h);
    const before = (await me(h, acc)).profiles.find((p: Loose) => p.id === acc.personalId).billing;
    await subscribe(h, acc.userId, 'ACCOUNTANT');
    await grantPlan(h, acc.userId);
    expect((await me(h, acc)).profiles.find((p: Loose) => p.id === acc.personalId).billing).toEqual(before);
    const billing = await read(await h.app.request('/v1/billing', { headers: acc.auth }));
    expect(billing.subscription).toBeNull();
    expect(billing.accountantPlan).toMatchObject({ state: 'ACTIVE', source: 'OPERATOR', interval: 'month', currency: 'ILS' });
  });

  it('a Freelancer payer may buy the Accountant plan, and an Accountant payer the Freelancer plan', async () => {
    const checkout = new FakeCheckoutGateway().withGaPrices().withAccountantPrices();
    const h = planHarness({ checkout });
    const a = await person(h);
    await subscribe(h, a.userId, 'FREELANCER');
    const body = { interval: 'month', country: 'IL', buyer: 'person', returnPath: '/accountant-invite', plan: 'accountant' };
    expect((await h.app.request('/v1/billing/checkout-session', json(body, a.auth))).status).toBe(200);
    expect((await h.app.request('/v1/billing/checkout-session', json({ ...body, plan: 'freelancer', returnPath: '/' }, a.auth))).status).toBe(409);

    const b = await person(h);
    await subscribe(h, b.userId, 'ACCOUNTANT');
    expect((await h.app.request('/v1/billing/checkout-session', json({ ...body, plan: undefined, returnPath: '/' }, b.auth))).status).toBe(200);
    const again = await h.app.request('/v1/billing/checkout-session', json(body, b.auth));
    expect(again.status).toBe(409);
    expect((await read(again)).error.details.reason).toBe('ALREADY_SUBSCRIBED');
  });
});

describe('7. Checkout for the Accountant plan (MUT-565)', () => {
  const body = (over: Record<string, unknown> = {}) => ({ interval: 'month', country: 'IL', buyer: 'person', returnPath: '/accountant-invite', plan: 'accountant', ...over });

  it('picks the ₪0 pilot lookup key with no card asked (MUT-1724), no trial, no offer; audited with plan; return paths for the invite and client books', async () => {
    const checkout = new FakeCheckoutGateway().withGaPrices().withAccountantPrices();
    const h = planHarness({ checkout });
    const a = await person(h);
    const res = await h.app.request('/v1/billing/checkout-session', json(body(), a.auth));
    expect(res.status).toBe(200);
    const params = checkout.checkoutSessions.at(-1)!;
    expect(params.line_items).toEqual([{ price: 'price_accountant_pilot_monthly_ils', quantity: 1 }]);
    expect(params.payment_method_collection).toBe('if_required');
    expect(params.subscription_data).toEqual({ metadata: { mutaba3a_user_id: a.userId } });
    expect(params.discounts).toBeUndefined();
    expect(params.success_url).toBe('http://localhost/accountant-invite?billing=true&checkout=success');
    const audit = (await h.store.audit.listByOrganization(a.personalId, 50)).find((e) => e.action === 'billing.checkout_started');
    expect(audit?.metadata).toMatchObject({ plan: 'accountant', interval: 'month', currency: 'ILS', offer: null });

    expect((await h.app.request('/v1/billing/checkout-session', json(body({ returnPath: `/client-books/${a.personalId}`, country: 'GB' }), a.auth))).status).toBe(200);
    expect(checkout.checkoutSessions.at(-1)!.line_items).toEqual([{ price: 'price_accountant_pilot_monthly_usd', quantity: 1 }]);
    expect(checkout.checkoutSessions.at(-1)!.payment_method_collection).toBe('if_required');
    expect((await h.app.request('/v1/billing/checkout-session', json(body({ returnPath: '/client-books/x' }), a.auth))).status).toBe(422);
  });

  it('a year is 422; an unpriced plan is 503 PRICES_NOT_SET; a no-expiry grant is COVERED_BY_GRANT; access off is 404', async () => {
    const checkout = new FakeCheckoutGateway().withGaPrices();
    const h = planHarness({ checkout });
    const a = await person(h);
    expect((await h.app.request('/v1/billing/checkout-session', json(body({ interval: 'year' }), a.auth))).status).toBe(422);
    const unpriced = await h.app.request('/v1/billing/checkout-session', json(body(), a.auth));
    expect(unpriced.status).toBe(503);
    expect((await read(unpriced)).error.details.reason).toBe('PRICES_NOT_SET');
    await grantPlan(h, a.userId);
    expect((await read(await h.app.request('/v1/billing/checkout-session', json(body(), a.auth)))).error.details.reason).toBe('COVERED_BY_GRANT');

    const off = accountantHarness({ accountantAccess: false, stripe: { webhookGateway: new FakeStripeGateway(() => T0), reconcileGateway: new FakeStripeGateway(() => T0), checkoutGateway: new FakeCheckoutGateway().withGaPrices().withAccountantPrices() } });
    const p = await person(off);
    expect((await off.app.request('/v1/billing/checkout-session', json(body(), p.auth))).status).toBe(404);
  });

  it('GET /v1/billing carries the monthly price per currency (0 at the pilot, MUT-1724); null when accountant access is off', async () => {
    const h = planHarness({ checkout: new FakeCheckoutGateway().withGaPrices().withAccountantPrices() });
    const a = await person(h);
    expect((await read(await h.app.request('/v1/billing', { headers: a.auth }))).accountantPlan).toEqual({
      state: 'NONE', source: null, until: null, cancelAtPeriodEnd: false, interval: null, currency: null, catalog: { ILS: { month: 0 }, USD: { month: 0 } },
    });
    const off = accountantHarness({ accountantAccess: false });
    const p = await person(off);
    expect((await read(await off.app.request('/v1/billing', { headers: p.auth }))).accountantPlan).toBeNull();
  });
});

describe('9. operator grants are person-only (MUT-565)', () => {
  it('an ACCOUNTANT grant on a person is 201; on an organization 422', async () => {
    const h = planHarness();
    const a = await person(h);
    await grantPlan(h, a.userId);
    const res = await h.app.request('/admin/v1/billing/grants', json({ organizationId: a.personalId, tier: 'ACCOUNTANT', reason: 'x' }, ADMIN));
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ACCOUNTANT_PERSON_ONLY' });
  });
});

describe('MUT-565 review fixes', () => {
  it('2: card retry pays an Accountant plan’s past-due invoice when the profile plan isn’t past due', async () => {
    const plan = new FakePlanGateway();
    const h = planHarness({ plan });
    const acc = await person(h);
    await subscribe(h, acc.userId, 'FREELANCER', 'active');
    await subscribe(h, acc.userId, 'ACCOUNTANT', 'past_due');
    plan.failedPayments.set(`sub_ACCOUNTANT_${acc.userId.slice(0, 8)}_past_due`, {
      status: 'past_due',
      episode: { invoiceId: 'in_acc', attemptCount: 1, nextPaymentAttempt: new Date(T0.getTime() + DAY), firstFailedAt: new Date(T0.getTime() - DAY), needsAuthentication: false },
    });
    const res = await h.app.request('/v1/billing/card-retry', json({}, acc.auth));
    expect(await read(res)).toEqual({ outcome: 'paid', hostedInvoiceUrl: null });
    expect(plan.retries).toEqual([{ invoiceId: 'in_acc', attemptCount: 1 }]);
  });

  it('4 (MUT-1724): the Accountant Checkout no longer needs ACCOUNTANT_PLAN: sold wherever accountant access is on', async () => {
    const h = planHarness({ on: false, checkout: new FakeCheckoutGateway().withGaPrices().withAccountantPrices() });
    const a = await person(h);
    const res = await h.app.request('/v1/billing/checkout-session', json({ interval: 'month', country: 'IL', buyer: 'person', returnPath: '/', plan: 'accountant' }, a.auth));
    expect(res.status).toBe(200);
  });

  it('5: an Accountant Checkout leaves an open Freelancer Checkout payable, and says which plan it is', async () => {
    const checkout = new FakeCheckoutGateway().withGaPrices().withAccountantPrices();
    const h = planHarness({ checkout });
    const a = await person(h);
    const body = { interval: 'month', country: 'IL', buyer: 'person', returnPath: '/' };
    expect((await h.app.request('/v1/billing/checkout-session', json(body, a.auth))).status).toBe(200);
    expect((await h.app.request('/v1/billing/checkout-session', json({ ...body, plan: 'accountant' }, a.auth))).status).toBe(200);
    const customer = [...checkout.customers.keys()][0]!;
    expect(checkout.openByPlan.get(`${customer}:freelancer`)).toBe(1);
    expect(checkout.openByPlan.get(`${customer}:accountant`)).toBe(1);
    expect(checkout.checkoutSessions.at(-1)!.metadata).toEqual({ mutaba3a_plan: 'accountant' });
  });

  it('8: /v1/me.clientBooks resolves the real plan where billing is off (the signed-out portal shape)', async () => {
    const h = planHarness();
    const acc = await person(h);
    await grantPlan(h, acc.userId);
    for (const n of ['One', 'Two', 'Three', 'Four']) await client(h, acc, n);
    const user = (await h.store.users.getById(acc.userId))!;
    const built = await buildMe(h.store, user, null, null, false, null, undefined, true, PLAN_ON);
    expect(built.clientBooks).toMatchObject({ count: 4, cap: null, readable: 4, plan: { state: 'ACTIVE', source: 'OPERATOR' } });
    expect(built.clients!.every((c) => !c.needsPlan)).toBe(true);
  });
});
