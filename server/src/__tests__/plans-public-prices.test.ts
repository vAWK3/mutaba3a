import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { parseBillingCountries } from '../billing/checkout.js';
import { billingTaxes } from '../billing/jurisdictions/index.js';
import type { CouponFact } from '../billing/offer.js';
import { FakeCheckoutGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';

/**
 * MUT-365 (prices on the site): GET /v1/plans carries each paid plan's list prices from the Stripe catalog, before VAT,
 * whether or not plans are on sale (Basel 2026-12-07: public prices are wanted), and the launch offer while its coupon
 * runs and plans are on sale. The website reads it from another origin, so it is CORS-open like /v1/self-service.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
const NOW = new Date('2026-12-07T09:00:00Z');
const HOUR = 3_600_000;
const REDEEM_BY = new Date('2027-02-21T22:59:00.000Z');
const LAUNCH = 'mtb3a_launch_yearly_plans_2026';
const PLAN_PRODUCTS = ['prod_solo', 'prod_business', 'prod_firm'];
const COUNTRIES = parseBillingCountries({ consumerCountries: '*', customTaxIdCountries: ['IL', 'JO'] });

function launchCoupon(over: Partial<CouponFact> = {}): CouponFact {
  return { id: LAUNCH, valid: true, percentOff: 50, amountOff: null, amountOffIn: { ILS: null, USD: null }, duration: 'once', durationInMonths: null, redeemBy: REDEEM_BY, appliesToProducts: PLAN_PRODUCTS, ...over };
}

function harness({ sales = true, stripe = true, launch = true, now = NOW, on = [] }: { on?: string[]; sales?: boolean; stripe?: boolean; launch?: boolean; now?: Date } = {}) {
  const checkout = new FakeCheckoutGateway().withGaPrices().withPlanPrices();
  if (launch) checkout.coupons.set(LAUNCH, launchCoupon());
  const webhooks = new FakeStripeGateway(() => NOW);
  const app = createApp({
    store: new MemoryLedgerStore({ starterPlan: true }),
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: 'test-admin-token-with-at-least-32-characters',
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => now,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60, absoluteHours: 24, secureCookie: true, trustedProxyHops: 1 },
    paymentsOpen: true,
    ...(stripe ? { stripe: { webhookGateway: webhooks, reconcileGateway: webhooks, checkoutGateway: checkout } } : {}),
    billingCountries: COUNTRIES,
    planSales: sales,
    billingTaxes: billingTaxes(on),
  });
  return { app, checkout };
}

const plansOf = async (h: ReturnType<typeof harness>) => (await read(await h.app.request('/v1/plans'))).plans as Loose[];
const planOf = (plans: Loose[], name: string) => plans.find((p) => p.plan === name);

describe('MUT-365 GET /v1/plans prices', () => {
  it('MUT-2740: says which countries’ tax this server adds, and changes no price for it', async () => {
    const [off, on] = await Promise.all([[], ['IL']].map(async (codes) => read(await harness({ on: codes }).app.request('/v1/plans'))));
    expect(off!.vatRates).toEqual([]);
    expect(on!.vatRates).toEqual([{ country: 'IL', percent: 18 }]);
    expect(on!.plans).toEqual(off!.plans);
  });

  it('carries each paid plan’s monthly and yearly list price per currency, before VAT; Starter has none', async () => {
    const plans = await plansOf(harness());
    expect(planOf(plans, 'starter').prices).toBeNull();
    expect(planOf(plans, 'solo').prices).toEqual({ ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } });
    expect(planOf(plans, 'business').prices).toEqual({ ILS: { month: 8900, year: 89000 }, USD: { month: 2700, year: 27000 } });
    expect(planOf(plans, 'firm').prices).toEqual({ ILS: { month: 24900, year: 249000 }, USD: { month: 7500, year: 75000 } });
  });

  it('shows the prices even while plans are not on sale (public prices), but no launch offer then', async () => {
    const plans = await plansOf(harness({ sales: false }));
    expect(planOf(plans, 'solo').prices).toEqual({ ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } });
    for (const p of plans) expect(p.launch).toBeNull();
  });

  it('MUT-2630: the plan on sale carries the vendored catalog’s price in force, whatever Stripe holds', async () => {
    const h = harness({ now: new Date('2026-12-29T09:00:00Z') });
    h.checkout.prices.set('solo_list_monthly_ils', { ...h.checkout.prices.get('solo_list_monthly_ils')!, unitAmount: 4900 });
    expect(planOf(await plansOf(h), 'solo').prices).toEqual({ ILS: { month: 3900, year: 42900 }, USD: { month: 1200, year: 13200 } });
  });

  it('MUT-2630: only Starter and the per-business plan are on sale', async () => {
    const plans = await plansOf(harness());
    expect(plans.map((p) => [p.plan, p.onSale])).toEqual([['starter', true], ['solo', true], ['business', false], ['firm', false]]);
  });

  it('a currency without both prices is null for that plan', async () => {
    const h = harness();
    h.checkout.prices.delete('firm_list_yearly_usd');
    const firm = planOf(await plansOf(h), 'firm');
    expect(firm.prices).toEqual({ ILS: { month: 24900, year: 249000 }, USD: null });
  });

  it('answers 200 with no prices when the catalog cannot be read, or with no Stripe on the server', async () => {
    const failing = harness();
    failing.checkout.failPricesNext();
    const res = await failing.app.request('/v1/plans');
    expect(res.status).toBe(200);
    for (const p of (await read(res)).plans) {
      if (p.plan !== 'solo') expect(p.prices).toBeNull();
      expect(p.launch).toBeNull();
    }
    for (const p of await plansOf(harness({ stripe: false }))) {
      if (p.plan !== 'solo') expect(p.prices).toBeNull();
      expect(p.launch).toBeNull();
    }
  });

  it('is readable from the website’s origin (CORS-open, no credentials)', async () => {
    const res = await harness().app.request('/v1/plans', { headers: { origin: 'https://website.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('the ETag covers the prices', async () => {
    const h = harness();
    const etag = (await h.app.request('/v1/plans')).headers.get('etag')!;
    h.checkout.prices.set('business_list_monthly_ils', { ...h.checkout.prices.get('business_list_monthly_ils')!, unitAmount: 4900 });
    const again = await h.app.request('/v1/plans', { headers: { 'if-none-match': etag } });
    expect(again.status).toBe(200);
  });
});

describe('MUT-365 GET /v1/plans launch offer (MUT-525, ADR-340)', () => {
  it('carries the launch offer on each paid plan while its coupon runs: percent, end, first-year price per currency', async () => {
    const plans = await plansOf(harness());
    expect(planOf(plans, 'starter').launch).toBeNull();
    expect(planOf(plans, 'solo').launch).toEqual({ id: 'launch-plans-2026', percentOff: 50, endsAt: new Date(REDEEM_BY.getTime() - HOUR).toISOString(), firstYear: { ILS: 19500, USD: 6000 } });
    expect(planOf(plans, 'business').launch.firstYear).toEqual({ ILS: 44500, USD: 13500 });
    expect(planOf(plans, 'firm').launch.firstYear).toEqual({ ILS: 124500, USD: 37500 });
  });

  it('has no launch offer once the coupon’s redeem-by has passed, or without the coupon', async () => {
    const ended = harness();
    ended.checkout.coupons.set(LAUNCH, launchCoupon({ redeemBy: new Date(NOW.getTime() + HOUR / 2) }));
    for (const p of await plansOf(ended)) expect(p.launch).toBeNull();
    for (const p of await plansOf(harness({ launch: false }))) expect(p.launch).toBeNull();
  });

  it('a coupon read failure hides the offer and keeps the prices', async () => {
    const h = harness();
    h.checkout.failCoupons();
    const solo = planOf(await plansOf(h), 'solo');
    expect(solo.launch).toBeNull();
    expect(solo.prices.ILS.year).toBe(39000);
  });
});
