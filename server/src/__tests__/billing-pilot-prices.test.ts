import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { parseBillingCountries } from '../billing/checkout.js';
import { StripeGatewayError } from '../billing/stripe/gateway.js';
import { FakeCheckoutGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-761 (epic MUT-751, amends ADR-330): the Pilot panel's prices are the ones Checkout charges. With plans on sale
 * (PLAN_CHECKOUT) and the catalog readable, `pilot.plans` carries the catalog's monthly list prices and
 * `pricesExpected` is false; otherwise the shipped file's prices, still Expected. No extra provider call either way.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const NOW = new Date('2026-12-02T09:00:00Z');
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const COUNTRIES = parseBillingCountries({ consumerCountries: '*', customTaxIdCountries: ['IL', 'JO'] });
const FILE_PRICES = [
  { plan: 'solo', expectedMonthly: { ILS: 3900, USD: 1200 } },
  { plan: 'business', expectedMonthly: { ILS: 8900, USD: 2700 } },
  { plan: 'firm', expectedMonthly: { ILS: 24900, USD: 7500 } },
];

function harness({ sales = true }: { sales?: boolean } = {}) {
  const store = new MemoryLedgerStore({ starterPlan: true });
  const checkout = new FakeCheckoutGateway().withGaPrices().withPlanPrices();
  // A Business price the file doesn't have, so a match can only come from the catalog.
  checkout.prices.set('business_list_monthly_ils', { ...checkout.prices.get('business_list_monthly_ils')!, unitAmount: 9900 });
  const stripe = new FakeStripeGateway(() => NOW);
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
    paymentsOpen: true,
    stripe: { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway: checkout },
    billingCountries: COUNTRIES,
    planSales: sales,
  });
  return { app, checkout };
}
type Harness = ReturnType<typeof harness>;

async function tester(h: Harness, { pilot = true }: { pilot?: boolean } = {}) {
  const email = `pilot-prices${++seq}@studio.ps`;
  const created = await provisionUser(h.app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'ar' });
  const userId = created.user.id as string;
  if (pilot) {
    const res = await h.app.request('/admin/v1/billing/grants', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': ADMIN_TOKEN },
      body: JSON.stringify({ tier: 'BUSINESS', reason: 'pilot Nasser & Co', cohort: 'dec-2026', userId }),
    });
    expect(res.status).toBe(201);
  }
  const res = await h.app.request('/v1/sessions', { method: 'POST', headers: { 'content-type': 'application/json', ...SAME_ORIGIN }, body: JSON.stringify({ email, password: created.password }) });
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  return { billing: async () => (await read(await h.app.request('/v1/billing', { headers: { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN } }))) as Loose };
}

const pricesOf = (pilot: Loose) => pilot.plans.map((p: Loose) => ({ plan: p.plan, expectedMonthly: p.expectedMonthly }));

describe('MUT-761 GET /v1/billing pilot prices', () => {
  it('with plans on sale, the pilot shows the catalog’s monthly prices, not Expected, the same ones `plans[]` sells', async () => {
    const h = harness();
    const body = await (await tester(h)).billing();
    expect(body.pilot.pricesExpected).toBe(false);
    expect(pricesOf(body.pilot)).toEqual([
      { plan: 'solo', expectedMonthly: { ILS: 3900, USD: 1200 } },
      { plan: 'business', expectedMonthly: { ILS: 9900, USD: 2700 } },
      { plan: 'firm', expectedMonthly: { ILS: 24900, USD: 7500 } },
    ]);
    for (const sold of body.plans) {
      const shown = body.pilot.plans.find((p: Loose) => p.plan === sold.plan);
      expect(shown.expectedMonthly).toEqual({ ILS: sold.catalog.ILS.month, USD: sold.catalog.USD.month });
      expect(shown.limits).toEqual(sold.limits);
    }
  });

  it('with plans not on sale, the file’s prices, still Expected', async () => {
    const h = harness({ sales: false });
    const body = await (await tester(h)).billing();
    expect(body.pilot.pricesExpected).toBe(true);
    expect(pricesOf(body.pilot)).toEqual(FILE_PRICES);
  });

  it('when the plan catalog can’t be read, the file’s prices, still Expected, and the read still answers', async () => {
    const h = harness();
    const person = await tester(h);
    const lookup = h.checkout.pricesByLookupKey.bind(h.checkout);
    h.checkout.pricesByLookupKey = async (keys) => {
      if (keys.some((k) => k.startsWith('business_'))) throw new StripeGatewayError({ code: null, type: 'StripeAPIError', requestId: 'req_fake', transient: true });
      return lookup(keys);
    };
    const body = await person.billing();
    expect(body.pilot.pricesExpected).toBe(true);
    expect(pricesOf(body.pilot)).toEqual(FILE_PRICES);
  });

  it('when the catalog has no plan prices, the file’s prices, still Expected', async () => {
    const h = harness();
    for (const key of [...h.checkout.prices.keys()]) if (/^(solo|business|firm)_/.test(key)) h.checkout.prices.delete(key);
    const body = await (await tester(h)).billing();
    expect(body.pilot.pricesExpected).toBe(true);
    expect(pricesOf(body.pilot)).toEqual(FILE_PRICES);
  });

  it('asks the provider no more for a pilot than for anyone else', async () => {
    const h = harness();
    const plain = await tester(h, { pilot: false });
    const pilot = await tester(h);
    const calls = async (person: { billing: () => Promise<Loose> }) => {
      const before = h.checkout.calls.length;
      await person.billing();
      return h.checkout.calls.slice(before).filter((c) => c === 'prices').length;
    };
    expect(await calls(pilot)).toBe(await calls(plain));
  });
});
