import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp, type AppDependencies } from '../app.js';
import { parseBillingCountries } from '../billing/checkout.js';
import { FakeCheckoutGateway, FakePlanGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-362 (plan §2.4, ADR-170): GET /v1/billing, POST /v1/billing/checkout-session and POST /v1/billing/portal-session
 * through the real app and session auth, with Stripe's write door faked. Person-level: no X-Mutaba3a-Profile anywhere.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const NOW = new Date('2026-11-01T09:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const COUNTRIES = parseBillingCountries({ consumerCountries: ['IL', 'GB'], customTaxIdCountries: ['IL', 'JO'] });

function harness({ plan, ...overrides }: Partial<AppDependencies> & { stripeOff?: boolean; noPrices?: boolean; plan?: FakePlanGateway } = {}) {
  const store = new MemoryLedgerStore();
  const checkout = new FakeCheckoutGateway();
  if (!overrides.noPrices) checkout.withGaPrices();
  const stripe = new FakeStripeGateway(() => NOW);
  const logs: string[] = [];
  const app = createApp({
    store,
    logger: pino({ level: 'info' }, { write: (line: string) => void logs.push(line) }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
    paymentsOpen: true,
    stripe: overrides.stripeOff ? null : { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway: checkout, ...(plan ? { planGateway: plan } : {}) },
    billingCountries: COUNTRIES,
    ...overrides,
  });
  return { app, store, checkout, logs };
}
type Harness = ReturnType<typeof harness>;

async function person(h: Harness) {
  const email = `billing${++seq}@studio.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'ar' });
  const res = await h.app.request('/v1/sessions', { method: 'POST', headers: { 'content-type': 'application/json', ...SAME_ORIGIN }, body: JSON.stringify({ email, password: created.password }) });
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const headers = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  const get = () => h.app.request('/v1/billing', { headers });
  const post = (path: string, body: unknown) => h.app.request(path, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { get, post, email, password: created.password as string, userId: created.user.id as string, personalId: created.personalProfile.id as string };
}

/** The person's session headers again (the harness's `person` keeps them private). */
async function sessionHeaders(h: Harness, u: { email: string }) {
  const res = await h.app.request('/v1/sessions', { method: 'POST', headers: { 'content-type': 'application/json', ...SAME_ORIGIN }, body: JSON.stringify({ email: u.email, password: (u as Loose).password }) });
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  return { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
}

const checkoutBody = (over: Record<string, unknown> = {}) => ({ interval: 'month', country: 'IL', buyer: 'person', returnPath: '/', ...over });
const CHECKOUT = '/v1/billing/checkout-session';
const PORTAL = '/v1/billing/portal-session';

async function linkSubscription(h: Harness, userId: string, status = 'active', lookupKey = 'freelancer_list_monthly_ils', periodEnd = new Date(NOW.getTime() + 20 * DAY), existing?: string) {
  const customer = existing ?? `cus_${++seq}`;
  await h.store.billing.saveAccount({ stripeCustomerId: customer, userId, country: 'IL', currency: 'ILS', at: NOW, linkAudit: [] });
  await h.store.billing.saveSubscription({
    stripeCustomerId: customer,
    stripeSubscriptionId: `sub_${++seq}`,
    tier: 'FREELANCER',
    organizationId: null,
    status,
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: false,
    priceLookupKey: lookupKey,
    founderUntil: null,
    stripeUpdatedAt: NOW,
    at: NOW,
    audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
  });
  return customer;
}
const billingAudit = async (h: Harness, organizationId: string) =>
  (await h.store.audit.list(organizationId, {}, { limit: 50, cursor: null })).items.filter((e) => e.action.startsWith('billing.'));

describe('GET /v1/billing (MUT-362)', () => {
  it('signed out is 401; signed in needs no profile header', async () => {
    const h = harness();
    expect((await h.app.request('/v1/billing')).status).toBe(401);
    const u = await person(h);
    const res = await u.get();
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({
      configured: true,
      paymentsOpen: true,
      subscription: null,
      canManage: false,
      trial: null,
      catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1000, year: 10000 } },
      countries: { consumer: ['IL', 'GB'], consumerEverywhere: false, customTaxId: ['IL', 'JO'] },
      coveredProfileIds: [u.personalId],
      // MUT-525 R3: with no launch coupon in Stripe every field above is today's, plus a null offer.
      offer: null,
      // MUT-531: no subscription, so no switch to yearly.
      yearlySwitch: null,
      vatRate: null,
      vatRates: [],
      scheduledChange: null,
      pendingChange: null,
      pilot: null,
      pilotEnded: null,
      // MUT-1352: no accountant gave this person a trial.
      accountantTrial: null,
      planChange: { canUpgradeTo: [], canDowngradeTo: [] },
      // MUT-950: nothing announced for this person.
      planNotices: [],
      comeback: null,
      // MUT-565: accountant access is off in this harness.
      accountantPlan: null,
      // MUT-702: nothing covers a person provisioned after the backfill.
      currentPlan: null,
      // MUT-735 (ADR-281): this Jerusalem month's usage; no plan, so no limits.
      usage: {
        month: '2026-11',
        resetsOn: '2026-12-01',
        plan: 'none',
        meters: [
          { meter: 'documents', used: 0, limit: null, level: 'ok' },
          { meter: 'scans', used: 0, limit: null, level: 'ok' },
        ],
        businesses: { used: 0, limit: null },
        partners: { limit: null },
      },
      // MUT-731 (ADR-284): Starter is off on this server.
      starter: null,
      activeBusinesses: null,
      // MUT-702 Part B (ADR-288): PLAN_CHECKOUT is off in this harness, so nothing on sale and no address to prefill.
      plans: [],
      billingAddress: null,
    });
  });

  it('"*" in billing-countries.json is sent as consumerEverywhere, and a person in Jordan gets Checkout (MUT-418 D11)', async () => {
    const h = harness({ billingCountries: parseBillingCountries({ consumerCountries: '*', customTaxIdCountries: ['IL', 'JO'] }) });
    const u = await person(h);
    expect((await read(await u.get())).countries).toEqual({ consumer: [], consumerEverywhere: true, customTaxId: ['IL', 'JO'] });
    const res = await u.post(CHECKOUT, checkoutBody({ country: 'JO' }));
    expect(res.status).toBe(200);
  });

  it('a live subscription wins over a cancelled one with a later period end (review: never strand a payer)', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId, 'canceled', 'freelancer_list_yearly_ils', new Date(NOW.getTime() + 300 * DAY));
    await linkSubscription(h, u.userId, 'active', 'freelancer_list_monthly_ils', new Date(NOW.getTime() + 5 * DAY), customer);
    expect((await read(await u.get())).subscription).toMatchObject({ status: 'active', interval: 'month' });
  });

  it('lists only the profiles a payment would cover: the ones the person created (review D4, TD-193)', async () => {
    const h = harness();
    const owner = await person(h);
    const coOwner = await person(h);
    const shared = await h.app.request('/v1/profiles', {
      method: 'POST',
      headers: { ...(await sessionHeaders(h, owner)), 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ name: 'Shared Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }),
    });
    expect(shared.status).toBe(201);
    const sharedId = (await read(shared)).id as string;
    const coOwned = await h.app.request(`/admin/v1/users/${coOwner.userId}/memberships`, {
      method: 'POST',
      headers: { 'x-admin-token': ADMIN_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify({ organizationId: sharedId, role: 'OWNER' }),
    });
    expect(coOwned.status).toBe(201);
    expect((await read(await owner.get())).coveredProfileIds.sort()).toEqual([owner.personalId, sharedId].sort());
    expect((await read(await coOwner.get())).coveredProfileIds).toEqual([coOwner.personalId]);
  });

  it('shows the trial: its start, end (day 30) and lock date (day 46)', async () => {
    const h = harness();
    const u = await person(h);
    await h.store.billing.setTrialStart(u.userId, new Date(NOW.getTime() - 5 * DAY));
    expect((await read(await u.get())).trial).toEqual({
      startedAt: new Date(NOW.getTime() - 5 * DAY).toISOString(),
      endsAt: new Date(NOW.getTime() + 25 * DAY).toISOString(),
      lockAt: new Date(NOW.getTime() + 41 * DAY).toISOString(),
    });
  });

  it('shows the person’s subscription and that they can manage it', async () => {
    const h = harness();
    const u = await person(h);
    await linkSubscription(h, u.userId, 'active', 'freelancer_list_yearly_ils');
    const body = await read(await u.get());
    expect(body.canManage).toBe(true);
    expect(body.subscription).toEqual({
      tier: 'FREELANCER',
      status: 'active',
      interval: 'year',
      currency: 'ILS',
      currentPeriodEnd: new Date(NOW.getTime() + 20 * DAY).toISOString(),
      cancelAtPeriodEnd: false,
      renewsAtListPrice: true,
      offer: null,
      pause: null,
    });
  });

  it('a server without Stripe answers configured: false and no catalog', async () => {
    const h = harness({ stripeOff: true });
    const u = await person(h);
    expect(await read(await u.get())).toMatchObject({ configured: false, catalog: { ILS: null, USD: null } });
  });

  it('Stripe failing on the price lookup still opens the drawer: catalog null, warn logged', async () => {
    const h = harness();
    const u = await person(h);
    h.checkout.failPricesNext();
    const res = await u.get();
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ configured: true, catalog: { ILS: null, USD: null } });
    expect(h.logs.some((l) => l.includes('"level":40') && l.includes('billing catalog'))).toBe(true);
  });
});

// MUT-702 Part A (ADR-275): the person's plan, read from their own profiles' entitlements, whatever covers them.
describe('GET /v1/billing currentPlan (MUT-702)', () => {
  const grantTier = (h: Harness, userId: string, tier: 'SOLO' | 'BUSINESS' | 'FIRM' | 'FREELANCER', organizationId: string | null = null) =>
    h.store.billing.createGrant({ id: randomUUID(), userId: organizationId ? null : userId, organizationId, tier, reason: 'plan test', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });

  it('is null when nothing covers the person', async () => {
    const h = harness();
    const u = await person(h);
    expect((await read(await u.get())).currentPlan).toBeNull();
  });

  it('is business during a running trial, and null once the trial has ended', async () => {
    const h = harness();
    const u = await person(h);
    await h.store.billing.setTrialStart(u.userId, new Date(NOW.getTime() - 3 * DAY));
    expect((await read(await u.get())).currentPlan).toBe('business');
    await h.store.billing.setTrialStart(u.userId, new Date(NOW.getTime() - 36 * DAY));
    expect((await read(await u.get())).currentPlan).toBeNull();
  });

  it.each([
    ['SOLO', 'solo'],
    ['BUSINESS', 'business'],
    ['FIRM', 'firm'],
  ] as const)('an operator %s grant is %s', async (tier, plan) => {
    const h = harness();
    const u = await person(h);
    await grantTier(h, u.userId, tier);
    expect((await read(await u.get())).currentPlan).toBe(plan);
  });

  it('a legacy Freelancer subscription is freelancer', async () => {
    const h = harness();
    const u = await person(h);
    await linkSubscription(h, u.userId);
    const body = await read(await u.get());
    expect(body.currentPlan).toBe('freelancer');
    expect(body.subscription).toMatchObject({ tier: 'FREELANCER' });
  });

  it('a lapsed subscription alone is null (read-only)', async () => {
    const h = harness();
    const u = await person(h);
    await linkSubscription(h, u.userId, 'canceled');
    expect((await read(await u.get())).currentPlan).toBeNull();
  });

  it('takes the best tier across the person’s own profiles: a Business grant on one profile beats Solo on all', async () => {
    const h = harness();
    const u = await person(h);
    await grantTier(h, u.userId, 'SOLO');
    await grantTier(h, u.userId, 'BUSINESS', u.personalId);
    expect((await read(await u.get())).currentPlan).toBe('business');
  });

  it('a profile covered only by Malafat names no plan', async () => {
    const h = harness();
    const u = await person(h);
    await h.store.integrations.connect({ organizationId: u.personalId, provider: 'MALAFAT', externalTenantId: `t-${++seq}`, displayName: 'Firm', connectedByApiKeyId: null, at: NOW } as Loose);
    await h.store.billing.setTrialStart(u.userId, new Date(NOW.getTime() - 3 * DAY));
    // Malafat wins over the running trial (rule 1), and carries no tier.
    expect((await read(await u.get())).currentPlan).toBeNull();
  });
});

describe('POST /v1/billing/checkout-session (MUT-362)', () => {
  it('a person in Israel gets a Checkout URL for a customer created with their id, and it is audited', async () => {
    const h = harness();
    const u = await person(h);
    const res = await u.post(CHECKOUT, checkoutBody({ returnPath: `/p/${u.personalId}` }));
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    expect(h.checkout.calls).toEqual(['prices', `customer:${u.userId}`, 'subscriptions:cus_new_1', 'expire:cus_new_1', 'checkout:cus_new_1']);
    const params = h.checkout.checkoutSessions[0]!;
    expect(params).toMatchObject({
      customer: 'cus_new_1',
      client_reference_id: u.userId,
      line_items: [{ price: 'price_freelancer_list_monthly_ils', quantity: 1 }],
      success_url: `http://localhost/p/${u.personalId}?billing=true&checkout=success`,
    });
    const audit = await billingAudit(h, u.personalId);
    expect(audit.map((e) => [e.action, e.actorType, e.actorId])).toEqual([['billing.checkout_started', 'USER', u.userId]]);
    expect(audit[0]!.metadata).toEqual({ plan: 'freelancer', interval: 'month', currency: 'ILS', buyer: 'person', country: 'IL', offer: null });
  });

  it('a person with a linked customer reuses it, never creating another (MUT-360 OV-7)', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId, 'canceled');
    expect((await u.post(CHECKOUT, checkoutBody())).status).toBe(200);
    expect(h.checkout.calls).toEqual(['prices', `subscriptions:${customer}`, `expire:${customer}`, `checkout:${customer}`]);
  });

  it('asks Stripe itself: a paid subscription the webhook hasn’t mirrored yet is ALREADY_SUBSCRIBED (review: no double charge)', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId, 'canceled');
    h.checkout.stripeSubscriptions.set(customer, [{ status: 'active', currentPeriodEnd: new Date(NOW.getTime() + 30 * DAY) }]);
    const res = await u.post(CHECKOUT, checkoutBody());
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'ALREADY_SUBSCRIBED' } });
    expect(h.checkout.checkoutSessions).toEqual([]);
  });

  it('a second Checkout expires the first, so two tabs can’t both be paid', async () => {
    const h = harness();
    const u = await person(h);
    expect((await u.post(CHECKOUT, checkoutBody())).status).toBe(200);
    expect((await u.post(CHECKOUT, checkoutBody())).status).toBe(200);
    expect(h.checkout.expiredCheckouts).toBe(1);
    expect(h.checkout.openCheckouts.get('cus_new_1')).toBe(1);
  });

  it('subscribing during the trial keeps the rest of it: Stripe first charges on the trial end (review D2)', async () => {
    const h = harness();
    const u = await person(h);
    await h.store.billing.setTrialStart(u.userId, new Date(NOW.getTime() - 4 * DAY));
    expect((await u.post(CHECKOUT, checkoutBody())).status).toBe(200);
    expect(h.checkout.checkoutSessions[0]!.subscription_data).toEqual({
      metadata: { mutaba3a_user_id: u.userId },
      trial_end: Math.floor((NOW.getTime() + 26 * DAY) / 1000),
    });
  });

  it('a person whose only profile is covered by Malafat is COVERED_BY_MALAFAT, before any Stripe call', async () => {
    const h = harness();
    const u = await person(h);
    await h.store.integrations.connect({ organizationId: u.personalId, provider: 'MALAFAT', externalTenantId: `t-${++seq}`, displayName: 'Firm', connectedByApiKeyId: null, at: NOW } as Loose);
    const res = await u.post(CHECKOUT, checkoutBody());
    expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'COVERED_BY_MALAFAT' } });
    expect(h.checkout.calls).toEqual([]);
  });

  it('a stale mirror row (period over by more than the grace) no longer blocks paying', async () => {
    const h = harness();
    const u = await person(h);
    await linkSubscription(h, u.userId, 'active', 'freelancer_list_monthly_ils', new Date(NOW.getTime() - 9 * DAY));
    expect((await u.post(CHECKOUT, checkoutBody())).status).toBe(200);
  });

  it.each([
    ['active', 'ALREADY_SUBSCRIBED'],
    ['unpaid', 'RESUME_IN_PORTAL'],
    ['paused', 'CONTACT_US'],
  ])('a %s subscription is 409 CONFLICT with reason %s', async (status, reason) => {
    const h = harness();
    const u = await person(h);
    await linkSubscription(h, u.userId, status);
    const res = await u.post(CHECKOUT, checkoutBody());
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason } });
    expect(h.checkout.checkoutSessions).toEqual([]);
  });

  it('a no-expiry operator grant is COVERED_BY_GRANT (eng review D5)', async () => {
    const h = harness();
    const u = await person(h);
    await h.store.billing.createGrant({ id: randomUUID(), userId: u.userId, organizationId: null, tier: 'FREELANCER', reason: 'pre-billing', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
    const res = await u.post(CHECKOUT, checkoutBody());
    expect((await read(res)).error).toMatchObject({
      code: 'CONFLICT',
      message: 'Your account is covered by MTB3A; there is nothing to pay',
      details: { reason: 'COVERED_BY_GRANT' },
    });
  });

  it('a person outside the consumer countries is 422 COUNTRY_NEEDS_BUSINESS; a business there gets Checkout (AC2)', async () => {
    const h = harness();
    const u = await person(h);
    const refused = await u.post(CHECKOUT, checkoutBody({ country: 'JO' }));
    expect(refused.status).toBe(422);
    expect((await read(refused)).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'COUNTRY_NEEDS_BUSINESS' } });
    const business = await u.post(CHECKOUT, checkoutBody({ country: 'JO', buyer: 'business' }));
    expect(business.status).toBe(200);
    expect(h.checkout.checkoutSessions[0]!.custom_fields).toEqual([expect.objectContaining({ key: 'business_tax_number', optional: false })]);
  });

  it('refuses a return path that leaves the portal, and a malformed body', async () => {
    const h = harness();
    const u = await person(h);
    for (const returnPath of ['https://evil.example/', '//evil.example', '/p/not-a-profile']) {
      expect((await u.post(CHECKOUT, checkoutBody({ returnPath }))).status, returnPath).toBe(422);
    }
    expect((await u.post(CHECKOUT, checkoutBody({ interval: 'week' }))).status).toBe(422);
    expect((await u.post(CHECKOUT, checkoutBody({ country: 'israel' }))).status).toBe(422);
    expect(h.checkout.calls).toEqual([]);
  });

  it('without GA prices is 503 BILLING_NOT_CONFIGURED reason PRICES_NOT_SET; without Stripe, plain 503', async () => {
    const noPrices = harness({ noPrices: true });
    const a = await person(noPrices);
    const res = await a.post(CHECKOUT, checkoutBody());
    expect(res.status).toBe(503);
    expect((await read(res)).error).toMatchObject({ code: 'BILLING_NOT_CONFIGURED', details: { reason: 'PRICES_NOT_SET' } });
    const off = harness({ stripeOff: true });
    const b = await person(off);
    const offRes = await b.post(CHECKOUT, checkoutBody());
    expect(offRes.status).toBe(503);
    expect((await read(offRes)).error.code).toBe('BILLING_NOT_CONFIGURED');
  });

  it('Stripe failing is 502 STRIPE_UNAVAILABLE, logged by ids only (never the person’s email)', async () => {
    const h = harness();
    const u = await person(h);
    h.checkout.failNext();
    const res = await u.post(CHECKOUT, checkoutBody());
    expect(res.status).toBe(502);
    expect((await read(res)).error.code).toBe('STRIPE_UNAVAILABLE');
    const warn = h.logs.find((l) => l.includes('"level":40') && l.includes('Stripe billing call failed'));
    expect(warn).toContain(u.userId);
    expect(h.logs.join('\n')).not.toContain(u.email);
  });

  it('a refusal Stripe will repeat (a key missing D2’s scopes, a bad request) is BILLING_ACCOUNT_NEEDS_HELP, logged as an error', async () => {
    const h = harness();
    const u = await person(h);
    h.checkout.failPermissionNext();
    const res = await u.post(CHECKOUT, checkoutBody());
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'BILLING_ACCOUNT_NEEDS_HELP' } });
    expect(h.logs.some((l) => l.includes('"level":50') && l.includes('StripePermissionError'))).toBe(true);
  });

  it('a missing object that isn’t the customer (a price deleted in the dashboard) never blames the customer link', async () => {
    const h = harness();
    const u = await person(h);
    await linkSubscription(h, u.userId, 'canceled');
    h.checkout.failNext('resource_missing', 'line_items[0][price]');
    const res = await u.post(CHECKOUT, checkoutBody());
    expect((await read(res)).error).toMatchObject({ details: { reason: 'BILLING_ACCOUNT_NEEDS_HELP' } });
    expect(h.logs.some((l) => l.includes('relink'))).toBe(false);
  });

  it('a failed audit after Stripe made the session still hands the person their Checkout (logged)', async () => {
    const h = harness();
    const u = await person(h);
    const append = h.store.audit.append.bind(h.store.audit);
    h.store.audit.append = async () => {
      throw new Error('audit store down');
    };
    const res = await u.post(CHECKOUT, checkoutBody());
    h.store.audit.append = append;
    expect(res.status).toBe(200);
    expect(h.logs.some((l) => l.includes('"level":50') && l.includes('billing audit'))).toBe(true);
  });

  it('refuses both POSTs from another site, before any Stripe call', async () => {
    const h = harness();
    const u = await person(h);
    const cookie = (await sessionHeaders(h, u)).cookie;
    for (const path of [CHECKOUT, PORTAL]) {
      const res = await h.app.request(path, { method: 'POST', headers: { cookie, origin: 'https://evil.example', 'content-type': 'application/json' }, body: JSON.stringify(checkoutBody()) });
      expect(res.status, path).toBe(403);
    }
    expect(h.checkout.calls).toEqual([]);
  });

  it('a linked customer deleted in Stripe is 409 BILLING_ACCOUNT_NEEDS_HELP with an ids-only warn (eng review D7)', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId, 'canceled');
    h.checkout.failNext('resource_missing');
    const res = await u.post(CHECKOUT, checkoutBody());
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'BILLING_ACCOUNT_NEEDS_HELP' } });
    const warn = h.logs.find((l) => l.includes('"level":40') && l.includes(customer));
    expect(warn).toContain(u.userId);
  });

  it('is limited to 10 a minute per person', async () => {
    const h = harness();
    const u = await person(h);
    await linkSubscription(h, u.userId, 'active');
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await u.post(CHECKOUT, checkoutBody())).status);
    expect(statuses.slice(0, 10).every((s) => s === 409)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('the launch offer (MUT-525)', () => {
  const REDEEM_BY = new Date('2027-02-01T22:59:00.000Z');
  const ENDS_AT = new Date(REDEEM_BY.getTime() - 60 * 60 * 1000).toISOString();
  const offered = () => {
    const h = harness();
    h.checkout.withLaunchCoupon(REDEEM_BY);
    return h;
  };
  const yearly = (over: Record<string, unknown> = {}) => checkoutBody({ interval: 'year', ...over });

  it('GET shows the offer with each currency’s first year, to someone who never subscribed (§2, D4)', async () => {
    const h = offered();
    const u = await person(h);
    expect((await read(await u.get())).offer).toEqual({
      id: 'launch-2026',
      percentOff: 50,
      endsAt: ENDS_AT,
      interval: 'year',
      eligible: true,
      firstYear: { ILS: 19500, USD: 5000 },
    });
    expect(h.checkout.couponReads).toEqual(['cached:mtb3a_launch_yearly_2026']);
  });

  it('GET says not eligible to someone the mirror shows a subscription for, even a cancelled one (D2)', async () => {
    const h = offered();
    const u = await person(h);
    await linkSubscription(h, u.userId, 'canceled');
    expect((await read(await u.get())).offer).toMatchObject({ id: 'launch-2026', eligible: false });
  });

  it('GET answers offer: null with no coupon, or when the coupon can’t be read, and still opens (R7)', async () => {
    const none = harness();
    expect((await read(await (await person(none)).get())).offer).toBeNull();
    const h = offered();
    const u = await person(h);
    h.checkout.failCoupons();
    const res = await u.get();
    expect(res.status).toBe(200);
    expect((await read(res)).offer).toBeNull();
    expect(h.logs.some((l) => l.includes('launch offer unavailable'))).toBe(true);
    expect((await read(await (await person(harness({ stripeOff: true }))).get())).offer).toBeNull();
  });

  it('a yearly Checkout carries the coupon, read fresh, keeps the trial, and the audit names the offer (D1, D6, R8)', async () => {
    const h = offered();
    const u = await person(h);
    await h.store.billing.setTrialStart(u.userId, new Date(NOW.getTime() - 4 * DAY));
    const res = await u.post(CHECKOUT, yearly({ expectedOffer: 'launch-2026' }));
    expect(res.status).toBe(200);
    const params = h.checkout.checkoutSessions[0]!;
    expect(params.discounts).toEqual([{ coupon: 'mtb3a_launch_yearly_2026' }]);
    expect(params.subscription_data).toEqual({ metadata: { mutaba3a_user_id: u.userId, mutaba3a_offer: 'launch-2026' }, trial_end: Math.floor((NOW.getTime() + 26 * DAY) / 1000) });
    expect((params.custom_text?.submit as { message: string } | undefined)?.message).toMatch(/^عرض الإطلاق: \u2068₪195\u2069/);
    expect(h.checkout.couponReads).toEqual(['fresh:mtb3a_launch_yearly_2026']);
    expect((await billingAudit(h, u.personalId))[0]!.metadata).toMatchObject({ interval: 'year', offer: 'launch-2026' });
  });

  it('a monthly Checkout reads no coupon and carries none (D3, R9d)', async () => {
    const h = offered();
    const u = await person(h);
    expect((await u.post(CHECKOUT, checkoutBody())).status).toBe(200);
    expect(h.checkout.couponReads).toEqual([]);
    expect(h.checkout.checkoutSessions[0]).not.toHaveProperty('discounts');
  });

  it('Stripe knowing a cancelled subscription the mirror lacks means full price (D2: Stripe decides at Checkout)', async () => {
    const h = offered();
    // The mirror never got the row (a webhook that failed); Stripe still lists the cancelled subscription.
    const fresh = await person(h);
    h.checkout.customers.set('cus_known', { email: fresh.email, userId: fresh.userId });
    h.checkout.stripeSubscriptions.set('cus_known', [{ status: 'canceled', currentPeriodEnd: new Date(NOW.getTime() - 40 * DAY) }]);
    expect((await fresh.post(CHECKOUT, yearly())).status).toBe(200);
    expect(h.checkout.checkoutSessions.at(-1)).not.toHaveProperty('discounts');
    expect((await billingAudit(h, fresh.personalId))[0]!.metadata).toMatchObject({ offer: null });
  });

  it('a coupon deleted after the drawer showed it: 409 OFFER_ENDED and no Checkout; asked again, full price (DD4)', async () => {
    const h = offered();
    const u = await person(h);
    expect((await read(await u.get())).offer).not.toBeNull();
    h.checkout.coupons.clear();
    const res = await u.post(CHECKOUT, yearly({ expectedOffer: 'launch-2026' }));
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toEqual({ reason: 'OFFER_ENDED', offer: 'launch-2026' });
    expect(h.checkout.checkoutSessions).toHaveLength(0);
    const again = await u.post(CHECKOUT, yearly());
    expect(again.status).toBe(200);
    expect(h.checkout.checkoutSessions[0]).not.toHaveProperty('discounts');
  });

  it('a coupon read failing at Checkout is full price and a 200, logged as an error (R7)', async () => {
    const h = offered();
    const u = await person(h);
    h.checkout.failCoupons();
    const res = await u.post(CHECKOUT, yearly());
    expect(res.status).toBe(200);
    expect(h.checkout.checkoutSessions[0]).not.toHaveProperty('discounts');
    expect(h.logs.some((l) => l.includes('"level":50') && l.includes('launch offer coupon could not be read'))).toBe(true);
  });

  it('within the last hour before redeem_by a Checkout gets no coupon (R1)', async () => {
    const h = harness({ now: () => new Date(REDEEM_BY.getTime() - 30 * 60 * 1000) });
    h.checkout.withLaunchCoupon(REDEEM_BY);
    const u = await person(h);
    expect((await read(await u.get())).offer).toBeNull();
    expect((await u.post(CHECKOUT, yearly())).status).toBe(200);
    expect(h.checkout.checkoutSessions[0]).not.toHaveProperty('discounts');
  });

  it('the shown subscription says which offer it carried and whether it renews at a list price (DD3, DD10b)', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId, 'active', 'freelancer_list_yearly_ils');
    const sub = (await h.store.billing.summaryOf(u.userId)).subscriptions[0]!;
    await h.store.billing.saveSubscription({ ...sub, stripeCustomerId: customer, offerId: 'launch-2026', stripeUpdatedAt: new Date(NOW.getTime() + 1), at: NOW, audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null } });
    expect((await read(await u.get())).subscription).toMatchObject({ renewsAtListPrice: true, offer: { id: 'launch-2026', kind: 'launch' } });
    const founder = harness();
    const f = await person(founder);
    await linkSubscription(founder, f.userId, 'active', 'freelancer_founder_yearly_ils');
    expect((await read(await f.get())).subscription).toMatchObject({ renewsAtListPrice: false, offer: null });
  });

  it('refuses an expectedOffer that is not an offer id', async () => {
    const h = offered();
    const u = await person(h);
    expect((await u.post(CHECKOUT, yearly({ expectedOffer: 'Bad Id!' }))).status).toBe(422);
  });
});

describe('GET /admin/v1/billing/status country check (MUT-362 eng review D9)', () => {
  const admin = { 'x-admin-token': ADMIN_TOKEN };
  const status = async (h: Harness, email: string) => read(await h.app.request(`/admin/v1/billing/status?email=${encodeURIComponent(email)}`, { headers: admin }));

  it('flags a linked payer billed outside the consumer countries with no tax ID, and clears one with a tax ID', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId);
    await h.store.billing.saveAccount({ stripeCustomerId: customer, userId: null, country: 'JO', currency: null, at: NOW, linkAudit: [] });
    h.checkout.taxIds.set(customer, 0);
    expect((await status(h, u.email)).countryCheck).toEqual([{ stripeCustomerId: customer, country: 'JO', openToConsumers: false, taxIds: 0, flagged: true }]);
    h.checkout.taxIds.set(customer, 1);
    expect((await status(h, u.email)).countryCheck).toEqual([{ stripeCustomerId: customer, country: 'JO', openToConsumers: false, taxIds: 1, flagged: false }]);
  });

  it('a Jordanian business’s Checkout tax number counts as its tax ID (review D3: no false flag)', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId);
    await h.store.billing.saveAccount({ stripeCustomerId: customer, userId: null, country: 'JO', currency: null, at: NOW, linkAudit: [] });
    h.checkout.taxNumbers.set(customer, '516000000');
    expect((await status(h, u.email)).countryCheck).toEqual([{ stripeCustomerId: customer, country: 'JO', openToConsumers: false, taxIds: 1, flagged: false }]);
  });

  it('without Stripe, or when Stripe fails, says it couldn’t check', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId);
    await h.store.billing.saveAccount({ stripeCustomerId: customer, userId: null, country: 'US', currency: null, at: NOW, linkAudit: [] });
    h.checkout.failNext();
    expect((await status(h, u.email)).countryCheck).toEqual([{ stripeCustomerId: customer, country: 'US', openToConsumers: false, taxIds: null, flagged: null }]);
    const off = harness({ stripeOff: true });
    const v = await person(off);
    await linkSubscription(off, v.userId);
    expect((await status(off, v.email)).countryCheck).toMatchObject([{ country: 'IL', openToConsumers: true, taxIds: null, flagged: false }]);
  });
});

describe('POST /v1/billing/portal-session (MUT-362)', () => {
  it('opens the Customer Portal for the linked customer, returning to the drawer, audited', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId);
    const res = await u.post(PORTAL, { returnPath: `/p/${u.personalId}` });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ url: 'https://billing.stripe.com/p/session/test_1' });
    expect(h.checkout.portalSessions).toEqual([{ customer, returnUrl: `http://localhost/p/${u.personalId}?billing=true&portal=returned` }]);
    expect((await billingAudit(h, u.personalId)).map((e) => e.action)).toEqual(['billing.portal_opened']);
  });

  it('MUT-533 (D5): `flow: card` asks Stripe for its card form, returning to the drawer', async () => {
    const h = harness();
    const u = await person(h);
    const customer = await linkSubscription(h, u.userId);
    expect((await u.post(PORTAL, { returnPath: '/', flow: 'card' })).status).toBe(200);
    expect(h.checkout.portalSessions).toEqual([{ customer, returnUrl: 'http://localhost?billing=true&portal=card', flow: 'card' }]);
    expect((await u.post(PORTAL, { returnPath: '/', flow: 'invoices' })).status).toBe(422);
  });

  it('without a linked customer is 409 NO_BILLING_ACCOUNT', async () => {
    const h = harness();
    const u = await person(h);
    const res = await u.post(PORTAL, { returnPath: '/' });
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'NO_BILLING_ACCOUNT' } });
  });

  it('a deleted customer is BILLING_ACCOUNT_NEEDS_HELP; Stripe down is 502', async () => {
    const h = harness();
    const u = await person(h);
    await linkSubscription(h, u.userId);
    h.checkout.failNext('resource_missing');
    expect((await read(await u.post(PORTAL, { returnPath: '/' }))).error).toMatchObject({ details: { reason: 'BILLING_ACCOUNT_NEEDS_HELP' } });
    h.checkout.failNext();
    expect((await u.post(PORTAL, { returnPath: '/' })).status).toBe(502);
  });

  it('shares the ten-a-minute limit with Checkout', async () => {
    const h = harness();
    const u = await person(h);
    await linkSubscription(h, u.userId);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await u.post(PORTAL, { returnPath: '/' })).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('POST /v1/billing/card-retry (MUT-533 D5)', () => {
  const RETRY = '/v1/billing/card-retry';
  const episode = (over: Record<string, unknown> = {}) => ({
    status: 'past_due',
    episode: { invoiceId: 'in_open', attemptCount: 2, nextPaymentAttempt: new Date(NOW.getTime() + DAY), firstFailedAt: new Date(NOW.getTime() - DAY), needsAuthentication: false, ...over },
  });
  async function pastDue(h: Harness, plan: FakePlanGateway, userId: string) {
    await linkSubscription(h, userId, 'past_due');
    const { subscriptions } = await h.store.billing.summaryOf(userId);
    plan.failedPayments.set(subscriptions[0]!.stripeSubscriptionId, episode());
  }

  it('back from the card form, pays the open invoice on the new card once, audited; the answer says it went through', async () => {
    const plan = new FakePlanGateway();
    const h = harness({ plan });
    const u = await person(h);
    await pastDue(h, plan, u.userId);
    const res = await u.post(RETRY, {});
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ outcome: 'paid', hostedInvoiceUrl: null });
    expect(plan.retries).toEqual([{ invoiceId: 'in_open', attemptCount: 2 }]);
    expect((await billingAudit(h, u.personalId)).map((e) => [e.action, e.metadata])).toEqual([['billing.payment_retried', { outcome: 'paid' }]]);
  });

  it('a declined card or a bank that wants a confirmation is an answer, not an error', async () => {
    const plan = new FakePlanGateway();
    const h = harness({ plan });
    const u = await person(h);
    await pastDue(h, plan, u.userId);
    plan.retryOutcome = { outcome: 'needs-action', hostedInvoiceUrl: 'https://invoice.stripe.com/i/acct_1/in_open' };
    expect(await read(await u.post(RETRY, {}))).toEqual({ outcome: 'needs-action', hostedInvoiceUrl: 'https://invoice.stripe.com/i/acct_1/in_open' });
  });

  it('nothing is charged when nothing is due: no plan, a plan that isn’t past due, or no open failed invoice', async () => {
    const plan = new FakePlanGateway();
    const h = harness({ plan });
    const none = await person(h);
    expect(await read(await none.post(RETRY, {}))).toEqual({ outcome: 'nothing-due', hostedInvoiceUrl: null });
    const active = await person(h);
    await linkSubscription(h, active.userId, 'active');
    expect(await read(await active.post(RETRY, {}))).toEqual({ outcome: 'nothing-due', hostedInvoiceUrl: null });
    const settled = await person(h);
    await linkSubscription(h, settled.userId, 'past_due');
    const { subscriptions } = await h.store.billing.summaryOf(settled.userId);
    plan.failedPayments.set(subscriptions[0]!.stripeSubscriptionId, { status: 'past_due', episode: null });
    expect(await read(await settled.post(RETRY, {}))).toEqual({ outcome: 'nothing-due', hostedInvoiceUrl: null });
    expect(plan.retries).toEqual([]);
  });

  it('signed out is 401', async () => {
    const h = harness({ plan: new FakePlanGateway() });
    expect((await h.app.request(RETRY, { method: 'POST', headers: { 'content-type': 'application/json', ...SAME_ORIGIN }, body: '{}' })).status).toBe(401);
  });
});

describe('the come-back offer in Billing and at Checkout (MUT-534 D12–D14)', () => {
  const comeback = () => {
    const h = harness();
    h.checkout.withComebackCoupon();
    return h;
  };
  /** A paid Freelancer plan Stripe ended `daysAgo` days ago, mirrored; `offered`: the job mailed a stage (the record that opens it). */
  async function lapsed(h: Harness, userId: string, opts: { daysAgo?: number; offered?: boolean } = {}) {
    const customer = `cus_${++seq}`;
    await h.store.billing.saveAccount({ stripeCustomerId: customer, userId, country: 'IL', currency: 'ILS', at: NOW, linkAudit: [] });
    const sub = `sub_${++seq}`;
    const endedAt = new Date(NOW.getTime() - (opts.daysAgo ?? 35) * DAY);
    await h.store.billing.saveSubscription({ stripeCustomerId: customer, stripeSubscriptionId: sub, tier: 'FREELANCER', organizationId: null, status: 'canceled', currentPeriodEnd: endedAt, cancelAtPeriodEnd: false, priceLookupKey: 'freelancer_list_monthly_ils', founderUntil: null, endedAt, stripeUpdatedAt: NOW, at: NOW, audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null } });
    if (opts.offered !== false) await h.store.billing.claimRetentionEvent({ userId, stripeSubscriptionId: sub, kind: 'COMEBACK_OFFERED', reason: 'day-30', months: null, startsAt: null, endsAt: null, at: NOW });
    h.checkout.stripeSubscriptions.set(customer, [{ status: 'canceled', currentPeriodEnd: endedAt }]);
    return customer;
  }

  it('GET says what the first month and first year back cost, per currency, only once the job has offered it', async () => {
    const h = comeback();
    const u = await person(h);
    await lapsed(h, u.userId, { offered: false });
    expect((await read(await u.get())).comeback).toBeNull();
    const v = await person(h);
    await lapsed(h, v.userId);
    expect((await read(await v.get())).comeback).toMatchObject({ id: 'comeback-2026', firstMonth: { ILS: 1900 }, listMonth: { ILS: 3900 }, firstYear: { ILS: 37000 }, listYear: { ILS: 39000 } });
  });

  it('a monthly Checkout carries the come-back coupon (read fresh), names it in the metadata and the pay-page line, audited', async () => {
    const h = comeback();
    const u = await person(h);
    await lapsed(h, u.userId);
    const res = await u.post(CHECKOUT, checkoutBody({ expectedOffer: 'comeback-2026' }));
    expect(res.status).toBe(200);
    const params = h.checkout.checkoutSessions.at(-1)!;
    expect(params.discounts).toEqual([{ coupon: 'mtb3a_comeback_first_month_ils' }]);
    expect(params.subscription_data).toMatchObject({ metadata: { mutaba3a_offer: 'comeback-2026' } });
    const message = (params.custom_text?.submit as { message: string } | undefined)?.message ?? '';
    expect(message).toContain('عرض العودة: \u2068₪19\u2069 لشهرك الأول، ثم \u2068₪39\u2069 شهريًا.');
    expect(message).toContain('Welcome-back offer: \u2068₪19\u2069 for your first month, then \u2068₪39\u2069 a month.');
    expect(h.checkout.couponReads).toContain('fresh:mtb3a_comeback_first_month_ils');
    expect((await billingAudit(h, u.personalId)).at(-1)!.metadata).toMatchObject({ offer: 'comeback-2026' });
  });

  it('a dollar Checkout carries the dollar coupon (Stripe takes an amount off only in the coupon’s own currency)', async () => {
    const h = comeback();
    const u = await person(h);
    await lapsed(h, u.userId);
    expect((await u.post(CHECKOUT, checkoutBody({ country: 'GB', expectedOffer: 'comeback-2026' }))).status).toBe(200);
    expect(h.checkout.checkoutSessions.at(-1)!.discounts).toEqual([{ coupon: 'mtb3a_comeback_first_month_usd' }]);
  });

  it('a yearly Checkout takes the same amount off its first invoice', async () => {
    const h = comeback();
    const u = await person(h);
    await lapsed(h, u.userId);
    expect((await u.post(CHECKOUT, checkoutBody({ interval: 'year', expectedOffer: 'comeback-2026' }))).status).toBe(200);
    const params = h.checkout.checkoutSessions.at(-1)!;
    expect(params.discounts).toEqual([{ coupon: 'mtb3a_comeback_first_month_ils' }]);
    expect((params.custom_text?.submit as { message: string }).message).toContain('Welcome-back offer: \u2068₪370\u2069 for your first year, then \u2068₪390\u2069 a year.');
  });

  it('never twice: Stripe already holding a paid subscription that carried it is full price, and a stale drawer gets 409 OFFER_ENDED', async () => {
    const h = comeback();
    const u = await person(h);
    const customer = await lapsed(h, u.userId);
    h.checkout.stripeSubscriptions.set(customer, [{ status: 'canceled', currentPeriodEnd: NOW, offerId: 'comeback-2026' }]);
    const res = await u.post(CHECKOUT, checkoutBody({ expectedOffer: 'comeback-2026' }));
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toEqual({ reason: 'OFFER_ENDED', offer: 'comeback-2026' });
    expect((await u.post(CHECKOUT, checkoutBody())).status).toBe(200);
    expect(h.checkout.checkoutSessions.at(-1)).not.toHaveProperty('discounts');
  });

  it('a lapse too recent, or no coupon in Stripe, is full price', async () => {
    const h = comeback();
    const u = await person(h);
    await lapsed(h, u.userId, { daysAgo: 10 });
    expect((await read(await u.get())).comeback).toBeNull();
    expect((await u.post(CHECKOUT, checkoutBody())).status).toBe(200);
    expect(h.checkout.checkoutSessions.at(-1)).not.toHaveProperty('discounts');
    const none = harness();
    const v = await person(none);
    await lapsed(none, v.userId);
    expect((await read(await v.get())).comeback).toBeNull();
  });
});


// MUT-735 (ADR-281): this month's usage against the payer's limits, with the 80% / 90% levels.
describe('GET /v1/billing usage (MUT-735)', () => {
  const grantTier = (h: Harness, userId: string, tier: 'SOLO' | 'BUSINESS') =>
    h.store.billing.createGrant({ id: randomUUID(), userId, organizationId: null, tier, reason: 'usage test', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
  const count = (h: Harness, userId: string, kind: 'DOCUMENT_ISSUED' | 'SCAN', n: number, month = '2026-11') =>
    Promise.all(
      Array.from({ length: n }, () =>
        h.store.usage.record({ occurredAt: NOW, month, subjectKey: `user:${userId}`, actorUserId: userId, organizationId: null, kind, detail: kind === 'SCAN' ? 'LIBRARY' : 'TAX_INVOICE', plan: 'solo', door: 'PORTAL', entityKey: randomUUID() }, null),
      ),
    );

  it('Solo: documents 41 of 50 is near, scans 92 of 100 a nudge; one business allowed, no number of partners (MUT-2634)', async () => {
    const h = harness();
    const u = await person(h);
    await grantTier(h, u.userId, 'SOLO');
    await count(h, u.userId, 'DOCUMENT_ISSUED', 41);
    await count(h, u.userId, 'SCAN', 92);
    // Last month's count is not this month's.
    await count(h, u.userId, 'DOCUMENT_ISSUED', 3, '2026-10');
    expect((await read(await u.get())).usage).toEqual({
      month: '2026-11',
      resetsOn: '2026-12-01',
      plan: 'solo',
      meters: [
        { meter: 'documents', used: 41, limit: 50, level: 'near' },
        { meter: 'scans', used: 92, limit: 100, level: 'nudge' },
      ],
      businesses: { used: 0, limit: 1 },
      partners: { limit: null },
    });
  });

  it('at the cap the level is at_cap; the owned business profiles are counted, the personal one never', async () => {
    const h = harness();
    const u = await person(h);
    await grantTier(h, u.userId, 'BUSINESS');
    await count(h, u.userId, 'DOCUMENT_ISSUED', 250);
    const created = await h.store.organizations.createOwned(u.userId, { name: 'Studio', slug: `studio-${randomUUID().slice(0, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: NOW }, 10, { actorId: u.userId, requestId: null });
    expect(created.kind).toBe('created');
    const usage = (await read(await u.get())).usage;
    expect(usage.meters[0]).toEqual({ meter: 'documents', used: 250, limit: 250, level: 'at_cap' });
    expect(usage.businesses).toEqual({ used: 1, limit: 3 });
    expect(usage.partners).toEqual({ limit: null });
  });
});
