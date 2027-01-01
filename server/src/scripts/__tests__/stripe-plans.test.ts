import type Stripe from 'stripe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COUPON_SPEC, couponActions, describeAction, main, PLAN_SPEC, planActions, RETIRED_COUPON_IDS, type CatalogState, type CouponState } from '../stripe-plans.js';
import { BILLING_TAX_LAYERS } from '../../billing/jurisdictions/index.js';
import { WITH_ZZ, ZZ_TAX } from '../../billing/jurisdictions/__tests__/fake-layer.js';
import { OFFERS } from '../../billing/offer.js';

/** MUT-702 Part B (ADR-288): the catalog script's pure core, the one place the plans' amounts are written. */
const EMPTY: CatalogState = { products: [], prices: [], taxRates: [], coupons: [] };
const VAT = { id: 'txr_il', active: true, inclusive: false, country: 'IL', percentage: 18, metadata: { mtb3a_vat: 'IL' } };

/** A coupon exactly as COUPON_SPEC makes it, on the plans' products (`prod_<plan>`). */
const couponOf = (row: (typeof COUPON_SPEC)[number]): CouponState => ({
  id: row.id,
  name: row.name,
  percentOff: row.percentOff,
  duration: row.duration,
  durationInMonths: row.durationInMonths ?? null,
  redeemBy: row.redeemBy ? Math.floor(Date.parse(row.redeemBy) / 1000) : null,
  appliesToProducts: row.plans.map((plan) => `prod_${plan}`),
  metadata: { ...row.metadata },
});

/** MUT-2631: no longer sold, still in the live account, with prices of their own. */
const RETIRED = [
  { id: 'prod_business', name: 'MTB3A Business · متابعة تجاري', active: true, metadata: { tier: 'business', mtb3a_plan: 'business' } },
  { id: 'prod_firm', name: 'MTB3A Firm · متابعة مؤسسة', active: true, metadata: { tier: 'firm', mtb3a_plan: 'firm' } },
];

/** The live catalog as the script leaves it. */
function complete(): CatalogState {
  const products = [...PLAN_SPEC.map((row) => ({ id: `prod_${row.plan}`, name: row.name, active: true, metadata: { tier: row.plan as string, mtb3a_plan: row.plan as string } })), ...RETIRED.map((p) => ({ ...p }))];
  const prices = PLAN_SPEC.flatMap((row) =>
    (['ILS', 'USD'] as const).flatMap((currency) =>
      (['month', 'year'] as const).map((interval) => ({
        id: `price_${row.plan}_${currency}_${interval}`,
        lookupKey: `${row.plan}_list_${interval === 'month' ? 'monthly' : 'yearly'}_${currency.toLowerCase()}`,
        productId: `prod_${row.plan}`,
        currency,
        unitAmount: row.prices[currency][interval],
        interval,
        taxBehavior: 'exclusive',
        active: true,
      })),
    ),
  );
  return { products, prices, taxRates: [VAT], coupons: COUPON_SPEC.map(couponOf) };
}

describe('PLAN_SPEC (Basel, 2026-12-25)', () => {
  it('sells one plan, Pro, before tax (MUT-2630, MUT-2631)', () => {
    expect(PLAN_SPEC.map((r) => [r.plan, r.prices])).toEqual([['solo', { ILS: { month: 3900, year: 42900 }, USD: { month: 1200, year: 13200 } }]]);
  });
});

describe('planActions', () => {
  it('an empty catalog gets one product and its four prices', () => {
    const actions = planActions(EMPTY);
    expect(actions.filter((a) => a.kind === 'create-vat-rate')).toHaveLength(1);
    expect(actions.filter((a) => a.kind === 'create-product').map((a) => a.plan)).toEqual(['solo']);
    const prices = actions.filter((a) => a.kind === 'create-price');
    expect(prices).toHaveLength(4);
    expect(prices.find((a) => a.kind === 'create-price' && a.lookupKey === 'solo_list_yearly_ils')).toMatchObject({ unitAmount: 42900, currency: 'ILS', interval: 'year', transfer: false });
  });

  it('makes each country’s tax rate at its layer’s percent once, switched on or not (Stripe Tax has no Israel registration)', () => {
    const [IL] = BILLING_TAX_LAYERS;
    expect(planActions(EMPTY)[0]).toEqual({ kind: 'create-vat-rate', layer: IL });
    const state = complete();
    state.taxRates = [{ ...VAT, percentage: 17 }];
    expect(planActions(state)).toEqual([{ kind: 'create-vat-rate', layer: IL }]);
    // MUT-2740: a new country's layer makes its rate; no layers, none.
    expect(planActions(complete(), undefined, WITH_ZZ)).toEqual([{ kind: 'create-vat-rate', layer: ZZ_TAX }]);
    expect(describeAction({ kind: 'create-vat-rate', layer: ZZ_TAX })).toBe('create the 7.5% ZZ GST tax rate (exclusive)');
    expect(planActions(EMPTY, undefined, []).some((a) => a.kind === 'create-vat-rate')).toBe(false);
  });

  it('a complete catalog has nothing to do', () => {
    expect(planActions(complete())).toEqual([]);
  });

  it('Pro at the old yearly price gets a new price and the key moves to it (subscriptions on the old one keep it)', () => {
    const state = complete();
    state.prices.find((p) => p.lookupKey === 'solo_list_yearly_ils')!.unitAmount = 39000;
    expect(planActions(state)).toEqual([{ kind: 'create-price', plan: 'solo', lookupKey: 'solo_list_yearly_ils', currency: 'ILS', unitAmount: 42900, interval: 'year', transfer: true }]);
  });

  it('a key on an inclusive price, or on another plan’s product, moves too', () => {
    const state = complete();
    state.prices.find((p) => p.lookupKey === 'solo_list_monthly_usd')!.taxBehavior = 'inclusive';
    state.prices.find((p) => p.lookupKey === 'solo_list_yearly_usd')!.productId = 'prod_firm';
    expect(planActions(state).map((a) => a.kind === 'create-price' && [a.lookupKey, a.transfer])).toEqual([
      ['solo_list_monthly_usd', true],
      ['solo_list_yearly_usd', true],
    ]);
  });

  it('an existing product tagged only `tier: solo` is adopted and tagged, not duplicated', () => {
    const state = complete();
    state.products = state.products.map((p) => (p.id === 'prod_solo' ? { ...p, metadata: { tier: 'solo' } } : p));
    expect(planActions(state)).toEqual([{ kind: 'tag-product', plan: 'solo', productId: 'prod_solo' }]);
  });

  it('MUT-2631: Business and Firm are left alone, and never made again once archived', () => {
    const archived = complete();
    archived.products = archived.products.map((p) => (p.id === 'prod_solo' ? p : { ...p, name: 'Old name', active: false }));
    expect(planActions(archived)).toEqual([]);
    expect(couponActions(archived)).toEqual([]);
  });

  it('never touches Freelancer or Accountant products and prices', () => {
    const state = complete();
    state.products.push({ id: 'prod_F', name: 'Freelancer', active: true, metadata: { tier: 'freelancer' } }, { id: 'prod_A', name: 'Accountant', active: true, metadata: { tier: 'accountant' } });
    state.prices.push({ id: 'price_f', lookupKey: 'freelancer_list_monthly_ils', productId: 'prod_F', currency: 'ILS', unitAmount: 2900, interval: 'month', taxBehavior: 'exclusive', active: true });
    expect(planActions(state)).toEqual([]);
  });
});

/** MUT-2631: the app calls the plan Pro; its code, keys and metadata stay `solo`. */
describe('product names', () => {
  const OLD = 'MTB3A Solo · متابعة مستقل';
  const NEW = 'MTB3A Pro · متابعة احترافي';
  const named = (names: Record<string, string>): CatalogState => {
    const state = complete();
    return { ...state, products: state.products.map((p) => ({ ...p, name: names[p.id] ?? p.name })) };
  };
  const sayings = (state: CatalogState) => planActions(state).map(describeAction);

  it('Solo is sold as Pro', () => {
    expect(PLAN_SPEC.map((r) => [r.plan, r.name])).toEqual([['solo', NEW]]);
  });

  it('the product under another name is renamed, and nothing else changes', () => {
    expect(planActions(named({ prod_solo: OLD }))).toEqual([{ kind: 'rename-product', productId: 'prod_solo', from: OLD, to: NEW }]);
    expect(sayings(named({ prod_solo: OLD }))).toEqual([`rename product "${OLD}" to "${NEW}"`]);
  });

  it('a product is found by its metadata, never by its name', () => {
    const state = complete();
    state.products.push(
      { id: 'prod_F', name: OLD, active: false, metadata: { tier: 'freelancer' } },
      { id: 'prod_A', name: 'MTB3A Accountant', active: true, metadata: { tier: 'accountant' } },
      { id: 'prod_X', name: OLD, active: true, metadata: {} },
    );
    expect(planActions(state)).toEqual([]);
  });

  describe('the run', () => {
    afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

    /** Stripe as the script uses it, over `state`. No request leaves the test. */
    function run(state: CatalogState, key: string) {
      vi.stubEnv('STRIPE_SECRET_KEY', key);
      const said: string[] = [];
      vi.spyOn(console, 'log').mockImplementation((line: string) => { said.push(line); });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      async function* each<T>(rows: T[]) { yield* rows; }
      const update = vi.fn(async (id: string, change: { name?: string }) => { Object.assign(state.products.find((p) => p.id === id)!, change); });
      const fake = {
        taxRates: { list: () => each(state.taxRates) },
        products: { list: () => each(state.products), update },
        coupons: { list: () => each(state.coupons.map((c) => ({ id: c.id, name: c.name, percent_off: c.percentOff, duration: c.duration, duration_in_months: c.durationInMonths, redeem_by: c.redeemBy, applies_to: { products: c.appliesToProducts }, metadata: c.metadata }))) },
        prices: {
          list: async ({ lookup_keys }: { lookup_keys: string[] }) => ({
            data: state.prices.filter((p) => lookup_keys.includes(p.lookupKey!)).map((p) => ({ id: p.id, lookup_key: p.lookupKey, product: p.productId, currency: p.currency, unit_amount: p.unitAmount, recurring: { interval: p.interval, interval_count: 1 }, tax_behavior: p.taxBehavior, active: p.active })),
          }),
        },
      };
      return { said, update, main: (...argv: string[]) => main(argv, () => fake as unknown as Stripe) };
    }

    it('a dry run only lists it; --apply sends the name alone; a second run has nothing to do', async () => {
      const r = run(named({ prod_solo: OLD }), 'rk_test_x');
      expect(await r.main()).toBe(1);
      expect(r.said).toEqual(['Stripe test mode: 1 change(s):', `  rename product "${OLD}" to "${NEW}"`, '\nDry run: add --apply to make these changes.']);
      expect(r.update).not.toHaveBeenCalled();
      expect(await r.main('--apply')).toBe(0);
      expect(r.update.mock.calls).toEqual([['prod_solo', { name: NEW }]]);
      expect(await r.main()).toBe(0);
      expect(r.said.at(-1)).toBe('Stripe test mode: nothing to do.');
    });

    it('a live key renames only with both --apply and --live', async () => {
      const r = run(named({ prod_solo: OLD }), 'rk_live_x');
      expect(await r.main('--apply')).toBe(2);
      expect(await r.main('--live')).toBe(1);
      expect(r.update).not.toHaveBeenCalled();
      expect(await r.main('--apply', '--live')).toBe(0);
      expect(r.update).toHaveBeenCalledOnce();
    });
  });
});

/** MUT-703 (ADR-340, §4, §13): the three plan coupons, made only here. */
describe('COUPON_SPEC (Basel, 2026-11-27, §13 defaults)', () => {
  it('launch 50% once until 21 Feb 2027 (Jerusalem), stay 50% for 2 months, come-back 67% once; all on Solo, Business and Firm only', () => {
    expect(COUPON_SPEC.map((r) => [r.id, r.percentOff, r.duration, r.durationInMonths ?? null, r.redeemBy ?? null, r.metadata.mtb3a_offer])).toEqual([
      ['mtb3a_launch_yearly_plans_2026', 50, 'once', null, '2027-02-21T22:59:00.000Z', 'launch'],
      ['mtb3a_stay_monthly_plans_50', 50, 'repeating', 2, null, 'stay'],
      ['mtb3a_comeback_first_month_plans_67', 67, 'once', null, null, 'comeback'],
      // MUT-1105: the pilot testers' launch twin; the server bounds each tester's window, the coupon only outlasts them all.
      ['mtb3a_pilot_yearly_plans_50', 50, 'once', null, '2027-12-31T21:59:00.000Z', 'pilot'],
    ]);
    for (const row of COUPON_SPEC) expect(row.plans).toEqual(['solo', 'business', 'firm']);
    // 2027-02-22 00:59 in Jerusalem (UTC+2 in winter), as the live legacy launch coupon.
    const jerusalem = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    expect(jerusalem.format(new Date(COUPON_SPEC[0]!.redeemBy!))).toBe('2027-02-22, 00:59');
    // MUT-1105: after every dec-2026 pilot ends (27 Feb – 3 Mar 2027), well after the public launch's end.
    const pilot = COUPON_SPEC.find((r) => r.metadata.mtb3a_offer === 'pilot')!;
    expect(jerusalem.format(new Date(pilot.redeemBy!))).toBe('2027-12-31, 23:59');
    expect(Date.parse(pilot.redeemBy!)).toBeGreaterThan(Date.parse(COUPON_SPEC[0]!.redeemBy!));
    for (const row of COUPON_SPEC) expect(row.name.length).toBeLessThanOrEqual(40);
  });

  it('offers.json and the spec name the same coupons on the same plans: no orphan entry, no orphan coupon (AC6)', () => {
    const planEntries = OFFERS.filter((e) => !e.plans.includes('freelancer'));
    expect(planEntries.map((e) => ['couponId' in e ? e.couponId : null, [...e.plans]])).toEqual(COUPON_SPEC.map((r) => [r.id, [...r.plans]]));
    expect(planEntries.map((e) => e.kind)).toEqual(COUPON_SPEC.map((r) => r.metadata.mtb3a_offer));
    // The legacy coupons are not the script's.
    const legacyIds = OFFERS.filter((e) => e.plans.includes('freelancer')).flatMap((e) => ('couponIds' in e ? Object.values(e.couponIds) : [e.couponId]));
    for (const id of legacyIds) expect(COUPON_SPEC.some((r) => r.id === id)).toBe(false);
    expect(RETIRED_COUPON_IDS).toEqual([]);
  });
});

describe('couponActions', () => {
  const ids = COUPON_SPEC.map((r) => r.id);

  it('an empty account gets the three coupons on the plans’ products (made with the products when new)', () => {
    const actions = couponActions(EMPTY);
    expect(actions.map((a) => (a.kind === 'create-coupon' ? a.row.id : a.kind))).toEqual(ids);
    expect(actions[0]).toEqual({ kind: 'create-coupon', row: COUPON_SPEC[0], products: null });
    const withProducts = complete();
    withProducts.coupons = [];
    const first = couponActions(withProducts)[0]!;
    expect(first).toEqual({ kind: 'create-coupon', row: COUPON_SPEC[0], products: ['prod_solo', 'prod_business', 'prod_firm'] });
    expect(describeAction(first)).toBe('create coupon mtb3a_launch_yearly_plans_2026 "Launch offer · عرض الإطلاق": 50% off once, redeemable until 2027-02-21T22:59:00.000Z, on solo, business, firm');
  });

  it('a complete account has nothing to do (the second dry run)', () => {
    expect(couponActions(complete())).toEqual([]);
    expect([...planActions(complete()), ...couponActions(complete())]).toEqual([]);
  });

  it.each<[string, number, Partial<CouponState>, string]>([
    ['percent', 0, { percentOff: 40 }, 'percent_off'],
    ['duration', 0, { duration: 'forever' }, 'duration'],
    ['months', 1, { durationInMonths: 3 }, 'duration_in_months'],
    ['redeem_by', 0, { redeemBy: 1 }, 'redeem_by'],
    ['products', 2, { appliesToProducts: ['prod_solo'] }, 'products'],
    ['products (a Freelancer product too)', 2, { appliesToProducts: ['prod_solo', 'prod_business', 'prod_firm', 'prod_F'] }, 'products'],
    ['products (any product)', 2, { appliesToProducts: null }, 'products'],
  ])('a live coupon whose %s differs is never fixed: refused with the new-id message', (_, index, over, field) => {
    const state = complete();
    state.coupons[index] = { ...state.coupons[index]!, ...over };
    const actions = couponActions(state);
    expect(actions).toEqual([{ kind: 'coupon-differs', id: ids[index], fields: [field] }]);
    expect(describeAction(actions[0]!)).toBe(`coupon ${ids[index]} differs (${field}): give the spec a new id and name it in offers.json`);
  });

  it('a coupon whose product on sale doesn’t exist yet, or that names one that is gone, differs too (never guessed)', () => {
    for (const gone of ['prod_solo', 'prod_firm']) {
      const state = complete();
      state.products = state.products.filter((p) => p.id !== gone);
      expect(couponActions(state)).toEqual(ids.map((id) => ({ kind: 'coupon-differs', id, fields: ['products'] })));
    }
  });

  it('MUT-2631: a new account’s coupons are made on the product on sale alone', () => {
    const state = { ...complete(), coupons: [] };
    state.products = state.products.filter((p) => p.id === 'prod_solo');
    expect(couponActions(state)[0]).toEqual({ kind: 'create-coupon', row: COUPON_SPEC[0], products: ['prod_solo'] });
  });

  it('name or metadata drift is updated in place (Stripe can edit those)', () => {
    const state = complete();
    state.coupons[2] = { ...state.coupons[2]!, name: 'Old name', metadata: {} };
    expect(couponActions(state)).toEqual([{ kind: 'update-coupon', id: ids[2], name: COUPON_SPEC[2]!.name, metadata: { mtb3a_offer: 'comeback' } }]);
  });

  it('a retired id is deleted when it exists; nothing else is ever touched (Freelancer coupons included)', () => {
    const state = complete();
    state.coupons.push(
      { id: 'mtb3a_launch_yearly_2026', name: 'Launch', percentOff: 50, duration: 'once', durationInMonths: null, redeemBy: 1, appliesToProducts: ['prod_F'], metadata: {} },
      { id: 'mtb3a_comeback_first_month_ils', name: 'Back', percentOff: null, duration: 'once', durationInMonths: null, redeemBy: null, appliesToProducts: ['prod_F'], metadata: {} },
    );
    expect(couponActions(state)).toEqual([]);
    expect(couponActions(state, COUPON_SPEC, ['mtb3a_old_plans_offer'])).toEqual([]);
    expect(couponActions(state, COUPON_SPEC, ['mtb3a_launch_yearly_2026'])).toEqual([{ kind: 'delete-coupon', id: 'mtb3a_launch_yearly_2026' }]);
  });
});
