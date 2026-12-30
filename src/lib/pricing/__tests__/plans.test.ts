import { describe, expect, it, vi } from 'vitest';
import { fetchPlans, firstCurrency, formatPlanPrice, launchSaving, yearlySaving, type PublicPlan } from '../plans';

/** MUT-365: the website's and the /signup picker's plan prices, from GET /v1/plans; no amount lives in page code. */

const SOLO = { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } };
const LAUNCH = { id: 'launch-plans-2026', percentOff: 50, endsAt: '2027-02-21T21:59:00.000Z', firstYear: { ILS: 19500, USD: 6000 } };
const LIMITS = { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100, members: 0 };

function body(over: Partial<Record<string, unknown>> = {}) {
  return {
    plans: [
      { plan: 'starter', limits: { ...LIMITS, documentsPerMonth: 3, scansPerMonth: 12 }, scheduled: [], prices: null, launch: null },
      { plan: 'solo', limits: LIMITS, scheduled: [], prices: SOLO, launch: LAUNCH },
      { plan: 'business', limits: { ...LIMITS, businesses: 3, partners: 2 }, scheduled: [], prices: { ILS: { month: 8900, year: 89000 }, USD: { month: 2700, year: 27000 } }, launch: null },
      { plan: 'firm', limits: { ...LIMITS, businesses: 6, partners: 2, members: 5 }, scheduled: [], prices: { ILS: { month: 24900, year: 249000 }, USD: { month: 7500, year: 75000 } }, launch: null },
    ],
    ...over,
  };
}
const answer = (payload: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(payload), { status }));

describe('yearlySaving', () => {
  it('is monthly × 12 against the yearly price, rounded down so it never overstates', () => {
    expect(yearlySaving(SOLO.ILS)).toEqual({ full: 46800, price: 39000, percent: 16 });
    expect(yearlySaving(SOLO.USD)).toEqual({ full: 14400, price: 12000, percent: 16 });
  });

  it('is none when the year costs as much as twelve months, or more', () => {
    expect(yearlySaving({ month: 1000, year: 12000 })).toBeNull();
    expect(yearlySaving({ month: 1000, year: 13000 })).toBeNull();
  });
});

describe('launchSaving', () => {
  it('is the first year against monthly × 12 (₪195 against ₪468: 58%)', () => {
    expect(launchSaving(SOLO.ILS, 19500)).toEqual({ full: 46800, price: 19500, percent: 58 });
  });
});

describe('firstCurrency', () => {
  it('opens in shekels only in Israel’s time zone', () => {
    expect(firstCurrency('Asia/Jerusalem')).toBe('ILS');
    for (const zone of ['Asia/Hebron', 'Asia/Gaza', 'Europe/London', 'America/New_York', '']) expect(firstCurrency(zone)).toBe('USD');
  });
});

describe('formatPlanPrice', () => {
  it('drops .00 on a whole amount, keeps Latin digits in Arabic, and keeps cents when there are some', () => {
    expect(formatPlanPrice(3900, 'ILS', 'en')).toBe('₪39');
    expect(formatPlanPrice(1200, 'USD', 'en')).toBe('$12');
    expect(formatPlanPrice(1250, 'USD', 'en')).toBe('$12.50');
    expect(formatPlanPrice(39000, 'ILS', 'ar')).toMatch(/390/);
    expect(formatPlanPrice(39000, 'ILS', 'ar')).not.toMatch(/[٠-٩]/);
  });
});

describe('fetchPlans', () => {
  it('reads Starter and the plan on sale, without credentials (MUT-2630)', async () => {
    const fetchFn = answer(body());
    const plans = (await fetchPlans('https://app.example', fetchFn)) as PublicPlan[];
    expect(plans.map((p) => p.plan)).toEqual(['starter', 'solo']);
    expect(plans[1]!.prices).toEqual(SOLO);
    expect(plans[1]!.launch).toEqual(LAUNCH);
    expect(fetchFn).toHaveBeenCalledWith('https://app.example/v1/plans', expect.objectContaining({ credentials: 'omit' }));
  });

  it('is null on an error, a bad body, or any paid plan without both currencies’ prices', async () => {
    expect(await fetchPlans('https://app.example', answer(body(), 500))).toBeNull();
    expect(await fetchPlans('https://app.example', vi.fn(async () => new Response('not json')))).toBeNull();
    expect(await fetchPlans('https://app.example', vi.fn(async () => Promise.reject(new Error('offline'))))).toBeNull();
    const missing = body();
    (missing.plans as Array<Record<string, unknown>>)[1]!.prices = { ILS: { month: 3900, year: 42900 }, USD: null };
    expect(await fetchPlans('https://app.example', answer(missing))).toBeNull();
    const none = body();
    (none.plans as Array<Record<string, unknown>>)[1]!.prices = null;
    expect(await fetchPlans('https://app.example', answer(none))).toBeNull();
  });

  it('drops a launch offer whose first year is missing a currency', async () => {
    const odd = body();
    (odd.plans as Array<Record<string, unknown>>)[1]!.launch = { ...LAUNCH, firstYear: { ILS: 19500, USD: null } };
    expect((await fetchPlans('https://app.example', answer(odd)))![1]!.launch).toBeNull();
  });
});
