import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { parseBillingCountries } from '../billing/checkout.js';
import { harness as engineHarness } from '../billing/engine/__tests__/harness.js';
import { organizationLines } from '../billing/engine/lines.js';
import { MemoryEngineStore } from '../billing/engine/store.js';
import { FakeCheckoutGateway, FakePlanGateway, FakeStripeGateway, stripeObjects } from '../billing/stripe/__tests__/fake.js';
import { loadConfig } from '../config.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, accountantHarness, idem, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * ADR-811 (PAYMENTS_OPEN): the real app with Stripe, the plans and the billing engine all switched on, and the setting
 * left out. Every door that takes a card or money answers no from the server, and reading, ending, Stripe's webhooks and
 * the operator's grants go on.
 */
const NOW = new Date('2027-01-10T09:00:00Z');
const PERIOD_END = new Date('2027-02-02T09:00:00Z');
let seq = 0;

function setup(overrides: Partial<AppDependencies> = {}) {
  const store = new MemoryLedgerStore({ starterPlan: true, paidBusinessCaps: true });
  const engineStore = new MemoryEngineStore();
  const engine = engineHarness('2027-01-10', { store: engineStore });
  engine.options.paymentsOpen = overrides.paymentsOpen ?? false;
  store.billingEngine = engineStore;
  store.organizationLines = organizationLines(engineStore, () => NOW);
  const stripe = new FakeStripeGateway(() => NOW);
  const checkout = new FakeCheckoutGateway().withGaPrices().withStayCoupon();
  const plan = new FakePlanGateway();
  const h = accountantHarness({
    billingEngine: { engine: engine.engine, routes: { fetch: () => new Response(null, { status: 404 }) }, cardPageDone: async () => false, job: async () => ({ finished: 0, tried: 0, busy: 0, sent: 0, failed: 0 }) } as unknown as NonNullable<AppDependencies['billingEngine']>,
    store,
    planCheckout: true,
    planSales: true,
    billingGate: true,
    billingCountries: parseBillingCountries({ consumerCountries: '*', customTaxIdCountries: [] }),
    stripe: { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway: checkout, planGateway: plan },
    ...overrides,
  });
  h.setNow(NOW);
  return { ...h, stripe, checkout, plan };
}
type Setup = ReturnType<typeof setup>;

const call = (h: Setup, p: Person, method: string, path: string, body?: unknown) =>
  h.app.request(path, { method, headers: { ...p.auth, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

async function refused(res: Response): Promise<void> {
  const body = await read(res);
  expect(res.status, JSON.stringify(body)).toBe(409);
  expect(body.error).toMatchObject({ code: 'CONFLICT', details: { reason: 'PLAN_CHECKOUT_OFF' } });
}

/** Someone who subscribed before payments closed. */
async function subscribed(h: Setup, p: Person, over: { status?: string; pausedFrom?: Date; periodEnd?: Date } = {}) {
  const customer = `cus_${++seq}`;
  const id = `sub_${++seq}`;
  const pausedFrom = over.pausedFrom ?? null;
  const resumesAt = pausedFrom ? new Date('2027-04-02T09:00:00Z') : null;
  const status = over.status ?? 'active';
  await h.store.billing.saveAccount({ stripeCustomerId: customer, userId: p.userId, country: 'IL', currency: 'ILS', at: NOW, linkAudit: [] });
  await h.store.billing.saveSubscription({
    stripeCustomerId: customer, stripeSubscriptionId: id, tier: 'FREELANCER', organizationId: null, status, currentPeriodEnd: over.periodEnd ?? PERIOD_END, cancelAtPeriodEnd: false,
    priceLookupKey: 'freelancer_list_monthly_ils', founderUntil: null, offerId: null, pausedFrom, pauseResumesAt: resumesAt, stripeUpdatedAt: NOW, at: NOW,
    audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
  });
  h.plan.withPlan(id, customer, {
    lookupKey: 'freelancer_list_monthly_ils', status, cancelAtPeriodEnd: false, discounted: false, currentPeriodEnd: PERIOD_END, billingCycleAnchor: new Date('2026-11-02T09:00:00Z'),
    taxRateIds: [], scheduleId: null, managedBySchedule: false, paused: pausedFrom !== null, pause: pausedFrom ? { from: pausedFrom, resumesAt } : null,
  }, 1);
  return { customer, id };
}

const CHECKOUT = { interval: 'month', country: 'IL', buyer: 'person', returnPath: '/', address: { country: 'IL', line1: '1 Test St', city: 'Haifa', postalCode: '3100000' } };

describe('PAYMENTS_OPEN', () => {
  const env = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db', MUTABA3A_ADMIN_TOKEN: 'x'.repeat(32), API_KEY_ENVIRONMENT: 'test', SESSION_TOKEN_PEPPER: 's'.repeat(32) };
  it('is off when missing, and only the exact word opens it', () => {
    expect(loadConfig(env).PAYMENTS_OPEN).toBe(false);
    expect(loadConfig({ ...env, PAYMENTS_OPEN: 'false' }).PAYMENTS_OPEN).toBe(false);
    expect(loadConfig({ ...env, PAYMENTS_OPEN: 'true' }).PAYMENTS_OPEN).toBe(true);
    for (const value of ['TRUE', '1', 'yes', ' true']) expect(() => loadConfig({ ...env, PAYMENTS_OPEN: value })).toThrow();
  });
});

describe('payments closed: no door takes a card or money', () => {
  it.each([{}, { plan: 'solo' }, { plan: 'business' }, { plan: 'firm' }])('Checkout with %o', async (body) => {
    const h = setup();
    const p = await person(h as AccountantHarness);
    await refused(await call(h, p, 'POST', '/v1/billing/checkout-session', { ...CHECKOUT, ...body }));
    expect(h.checkout.checkoutSessions).toHaveLength(0);
  });

  it('the card form, a new try at the card, and Stripe’s page for someone with nothing running', async () => {
    const h = setup();
    const p = await person(h as AccountantHarness);
    await subscribed(h, p, { status: 'canceled', periodEnd: new Date('2027-01-02T09:00:00Z') });
    expect(await read(await call(h, p, 'GET', '/v1/billing'))).toMatchObject({ canManage: false });
    await refused(await call(h, p, 'POST', '/v1/billing/portal-session', { returnPath: '/' }));
    await subscribed(h, p, { status: 'past_due' });
    await refused(await call(h, p, 'POST', '/v1/billing/portal-session', { returnPath: '/', flow: 'card' }));
    await refused(await call(h, p, 'POST', '/v1/billing/card-retry'));
  });

  it('yearly, the stay offer, another plan, and ending a pause that has started', async () => {
    const h = setup();
    const p = await person(h as AccountantHarness);
    await subscribed(h, p);
    await refused(await call(h, p, 'GET', '/v1/billing/yearly-switch'));
    await refused(await call(h, p, 'POST', '/v1/billing/yearly-switch', { prorationDate: NOW.toISOString(), expectedAmountDue: 100 }));
    await refused(await call(h, p, 'POST', '/v1/billing/stay-offer', { reason: 'too_expensive' }));
    await refused(await call(h, p, 'POST', '/v1/billing/plan-change/preview', { plan: 'business' }));
    await refused(await call(h, p, 'POST', '/v1/billing/plan-change', { plan: 'business' }));

    const paused = await person(h as AccountantHarness);
    await subscribed(h, paused, { pausedFrom: new Date('2027-01-02T09:00:00Z') });
    await refused(await call(h, paused, 'DELETE', '/v1/billing/pause'));
  });

  it('a business is never made to be paid for, and the account isn’t told it could', async () => {
    const h = setup();
    const p = await person(h as AccountantHarness);
    await h.store.barmajiyatIdentities.link({ uid: `uid-${p.userId}`, userId: p.userId, proof: 'EMAIL', at: NOW, audit: [] });
    const create = (extra = {}) => h.app.request('/v1/profiles', json({ name: `B${++seq}`, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', ...extra }, { ...p.auth, ...idem() }));
    expect((await create()).status).toBe(201);
    expect((await read(await create({ billedSeparately: true }))).error).toMatchObject({ code: 'PLAN_LIMIT' });
    expect((await read(await h.app.request('/v1/me', { headers: p.auth }))).limits.businesses).not.toHaveProperty('payPerBusiness');
  });
});

describe('payments closed: what is read says nothing is for sale', () => {
  it('GET /v1/billing and GET /v1/plans carry no price and no offer', async () => {
    const h = setup();
    const p = await person(h as AccountantHarness);
    expect(await read(await call(h, p, 'GET', '/v1/billing'))).toMatchObject({ paymentsOpen: false, catalog: { ILS: null, USD: null }, offer: null, canManage: false });
    const { plans } = await read(await h.app.request('/v1/plans'));
    expect(plans.length).toBeGreaterThan(1);
    for (const plan of plans) expect(plan).toMatchObject({ onSale: plan.plan === 'starter', prices: null });
  });

  it('opened, the same server sells', async () => {
    const h = setup({ paymentsOpen: true });
    const p = await person(h as AccountantHarness);
    expect(await read(await call(h, p, 'GET', '/v1/billing'))).toMatchObject({ paymentsOpen: true });
    const { plans } = await read(await h.app.request('/v1/plans'));
    expect(plans.filter((x: { onSale: boolean }) => x.onSale).length).toBeGreaterThan(1);
  });
});

describe('payments closed: what goes on', () => {
  it('someone who pays can still see Stripe’s page, cancel and keep the plan', async () => {
    const h = setup();
    const p = await person(h as AccountantHarness);
    await subscribed(h, p);
    expect((await call(h, p, 'POST', '/v1/billing/portal-session', { returnPath: '/' })).status).toBe(200);
    expect(await read(await call(h, p, 'GET', '/v1/billing/retention'))).toMatchObject({ stayOffer: null });
    expect((await call(h, p, 'POST', '/v1/billing/cancellation', { reason: 'other' })).status).toBe(200);
    expect((await call(h, p, 'DELETE', '/v1/billing/cancellation')).status).toBe(200);
  });

  it('Stripe’s webhook is taken', async () => {
    const h = setup();
    const p = await person(h as AccountantHarness);
    h.stripe.products.set('prod_F', stripeObjects.product('prod_F', 'freelancer'));
    h.stripe.customers.set('cus_w', stripeObjects.customer('cus_w', { mutaba3a_user_id: p.userId }));
    h.stripe.subscriptions.set('sub_w', stripeObjects.subscription({ id: 'sub_w', customer: 'cus_w', product: 'prod_F' }));
    const signed = h.stripe.sign({ id: 'evt_w', type: 'customer.subscription.created', data: { object: { id: 'sub_w' } } });
    const res = await h.app.request('/v1/billing/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signed.signature }, body: signed.raw });
    expect(await read(res)).toEqual({ received: true, result: 'processed' });
  });

  it('an operator’s grant covers the person', async () => {
    const h = setup();
    const p = await person(h as AccountantHarness);
    const res = await h.app.request('/admin/v1/billing/grants', json({ userId: p.userId, tier: 'BUSINESS', reason: 'pilot', expiresAt: '2027-02-27T21:59:59.000Z' }, { ...ADMIN, 'idempotency-key': randomUUID() }));
    expect(res.status, JSON.stringify(await read(res.clone()))).toBeLessThan(300);
    const { profiles } = await read(await h.app.request('/v1/me', { headers: p.auth }));
    expect(profiles[0].billing).toMatchObject({ state: 'ACTIVE' });
  });
});
