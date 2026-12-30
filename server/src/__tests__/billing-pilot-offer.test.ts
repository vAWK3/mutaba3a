import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { parseBillingCountries } from '../billing/checkout.js';
import { IL_ON } from '../billing/jurisdictions/__tests__/fake-layer.js';
import type { CouponFact } from '../billing/offer.js';
import { FakeCheckoutGateway, FakePlanGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

// Business and Firm are closed (PLANS_ON_SALE); these cases keep the machinery between plans tested as if they were open.
vi.mock('../billing/plans.js', async (original) => ({ ...(await original<object>()), PLANS_ON_SALE: ['solo', 'business', 'firm'] }));

/**
 * MUT-1105 (epic MUT-1101, ADR-388, plan T13): the pilot offer through the real app (memory store, Stripe's doors faked,
 * coupons as `billing:plans` makes them in the sandbox). A tester's yearly plan Checkout carries
 * `mtb3a_pilot_yearly_plans_50` until their own pilot's end − 1 h, after the public launch has closed; nobody else gets
 * it; monthly stays at the list price; one discount; a second Checkout replaces the first.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const COUNTRIES = parseBillingCountries({ consumerCountries: '*', customTaxIdCountries: ['IL', 'JO'] });
const CHECKOUT = '/v1/billing/checkout-session';
const IL = { country: 'IL', line1: 'Az-Zahra St. 18', city: 'Jerusalem', postalCode: '9100000' };
const PLAN_PRODUCTS = ['prod_solo', 'prod_business', 'prod_firm'];
const LAUNCH = 'mtb3a_launch_yearly_plans_2026';
const PILOT = 'mtb3a_pilot_yearly_plans_50';
const PILOT_OFFER = 'pilot-plans-2026';
const LAUNCH_REDEEM_BY = new Date('2027-02-21T22:59:00.000Z');
const PILOT_REDEEM_BY = new Date('2027-12-31T21:59:00.000Z');
/** The grant was made on 29 Dec 2026 and ends 27 Feb 2027 23:59:59 Jerusalem (UTC+2). */
const GRANTED = new Date('2026-12-29T09:00:00.000Z');
const ENDS = new Date('2027-02-27T21:59:59.000Z');
const WINDOW_ENDS = new Date(ENDS.getTime() - HOUR);
/** 22:00 Jerusalem on the last day: the public launch has closed, the tester's window hasn't. */
const LAST_EVENING = new Date('2027-02-27T20:00:00.000Z');
const PILOT_GRANT = { tier: 'BUSINESS', reason: 'pilot dec-2026', cohort: 'dec-2026' } as const;

const percentCoupon = (id: string, redeemBy: Date, over: Partial<CouponFact> = {}): CouponFact => ({
  id, valid: true, percentOff: 50, amountOff: null, amountOffIn: { ILS: null, USD: null }, duration: 'once', durationInMonths: null, redeemBy, appliesToProducts: PLAN_PRODUCTS, ...over,
});

function harness(options: { pilotEnd?: boolean } = {}) {
  const store = new MemoryLedgerStore({ starterPlan: true });
  store.setPilotEnd(options.pilotEnd ?? true);
  const clock = { now: GRANTED };
  const now = () => clock.now;
  const checkout = new FakeCheckoutGateway().withGaPrices().withPlanPrices();
  checkout.coupons.set(LAUNCH, percentCoupon(LAUNCH, LAUNCH_REDEEM_BY));
  checkout.coupons.set(PILOT, percentCoupon(PILOT, PILOT_REDEEM_BY));
  const stripe = new FakeStripeGateway(now);
  const logger = pino({ level: 'silent' });
  const outbox = new MemoryMailTransport(now);
  const mailer = createMailer({ transport: outbox, store, logger, now, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 50 } });
  const app = createApp({
    store,
    logger,
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN['x-admin-token'],
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now,
    mailer,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
    paymentsOpen: true,
    stripe: { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway: checkout, planGateway: new FakePlanGateway() },
    billingCountries: COUNTRIES,
    billingTaxes: IL_ON,
    planSales: true,
    billingSessionLimiter: new SlidingWindowRateLimiter(1_000_000),
  });
  return { app, store, checkout, clock };
}
type Harness = ReturnType<typeof harness>;

async function person(h: Harness) {
  const email = `pilot${++seq}@studio.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
  const res = await h.app.request('/v1/sessions', { method: 'POST', headers: { 'content-type': 'application/json', ...SAME_ORIGIN }, body: JSON.stringify({ email, password: created.password }) });
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const headers = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  const send = (method: string, path: string, body?: unknown) =>
    h.app.request(path, { method, headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': `idem-key-1105-${++seq}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { userId: created.user.id as string, personalId: created.personalProfile.id as string, send, billing: async () => read(await h.app.request('/v1/billing', { headers })) };
}

const grantPilot = async (h: Harness, userId: string, expiresAt = ENDS) => {
  const res = await h.app.request('/admin/v1/billing/grants', { method: 'POST', headers: { 'content-type': 'application/json', ...ADMIN }, body: JSON.stringify({ ...PILOT_GRANT, userId, expiresAt: expiresAt.toISOString() }) });
  expect(res.status).toBe(201);
  return (await read(res)) as { id: string };
};

/** A tester with a running pilot, the clock moved to `at`. */
async function tester(h: Harness, at = LAST_EVENING) {
  const t = await person(h);
  await grantPilot(h, t.userId);
  h.clock.now = at;
  return t;
}

const checkoutBody = (over: Record<string, unknown> = {}) => ({ interval: 'year', country: 'IL', buyer: 'person', returnPath: '/', plan: 'business', address: IL, ...over });
const lastSession = (h: Harness) => h.checkout.checkoutSessions.at(-1)!;
const businessPlan = (billing: Loose) => (billing.plans as Loose[]).find((p) => p.plan === 'business');

describe('GET /v1/billing: the tester’s own offer (MUT-1105)', () => {
  it('a tester on their last evening, after the public launch closed: plans[].pilotOffer and the launch fields carry it, ending at their own end − 1 h', async () => {
    const h = harness();
    const t = await tester(h);
    const billing = await t.billing();
    for (const plan of billing.plans as Loose[]) {
      expect(plan.pilotOffer).toEqual({ id: PILOT_OFFER, percentOff: 50, endsAt: WINDOW_ENDS.toISOString() });
      // The existing Subscribe step shows it as it shows the launch: half the yearly price in the first year.
      expect(plan.launch).toEqual({ id: PILOT_OFFER, firstYear: { ILS: plan.catalog.ILS.year / 2, USD: plan.catalog.USD.year / 2 } });
    }
    expect(billing.offer).toMatchObject({ id: PILOT_OFFER, percentOff: 50, interval: 'year', eligible: true, endsAt: WINDOW_ENDS.toISOString() });
  });

  it('someone with no pilot: pilotOffer null, the pilot coupon never read; the launch is gone after 21 Feb', async () => {
    const h = harness();
    const other = await person(h);
    h.clock.now = LAST_EVENING;
    const billing = await other.billing();
    for (const plan of billing.plans as Loose[]) {
      expect(plan.pilotOffer).toBeUndefined();
      expect(plan.launch).toBeNull();
    }
    expect(billing.offer).toBeNull();
    expect(h.checkout.couponReads.some((r) => r.endsWith(PILOT))).toBe(false);
  });

  it('PILOT_END off: no pilotOffer field, the launch as before', async () => {
    const h = harness({ pilotEnd: false });
    const t = await tester(h, new Date('2027-02-10T08:00:00.000Z'));
    const plan = businessPlan(await t.billing());
    expect(plan).not.toHaveProperty('pilotOffer');
    expect(plan.launch.id).toBe('launch-plans-2026');
    expect(h.checkout.couponReads.some((r) => r.endsWith(PILOT))).toBe(false);
  });

  it('while both run (before 21 Feb) the tester sees one offer: the pilot’s', async () => {
    const h = harness();
    const t = await tester(h, new Date('2027-02-10T08:00:00.000Z'));
    const billing = await t.billing();
    expect(businessPlan(billing).launch.id).toBe(PILOT_OFFER);
    expect(billing.offer.id).toBe(PILOT_OFFER);
  });

  it('in the grace after the end: no pilot, no offer', async () => {
    const h = harness();
    const t = await tester(h, new Date(ENDS.getTime() + 2 * DAY));
    const plan = businessPlan(await t.billing());
    // The field is nullable and optional: no offer reads as absent or null.
    expect(plan.pilotOffer ?? null).toBeNull();
    expect(plan.launch).toBeNull();
  });
});

describe('POST /v1/billing/checkout-session with the pilot offer (MUT-1105)', () => {
  it('AC1: a tester paying before their end gets the 50% coupon on a yearly plan; the subscription carries the offer', async () => {
    const h = harness();
    const t = await tester(h);
    const res = await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }));
    expect(res.status).toBe(200);
    const session = lastSession(h);
    expect((session.line_items as Loose)[0].price).toBe('price_business_y_ils');
    // Applied by the server as a discount: never a promotion code anyone could type or pass on.
    expect(session.discounts).toEqual([{ coupon: PILOT }]);
    expect(session).not.toHaveProperty('allow_promotion_codes');
    expect(session.subscription_data?.metadata).toMatchObject({ mutaba3a_offer: PILOT_OFFER, mutaba3a_plan: 'business' });
    expect((session.custom_text as Loose)?.submit?.message ?? '').toContain('₪445');
    // A fresh coupon read decides, never the GET's cache.
    expect(h.checkout.couponReads).toContain(`fresh:${PILOT}`);
  });

  it('applies it with no `expectedOffer` too (an eligible tester never pays more than the drawer showed)', async () => {
    const h = harness();
    const t = await tester(h);
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    expect(lastSession(h).discounts).toEqual([{ coupon: PILOT }]);
  });

  it('AC2: refused from the window’s end (end − 1 h, 22:59:59 Jerusalem): 409 OFFER_ENDED and no Checkout; asked again, the full price', async () => {
    const h = harness();
    const t = await tester(h, WINDOW_ENDS);
    const res = await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }));
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toEqual({ reason: 'OFFER_ENDED', offer: PILOT_OFFER });
    expect(h.checkout.checkoutSessions).toHaveLength(0);
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    expect(lastSession(h).discounts).toBeUndefined();
  });

  it('AC2: one second before the window’s end it still applies', async () => {
    const h = harness();
    const t = await tester(h, new Date(WINDOW_ENDS.getTime() - 1000));
    expect((await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }))).status).toBe(200);
    expect(lastSession(h).discounts).toEqual([{ coupon: PILOT }]);
  });

  it('AC2: after the end (in the grace) refused', async () => {
    const h = harness();
    const t = await tester(h, new Date(ENDS.getTime() + DAY));
    expect((await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }))).status).toBe(409);
  });

  it('AC3: someone with no pilot can’t use it: 409 OFFER_ENDED, the pilot coupon never read', async () => {
    const h = harness();
    const other = await person(h);
    h.clock.now = LAST_EVENING;
    const res = await other.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }));
    expect(res.status).toBe(409);
    expect(h.checkout.couponReads.some((r) => r.endsWith(PILOT))).toBe(false);
  });

  it('AC3: a co-owner of the tester’s business has no pilot of their own: no pilot offer', async () => {
    const h = harness();
    const t = await person(h);
    const partner = await person(h);
    const studio = await t.send('POST', '/v1/profiles', { name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    expect(studio.status).toBe(201);
    const studioId = (await read(studio)).id as string;
    const audit = { organizationId: studioId, actorType: 'ADMIN' as const, actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: partner.userId, requestId: 'test' };
    expect((await h.store.memberships.grantOwner(partner.userId, studioId, h.clock.now, 3, audit)).kind).toBe('granted');
    await grantPilot(h, t.userId);
    h.clock.now = LAST_EVENING;
    expect(businessPlan(await partner.billing()).pilotOffer ?? null).toBeNull();
    expect((await partner.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }))).status).toBe(409);
    // The creator still gets theirs.
    expect(businessPlan(await t.billing()).pilotOffer?.id).toBe(PILOT_OFFER);
  });

  it('a revoked pilot: no offer', async () => {
    const h = harness();
    const t = await person(h);
    const grant = await grantPilot(h, t.userId);
    expect((await h.app.request(`/admin/v1/billing/grants/${grant.id}`, { method: 'DELETE', headers: ADMIN })).status).toBe(200);
    h.clock.now = LAST_EVENING;
    expect((await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }))).status).toBe(409);
  });

  it('AC4: monthly stays at the normal price', async () => {
    const h = harness();
    const t = await tester(h);
    expect((await t.send('POST', CHECKOUT, checkoutBody({ interval: 'month' }))).status).toBe(200);
    expect(lastSession(h).discounts).toBeUndefined();
    expect(h.checkout.couponReads.some((r) => r.endsWith(PILOT))).toBe(false);
  });

  it('one discount: before 21 Feb, with the launch also open, only the pilot coupon', async () => {
    const h = harness();
    const t = await tester(h, new Date('2027-02-10T08:00:00.000Z'));
    expect((await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }))).status).toBe(200);
    expect(lastSession(h).discounts).toEqual([{ coupon: PILOT }]);
    // The drawer that still showed the launch gets OFFER_ENDED rather than a silent swap.
    expect((await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: 'launch-plans-2026' }))).status).toBe(409);
  });

  it('already paid once (Stripe holds a subscription that took money): no pilot offer', async () => {
    const h = harness();
    const t = await tester(h);
    await h.store.billing.saveAccount({ stripeCustomerId: 'cus_paid', userId: t.userId, country: 'IL', currency: 'ILS', at: h.clock.now, linkAudit: [] });
    h.checkout.stripeSubscriptions.set('cus_paid', [{ status: 'canceled', currentPeriodEnd: new Date('2026-06-01T00:00:00.000Z') }]);
    expect((await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }))).status).toBe(409);
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    expect(lastSession(h).discounts).toBeUndefined();
  });

  it('idempotent: a second Checkout replaces the first (one payable at a time); once subscribed, ALREADY_SUBSCRIBED', async () => {
    const h = harness();
    const t = await tester(h);
    expect((await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }))).status).toBe(200);
    expect((await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }))).status).toBe(200);
    expect(h.checkout.checkoutSessions.map((s) => s.discounts)).toEqual([[{ coupon: PILOT }], [{ coupon: PILOT }]]);
    expect(h.checkout.expiredCheckouts).toBe(1);
    // The webhook mirrored the paid subscription with its offer.
    const customer = String(lastSession(h).customer);
    await h.store.billing.saveAccount({ stripeCustomerId: customer, userId: t.userId, country: 'IL', currency: 'ILS', at: h.clock.now, linkAudit: [] });
    await h.store.billing.saveSubscription({
      stripeCustomerId: customer, stripeSubscriptionId: `sub_${randomUUID()}`, tier: 'BUSINESS', organizationId: null, status: 'active', currentPeriodEnd: new Date(h.clock.now.getTime() + 365 * DAY),
      cancelAtPeriodEnd: false, priceLookupKey: 'business_list_yearly_ils', founderUntil: null, offerId: PILOT_OFFER, stripeUpdatedAt: h.clock.now, at: h.clock.now, audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
    });
    h.checkout.stripeSubscriptions.set(customer, [{ status: 'active', currentPeriodEnd: new Date(h.clock.now.getTime() + 365 * DAY), offerId: PILOT_OFFER }]);
    const again = await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }));
    expect(again.status).toBe(409);
    expect((await read(again)).error.details.reason).toBe('ALREADY_SUBSCRIBED');
    // Paying ends the pilot view: no pilot, no offer, the subscription says which offer it carried.
    const billing = await t.billing();
    expect(billing.pilot).toBeNull();
    expect(billing.subscription.offer).toEqual({ id: PILOT_OFFER, kind: 'launch' });
  });

  it('the pilot coupon unreadable: no pilot offer (the Checkout falls back, never fails)', async () => {
    const h = harness();
    const t = await tester(h);
    h.checkout.coupons.delete(PILOT);
    expect((await t.send('POST', CHECKOUT, checkoutBody({ expectedOffer: PILOT_OFFER }))).status).toBe(409);
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    expect(lastSession(h).discounts).toBeUndefined();
  });
});

describe('POST /v1/billing/checkout-session: a tester who pays mid-pilot starts billing when the pilot ends (MUT-1138)', () => {
  const ENDS_SECONDS = Math.floor(ENDS.getTime() / 1000);

  it('subscribing 10 days before the end: trial_end is the pilot’s end, the pilot offer still applies', async () => {
    const h = harness();
    const t = await tester(h, new Date(ENDS.getTime() - 10 * DAY));
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    const session = lastSession(h);
    expect(session.subscription_data?.trial_end).toBe(ENDS_SECONDS);
    expect(session.discounts).toEqual([{ coupon: PILOT }]);
  });

  it('a monthly plan (no offer) also starts at the pilot’s end', async () => {
    const h = harness();
    const t = await tester(h, new Date(ENDS.getTime() - 10 * DAY));
    expect((await t.send('POST', CHECKOUT, checkoutBody({ interval: 'month' }))).status).toBe(200);
    const session = lastSession(h);
    expect(session.subscription_data?.trial_end).toBe(ENDS_SECONDS);
    expect(session.discounts).toBeUndefined();
  });

  it('less than 48 h before the end (Stripe’s minimum): billing starts now, no trial_end', async () => {
    const h = harness();
    const t = await tester(h, new Date(ENDS.getTime() - 47 * HOUR));
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    expect(lastSession(h).subscription_data).not.toHaveProperty('trial_end');
  });

  it('exactly 48 h before the end it is carried', async () => {
    const h = harness();
    const t = await tester(h, new Date(ENDS.getTime() - 48 * HOUR));
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    expect(lastSession(h).subscription_data?.trial_end).toBe(ENDS_SECONDS);
  });

  it('in the grace after the end: billing starts now', async () => {
    const h = harness();
    const t = await tester(h, new Date(ENDS.getTime() + 2 * DAY));
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    expect(lastSession(h).subscription_data).not.toHaveProperty('trial_end');
  });

  it('a non-tester gets no trial_end', async () => {
    const h = harness();
    const t = await person(h);
    h.clock.now = new Date(ENDS.getTime() - 10 * DAY);
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    expect(lastSession(h).subscription_data).not.toHaveProperty('trial_end');
  });

  it('with PILOT_END off nothing changes: billing starts now', async () => {
    const h = harness({ pilotEnd: false });
    const t = await tester(h, new Date(ENDS.getTime() - 10 * DAY));
    expect((await t.send('POST', CHECKOUT, checkoutBody())).status).toBe(200);
    expect(lastSession(h).subscription_data).not.toHaveProperty('trial_end');
  });
});
