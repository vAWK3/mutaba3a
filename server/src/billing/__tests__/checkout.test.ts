import { describe, expect, it } from 'vitest';
import type { Entitlement } from '../entitlement.js';
import { taxRatesFor } from '../checkout.js';
import { IL_ON, ZZ_ON } from '../jurisdictions/__tests__/fake-layer.js';
import {
  BILLING_COUNTRIES,
  CHECKOUT_SESSION_TTL_SECONDS,
  CHECKOUT_SUBMIT_MESSAGE,
  GA_PRICE_LOOKUP_KEYS,
  catalogFrom,
  consumerCountryCheck,
  currencyOf,
  currentSubscription,
  isConsumerCountry,
  isReturnPath,
  offerSubmitMessage,
  parseBillingCountries,
  payPageDay,
  planCheckout,
  renewsOnOf,
  type Catalog,
  type CheckoutInput,
  type PersonBilling,
  addressRefusalOf,
  expectedTierOfLookupKey,
  planCatalogsFrom,
  soloTrialOpen,
  SOLO_TRIAL_DAYS,
  accountantCatalogFrom,
  planAccountantCheckout,
} from '../checkout.js';

/**
 * MUT-362 (plan §2.3, eng review D5/D6): who may start a Checkout, and the exact Stripe parameters. Pure: no Stripe,
 * no store. The rows run in the order planCheckout checks them.
 */

const NOW = new Date('2026-11-01T09:00:00.000Z');
const USER = '11111111-1111-4111-8111-111111111111';
const PROFILE = '22222222-2222-4222-8222-222222222222';
const COUNTRIES = parseBillingCountries({ consumerCountries: ['IL', 'GB'], customTaxIdCountries: ['IL', 'JO'] });
const CATALOG: Catalog = {
  ILS: { month: { id: 'price_ils_m', unitAmount: 3900, productId: 'prod_F' }, year: { id: 'price_ils_y', unitAmount: 39000, productId: 'prod_F' } },
  USD: { month: { id: 'price_usd_m', unitAmount: 1000, productId: 'prod_F' }, year: { id: 'price_usd_y', unitAmount: 10000, productId: 'prod_F' } },
};
const DAY = 24 * 60 * 60 * 1000;
const LATER = new Date(NOW.getTime() + 20 * DAY);
const trial: Entitlement = { state: 'ACTIVE', source: 'TRIAL', tier: 'BUSINESS', until: new Date('2026-11-10T00:00:00.000Z') };
const malafat: Entitlement = { state: 'ACTIVE', source: 'MALAFAT', tier: null, until: null };
const foreverGrant: Entitlement = { state: 'ACTIVE', source: 'OPERATOR', tier: 'FREELANCER', until: null };
const expiringGrant: Entitlement = { state: 'ACTIVE', source: 'OPERATOR', tier: 'FREELANCER', until: new Date('2026-12-01T00:00:00.000Z') };

const input = (over: Partial<CheckoutInput> = {}): CheckoutInput => ({
  userId: USER,
  interval: 'month',
  country: 'IL',
  buyer: 'person',
  returnUrl: `https://portal.example/p/${PROFILE}`,
  now: NOW,
  trialEndsAt: null,
  ...over,
});
const person = (over: Partial<PersonBilling> = {}): PersonBilling => ({ subscriptions: [], owned: [trial], ...over });
const plan = (over: Partial<CheckoutInput> = {}, who: Partial<PersonBilling> = {}, catalog: Catalog = CATALOG) =>
  planCheckout(input(over), person(who), COUNTRIES, catalog);

describe('planCheckout refusals (MUT-362 §2.3)', () => {
  it.each(['active', 'trialing', 'past_due', 'incomplete'])('a %s subscription is ALREADY_SUBSCRIBED', (status) => {
    expect(plan({}, { subscriptions: [{ status, currentPeriodEnd: LATER }] })).toEqual({ ok: false, code: 'ALREADY_SUBSCRIBED' });
  });

  it('an unpaid subscription sends the person to pay the open invoice (eng review D6)', () => {
    expect(plan({}, { subscriptions: [{ status: 'unpaid', currentPeriodEnd: LATER }] })).toEqual({ ok: false, code: 'RESUME_IN_PORTAL' });
  });

  it('a paused subscription (never made by our flow) is CONTACT_US', () => {
    expect(plan({}, { subscriptions: [{ status: 'paused', currentPeriodEnd: LATER }] })).toEqual({ ok: false, code: 'CONTACT_US' });
  });

  it('a cancelled or abandoned subscription does not block a new Checkout', () => {
    expect(plan({}, { subscriptions: [{ status: 'canceled', currentPeriodEnd: LATER }, { status: 'incomplete_expired', currentPeriodEnd: LATER }] })).toMatchObject({ ok: true });
  });

  it('a person who owns no profile has nothing to cover', () => {
    expect(plan({}, { owned: [] })).toEqual({ ok: false, code: 'NOTHING_TO_COVER' });
  });

  it('profiles all covered by Malafat are never priced here', () => {
    expect(plan({}, { owned: [malafat, malafat] })).toEqual({ ok: false, code: 'COVERED_BY_MALAFAT' });
  });

  it('a no-expiry operator grant on every owned profile is COVERED_BY_GRANT (eng review D5)', () => {
    expect(plan({}, { owned: [foreverGrant] })).toEqual({ ok: false, code: 'COVERED_BY_GRANT' });
    expect(plan({}, { owned: [foreverGrant, malafat] })).toEqual({ ok: false, code: 'COVERED_BY_GRANT' });
  });

  it('an expiring grant, or one profile still on its trial, may subscribe', () => {
    expect(plan({}, { owned: [expiringGrant] })).toMatchObject({ ok: true });
    expect(plan({}, { owned: [foreverGrant, trial] })).toMatchObject({ ok: true });
  });

  it('a person in a country not open to consumers is COUNTRY_NEEDS_BUSINESS (AC2)', () => {
    expect(plan({ country: 'JO' })).toEqual({ ok: false, code: 'COUNTRY_NEEDS_BUSINESS' });
    expect(plan({ country: 'US' })).toEqual({ ok: false, code: 'COUNTRY_NEEDS_BUSINESS' });
  });

  it('a currency without both GA prices is PRICES_NOT_SET', () => {
    expect(plan({}, {}, { ...CATALOG, ILS: null })).toEqual({ ok: false, code: 'PRICES_NOT_SET' });
    expect(plan({ country: 'GB' }, {}, { ...CATALOG, USD: null })).toEqual({ ok: false, code: 'PRICES_NOT_SET' });
  });

  it('a malformed country is VALIDATION_FAILED', () => {
    expect(plan({ country: 'il' })).toEqual({ ok: false, code: 'VALIDATION_FAILED' });
    expect(plan({ country: 'ISR' })).toEqual({ ok: false, code: 'VALIDATION_FAILED' });
  });
});

describe('stale mirror rows (MUT-362 review)', () => {
  it('an active row whose period ended over a week ago no longer blocks Checkout (the entitlement already lapsed)', () => {
    const stale = new Date(NOW.getTime() - 8 * DAY);
    expect(plan({}, { subscriptions: [{ status: 'active', currentPeriodEnd: stale }] })).toMatchObject({ ok: true });
    expect(plan({}, { subscriptions: [{ status: 'past_due', currentPeriodEnd: new Date(NOW.getTime() - 6 * DAY) }] })).toEqual({ ok: false, code: 'ALREADY_SUBSCRIBED' });
  });

  it('an unpaid subscription still waits on its open invoice, however old its period', () => {
    expect(plan({}, { subscriptions: [{ status: 'unpaid', currentPeriodEnd: new Date(NOW.getTime() - 60 * DAY) }] })).toEqual({ ok: false, code: 'RESUME_IN_PORTAL' });
  });
});

describe('currentSubscription: the one Billing shows (MUT-362 review)', () => {
  const sub = (status: string, days: number) => ({ status, currentPeriodEnd: new Date(NOW.getTime() + days * DAY) });

  it('a live subscription wins over a cancelled one with a later period end', () => {
    const live = sub('active', 5);
    expect(currentSubscription([sub('canceled', 300), live], NOW)).toBe(live);
  });

  it('active before past_due before incomplete before unpaid before paused, then the later period end', () => {
    const subs = [sub('paused', 90), sub('unpaid', 80), sub('incomplete', 70), sub('past_due', 60), sub('active', 3), sub('active', 4)];
    expect(currentSubscription(subs, NOW)).toBe(subs[5]);
    expect(currentSubscription(subs.slice(0, 4), NOW)).toBe(subs[3]);
  });

  it('a stale live row never shows; with no open one, the latest ended one does; none, nothing', () => {
    const ended = sub('canceled', -3);
    expect(currentSubscription([sub('active', -9), ended], NOW)).toBe(ended);
    expect(currentSubscription([], NOW)).toBeUndefined();
  });
});

describe('planCheckout parameters (MUT-362 §2.3)', () => {
  it('a person in Israel pays the monthly ILS price, linked to them three ways', () => {
    const result = plan();
    expect(result.ok && result.currency).toBe('ILS');
    if (!result.ok) throw new Error('expected a plan');
    expect(result.params).toMatchObject({
      mode: 'subscription',
      line_items: [{ price: 'price_ils_m', quantity: 1 }],
      client_reference_id: USER,
      subscription_data: { metadata: { mutaba3a_user_id: USER } },
      customer_update: { address: 'auto', name: 'auto' },
      automatic_tax: { enabled: false },
      billing_address_collection: 'required',
      locale: 'auto',
      tax_id_collection: { enabled: true, required: 'never' },
      success_url: `https://portal.example/p/${PROFILE}?billing=true&checkout=success`,
      cancel_url: `https://portal.example/p/${PROFILE}?billing=true&checkout=cancelled`,
      expires_at: Math.floor(NOW.getTime() / 1000) + CHECKOUT_SESSION_TTL_SECONDS,
      custom_text: { submit: { message: CHECKOUT_SUBMIT_MESSAGE } },
      // The charge stays in the price's own currency: a local-currency subscription couldn't be mirrored.
      adaptive_pricing: { enabled: false },
    });
    expect(result.params.subscription_data).not.toHaveProperty('trial_end');
    // MUT-418 D10: a person never sees the business tax number field, even where Stripe has no tax-ID type.
    expect(result.params.custom_fields).toEqual([]);
  });

  it('subscribing during the trial keeps the rest of it: Stripe first charges on the trial end (review D2)', () => {
    const trialEndsAt = new Date(NOW.getTime() + 10 * DAY);
    const result = plan({ trialEndsAt });
    if (!result.ok) throw new Error('expected a plan');
    expect(result.params.subscription_data).toEqual({ metadata: { mutaba3a_user_id: USER }, trial_end: Math.floor(trialEndsAt.getTime() / 1000) });
  });

  it('a trial ending within 48 hours (Stripe’s minimum), or already over, is charged at once', () => {
    for (const hours of [47, -5]) {
      const result = plan({ trialEndsAt: new Date(NOW.getTime() + hours * 60 * 60 * 1000) });
      if (!result.ok) throw new Error('expected a plan');
      expect(result.params.subscription_data).not.toHaveProperty('trial_end');
    }
  });

  it('yearly picks the yearly price; anywhere but Israel is USD', () => {
    const result = plan({ interval: 'year', country: 'GB' });
    if (!result.ok) throw new Error('expected a plan');
    expect(result.currency).toBe('USD');
    expect(result.params.line_items).toEqual([{ price: 'price_usd_y', quantity: 1 }]);
    expect(result.params.custom_fields).toEqual([]);
  });

  it('a business where Stripe has a tax-ID type must give one', () => {
    const result = plan({ country: 'AE', buyer: 'business' });
    if (!result.ok) throw new Error('expected a plan');
    expect(result.params.tax_id_collection).toEqual({ enabled: true, required: 'if_supported' });
    expect(result.params.custom_fields).toEqual([]);
  });

  it('a business in Jordan (no Stripe type, not open to consumers) must fill the tax number field', () => {
    const result = plan({ country: 'JO', buyer: 'business' });
    if (!result.ok) throw new Error('expected a plan');
    expect(result.params.custom_fields).toEqual([
      expect.objectContaining({ key: 'business_tax_number', type: 'text', optional: false, label: { type: 'custom', custom: expect.any(String) } }),
    ]);
    expect(result.params.tax_id_collection).toEqual({ enabled: true, required: 'never' });
  });

  it('a business must prove it is one, even in a country open to consumers (MUT-418 D10)', () => {
    const gb = plan({ country: 'GB', buyer: 'business' });
    if (!gb.ok) throw new Error('expected a plan');
    expect(gb.params.tax_id_collection).toEqual({ enabled: true, required: 'if_supported' });
    const il = plan({ country: 'IL', buyer: 'business' });
    if (!il.ok) throw new Error('expected a plan');
    expect(il.params.custom_fields).toEqual([expect.objectContaining({ key: 'business_tax_number', optional: false })]);
    expect(il.params.tax_id_collection).toEqual({ enabled: true, required: 'never' });
  });

  it('the custom field label fits Stripe’s 50 characters and the message its 1200', () => {
    const result = plan({ country: 'JO', buyer: 'business' });
    if (!result.ok) throw new Error('expected a plan');
    const label = result.params.custom_fields?.[0]?.label;
    expect(label && 'custom' in label ? label.custom.length : 0).toBeLessThanOrEqual(50);
    expect(CHECKOUT_SUBMIT_MESSAGE.length).toBeLessThanOrEqual(1200);
    expect(CHECKOUT_SUBMIT_MESSAGE).toMatch(/[؀-ۿ]/);
  });

  it('names the product MTB3A in English and متابعة in Arabic on Stripe’s page (MUT-402)', () => {
    expect(CHECKOUT_SUBMIT_MESSAGE).toContain('Manage billing in MTB3A');
    expect(CHECKOUT_SUBMIT_MESSAGE).toContain('في متابعة');
    expect(CHECKOUT_SUBMIT_MESSAGE).not.toMatch(/Mutaba3a/);
  });
});

describe('planCheckout with the launch offer (MUT-525 D1, R3, R8)', () => {
  const OFFER = { id: 'launch-2026', couponId: 'mtb3a_launch_yearly_2026', firstAmount: 19500, listAmount: 39000 };

  it('a yearly offer Checkout carries the coupon, names the offer on the subscription and keeps the carried trial', () => {
    const trialEndsAt = new Date(NOW.getTime() + 10 * DAY);
    const result = plan({ interval: 'year', trialEndsAt, offer: OFFER });
    if (!result.ok) throw new Error('expected a plan');
    expect(result.params.discounts).toEqual([{ coupon: 'mtb3a_launch_yearly_2026' }]);
    expect(result.params.subscription_data).toEqual({
      metadata: { mutaba3a_user_id: USER, mutaba3a_offer: 'launch-2026' },
      trial_end: Math.floor(trialEndsAt.getTime() / 1000),
    });
    expect(result.params.allow_promotion_codes).toBeUndefined();
  });

  it('with no offer the parameters are byte-identical to today’s (R3)', () => {
    for (const over of [{}, { interval: 'year' as const }, { interval: 'year' as const, trialEndsAt: new Date(NOW.getTime() + 10 * DAY) }]) {
      const today = plan(over);
      expect(plan({ ...over, offer: null })).toEqual(today);
      if (!today.ok) throw new Error('expected a plan');
      expect(today.params).not.toHaveProperty('discounts');
      expect(JSON.stringify(today.params)).not.toContain('mutaba3a_offer');
    }
  });

  it('the pay-page note puts the offer line first in Arabic, then in English, with the renewal price and day (R8, DD12a)', () => {
    const trialEndsAt = new Date('2026-11-12T09:00:00.000Z');
    const result = plan({ interval: 'year', trialEndsAt, offer: OFFER });
    if (!result.ok) throw new Error('expected a plan');
    const message = (result.params.custom_text?.submit as { message: string } | undefined)?.message ?? '';
    expect(message).toBe(offerSubmitMessage(OFFER, 'ILS', new Date('2027-11-12T09:00:00.000Z')));
    const [arOffer, arNote, enOffer, enNote] = message.split('\n\n');
    expect(arOffer).toBe('عرض الإطلاق: \u2068₪195\u2069 عن سنتك الأولى، ثم يتجدد بسعر \u2068₪390\u2069 سنويًا ابتداءً من \u206812 تشرين الثاني 2027\u2069.');
    expect(enOffer).toBe('Launch offer: \u2068₪195\u2069 for your first year. It then renews at \u2068₪390\u2069 a year from \u2068November 12, 2027\u2069.');
    expect(`${arNote}\n\n${enNote}`).toBe(CHECKOUT_SUBMIT_MESSAGE);
    expect(message.length).toBeLessThanOrEqual(1200);
  });

  it('without a carried trial the year renews a year from now', () => {
    expect(renewsOnOf(NOW, undefined)).toEqual(new Date('2027-11-01T09:00:00.000Z'));
    expect(renewsOnOf(NOW, Math.floor(new Date('2026-11-12T09:00:00.000Z').getTime() / 1000))).toEqual(new Date('2027-11-12T09:00:00.000Z'));
  });

  it('pay-page days are Jerusalem calendar days with Western digits in Arabic too', () => {
    // 23:30 UTC on 31 Jan is already 1 February in Jerusalem.
    const late = new Date('2027-01-31T23:30:00.000Z');
    expect(payPageDay(late, 'en')).toBe('February 1, 2027');
    expect(payPageDay(late, 'ar')).toBe('1 شباط 2027');
  });
});

describe('consumerCountryCheck (MUT-362 eng review D9: the operator’s flag)', () => {
  it('flags a payer outside the consumer countries with no tax ID on their customer', () => {
    expect(consumerCountryCheck('JO', 0, COUNTRIES)).toEqual({ openToConsumers: false, flagged: true });
  });

  it('a tax ID, or a country open to consumers, clears it', () => {
    expect(consumerCountryCheck('JO', 1, COUNTRIES)).toEqual({ openToConsumers: false, flagged: false });
    expect(consumerCountryCheck('IL', 0, COUNTRIES)).toEqual({ openToConsumers: true, flagged: false });
  });

  it('says it doesn’t know when Stripe has no country or couldn’t be asked', () => {
    expect(consumerCountryCheck(null, 0, COUNTRIES)).toEqual({ openToConsumers: null, flagged: null });
    expect(consumerCountryCheck('JO', null, COUNTRIES)).toEqual({ openToConsumers: false, flagged: null });
  });
});

describe('billing countries, currency and return paths', () => {
  it('ILS for Israel, USD everywhere else', () => {
    expect(currencyOf('IL')).toBe('ILS');
    expect(['PS', 'JO', 'AE', 'GB', 'US'].map(currencyOf)).toEqual(['USD', 'USD', 'USD', 'USD', 'USD']);
  });

  it('a currency is in the catalog only with both prices, each in its own currency and interval', () => {
    const fact = (id: string, currency: string, unitAmount: number, interval: 'month' | 'year') => ({ id, currency, unitAmount, interval, productId: 'prod_F' });
    const prices = new Map([
      ['freelancer_list_monthly_ils', fact('p1', 'ILS', 3900, 'month')],
      ['freelancer_list_yearly_ils', fact('p2', 'ILS', 39000, 'year')],
      ['freelancer_list_monthly_usd', fact('p3', 'USD', 1000, 'month')],
    ]);
    expect(catalogFrom(prices)).toEqual({ ILS: { month: { id: 'p1', unitAmount: 3900, productId: 'prod_F' }, year: { id: 'p2', unitAmount: 39000, productId: 'prod_F' } }, USD: null });
    // A key pointing at the wrong currency or interval is a dashboard mistake: never sell it.
    prices.set('freelancer_list_yearly_usd', fact('p4', 'EUR', 10000, 'year'));
    expect(catalogFrom(prices).USD).toBeNull();
    prices.set('freelancer_list_yearly_usd', fact('p4', 'USD', 10000, 'month'));
    expect(catalogFrom(prices).USD).toBeNull();
    prices.set('freelancer_list_yearly_usd', fact('p4', 'USD', 10000, 'year'));
    expect(catalogFrom(prices).USD).toEqual({ month: { id: 'p3', unitAmount: 1000, productId: 'prod_F' }, year: { id: 'p4', unitAmount: 10000, productId: 'prod_F' } });
  });

  it('the lookup keys follow the spike’s convention', () => {
    expect(GA_PRICE_LOOKUP_KEYS).toEqual({
      ILS: { month: 'freelancer_list_monthly_ils', year: 'freelancer_list_yearly_ils' },
      USD: { month: 'freelancer_list_monthly_usd', year: 'freelancer_list_yearly_usd' },
    });
  });

  it('the shipped file opens every country to consumers (MUT-418, Basel 2026-10-23); IL and JO keep the typed number', () => {
    expect(BILLING_COUNTRIES).toEqual({ consumer: '*', customTaxId: ['IL', 'JO'] });
  });

  it('"*" opens every country to a person, with no tax ID and no number field (MUT-418 D9)', () => {
    const everywhere = parseBillingCountries({ consumerCountries: '*', customTaxIdCountries: ['IL', 'JO'] });
    expect(isConsumerCountry(everywhere, 'JO')).toBe(true);
    expect(isConsumerCountry(COUNTRIES, 'JO')).toBe(false);
    for (const country of ['JO', 'US', 'AE', 'IL']) {
      const result = planCheckout(input({ country }), person(), everywhere, CATALOG);
      if (!result.ok) throw new Error(`expected a plan for ${country}`);
      expect(result.params.tax_id_collection).toEqual({ enabled: true, required: 'never' });
      expect(result.params.custom_fields).toEqual([]);
    }
    const jo = planCheckout(input({ country: 'JO', buyer: 'business' }), person(), everywhere, CATALOG);
    if (!jo.ok) throw new Error('expected a plan');
    expect(jo.params.custom_fields).toEqual([expect.objectContaining({ key: 'business_tax_number', optional: false })]);
    const ae = planCheckout(input({ country: 'AE', buyer: 'business' }), person(), everywhere, CATALOG);
    if (!ae.ok) throw new Error('expected a plan');
    expect(ae.params.tax_id_collection).toEqual({ enabled: true, required: 'if_supported' });
    // The operator's D9 flag has nothing to flag when everyone may buy as a person.
    expect(consumerCountryCheck('JO', 0, everywhere)).toEqual({ openToConsumers: true, flagged: false });
  });

  it('the country file is validated: ISO-2 upper case, no duplicates', () => {
    expect(parseBillingCountries({ consumerCountries: [], customTaxIdCountries: ['IL', 'JO'] })).toEqual({ consumer: [], customTaxId: ['IL', 'JO'] });
    expect(() => parseBillingCountries({ consumerCountries: ['il'], customTaxIdCountries: [] })).toThrow(/consumerCountries/);
    expect(() => parseBillingCountries({ consumerCountries: ['IL', 'IL'], customTaxIdCountries: [] })).toThrow(/duplicate/);
    expect(() => parseBillingCountries({ consumerCountries: ['IL'] })).toThrow(/customTaxIdCountries/);
    // Only consumers may be "everywhere"; any other string is a typo that must stop the server.
    expect(() => parseBillingCountries({ consumerCountries: 'all', customTaxIdCountries: [] })).toThrow(/consumerCountries/);
    expect(() => parseBillingCountries({ consumerCountries: '*', customTaxIdCountries: '*' })).toThrow(/customTaxIdCountries/);
  });

  it('a return path is one of ours, never another origin', () => {
    expect(isReturnPath('/')).toBe(true);
    expect(isReturnPath(`/p/${PROFILE}`)).toBe(true);
    expect(isReturnPath(`/p/${PROFILE}/expenses/groups`)).toBe(true);
    for (const bad of ['https://evil.example', '//evil.example', '/p/not-a-uuid', `/p/${PROFILE}?x=1`, `/p/${PROFILE}/../..`, '', 'p/x']) {
      expect(isReturnPath(bad), bad).toBe(false);
    }
  });
});

/** MUT-702 Part B (ADR-288): Solo, Business and Firm, the billing address, and the one-time Solo trial. */
describe('plan Checkout (MUT-702 Part B)', () => {
  const ADDRESS = { country: 'IL', line1: 'Az-Zahra St. 18', city: 'Jerusalem', postalCode: '9100000' };
  const SOLO: Catalog = {
    ILS: { month: { id: 'price_solo_ils_m', unitAmount: 3900, productId: 'prod_S' }, year: { id: 'price_solo_ils_y', unitAmount: 39000, productId: 'prod_S' } },
    USD: { month: { id: 'price_solo_usd_m', unitAmount: 1200, productId: 'prod_S' }, year: { id: 'price_solo_usd_y', unitAmount: 12000, productId: 'prod_S' } },
  };

  it('each plan key sits on its own product; legacy keys on Freelancer, Accountant on its own', () => {
    expect(expectedTierOfLookupKey('solo_list_monthly_ils')).toBe('solo');
    expect(expectedTierOfLookupKey('business_list_yearly_usd')).toBe('business');
    expect(expectedTierOfLookupKey('firm_list_monthly_usd')).toBe('firm');
    expect(expectedTierOfLookupKey('freelancer_list_monthly_ils')).toBe('freelancer');
    expect(expectedTierOfLookupKey('accountant_list_monthly_ils')).toBe('accountant');
  });

  it('planCatalogsFrom: a catalog per plan, each from its own keys; a plan missing a price is unsellable in that currency', () => {
    const fact = (id: string, currency: string, unitAmount: number, interval: 'month' | 'year', productId = 'prod_S') => ({ id, currency, unitAmount, interval, productId });
    const prices = new Map([
      ['solo_list_monthly_ils', fact('s1', 'ILS', 3900, 'month')],
      ['solo_list_yearly_ils', fact('s2', 'ILS', 39000, 'year')],
      ['business_list_monthly_usd', fact('b1', 'USD', 2700, 'month', 'prod_B')],
      ['freelancer_list_monthly_ils', fact('f1', 'ILS', 2900, 'month', 'prod_F')],
    ]);
    const catalogs = planCatalogsFrom(prices);
    expect(catalogs.solo).toEqual({ ILS: { month: { id: 's1', unitAmount: 3900, productId: 'prod_S' }, year: { id: 's2', unitAmount: 39000, productId: 'prod_S' } }, USD: null });
    expect(catalogs.business).toEqual({ ILS: null, USD: null });
    expect(catalogs.firm).toEqual({ ILS: null, USD: null });
  });

  it('a plan Checkout names its plan and seller, keeps the address we saved, and adds tax from it', () => {
    const result = plan({ plan: 'solo', address: ADDRESS, tax: { layer: IL_ON.live('IL')!, rateId: 'txr_il' } }, {}, SOLO);
    if (!result.ok) throw new Error('expected a plan');
    expect(result.currency).toBe('ILS');
    expect(result.params.metadata).toEqual({ mutaba3a_plan: 'solo', mutaba3a_seller: 'barmajiyat' });
    expect(result.params.subscription_data?.metadata).toEqual({ mutaba3a_user_id: USER, mutaba3a_plan: 'solo', mutaba3a_seller: 'barmajiyat' });
    expect(result.params.customer_update).toEqual({ address: 'never', name: 'auto' });
    expect(result.params.billing_address_collection).toBe('auto');
  });

  it('an Israeli address pays 18% VAT on top through our own tax rate (Stripe Tax has no Israel registration)', () => {
    const result = plan({ plan: 'solo', address: ADDRESS, tax: { layer: IL_ON.live('IL')!, rateId: 'txr_il' } }, {}, SOLO);
    if (!result.ok) throw new Error('expected a plan');
    expect(result.params.line_items).toEqual([{ price: 'price_solo_ils_m', quantity: 1, tax_rates: ['txr_il'] }]);
    expect(result.params.automatic_tax).toEqual({ enabled: false });
  });

  it('an Israeli address with no VAT rate in Stripe is not sold (never without VAT)', () => {
    expect(plan({ plan: 'solo', address: ADDRESS, tax: { layer: IL_ON.live('IL')!, rateId: null } }, {}, SOLO)).toEqual({ ok: false, code: 'PRICES_NOT_SET' });
  });

  it('MUT-2740: with its tax off, Israel is sold in shekels with no rate of ours and Stripe Tax off, whatever Stripe has', () => {
    const result = plan({ plan: 'solo', address: ADDRESS }, {}, SOLO);
    expect(result).toMatchObject({ ok: true, currency: 'ILS', params: { automatic_tax: { enabled: false } } });
    if (!result.ok) throw new Error('expected a plan');
    expect(result.params.line_items).toEqual([{ price: 'price_solo_ils_m', quantity: 1 }]);
  });

  it('MUT-2740: with its tax off, Israel still needs its shekel prices', () => {
    expect(plan({ plan: 'solo', address: ADDRESS }, {}, { ...SOLO, ILS: null })).toEqual({ ok: false, code: 'PRICES_NOT_SET' });
  });

  it('MUT-2740: a made-up second country is taxed at its own rate, and not sold without it', () => {
    const zed = { plan: 'solo' as const, buyer: 'business' as const, country: 'ZZ', address: { ...ADDRESS, country: 'ZZ' } };
    expect(plan({ ...zed, tax: { layer: ZZ_ON.live('ZZ')!, rateId: 'txr_zz' } }, {}, SOLO)).toMatchObject({ ok: true, currency: 'USD', params: { line_items: [{ price: 'price_solo_usd_m', quantity: 1, tax_rates: ['txr_zz'] }], automatic_tax: { enabled: false } } });
    expect(plan({ ...zed, tax: { layer: ZZ_ON.live('ZZ')!, rateId: null } }, {}, SOLO)).toEqual({ ok: false, code: 'PRICES_NOT_SET' });
  });

  it.each(['GB', 'DE', 'US', 'JO', 'QQ'])('MUT-2740: %s has no live tax, so nothing adds any; a business still gives its address and tax number', (country) => {
    const result = plan({ plan: 'solo', buyer: 'business', country, address: { ...ADDRESS, country, postalCode: '10001' } }, {}, SOLO);
    if (!result.ok) throw new Error('expected a plan');
    expect(result.params.line_items).toEqual([{ price: 'price_solo_usd_m', quantity: 1 }]);
    expect(result.params).toMatchObject({ automatic_tax: { enabled: false }, tax_id_collection: { enabled: true }, billing_address_collection: 'auto', customer_update: { address: 'never', name: 'auto' } });
    expect(result.params.tax_id_collection!.required === 'if_supported' || result.params.custom_fields!.length === 1).toBe(true);
  });

  it('the address country sets the currency: USD outside Israel', () => {
    const result = plan({ plan: 'solo', country: 'GB', address: { ...ADDRESS, country: 'GB', city: 'London', postalCode: 'N1 9GU' } }, {}, SOLO);
    expect(result).toMatchObject({ ok: true, currency: 'USD', params: { line_items: [{ price: 'price_solo_usd_m', quantity: 1 }], automatic_tax: { enabled: false } } });
  });

  it('the Solo trial: 14 days, a card always, cancelled without one; it replaces any carried trial', () => {
    const result = plan({ plan: 'solo', address: ADDRESS, tax: { layer: IL_ON.live('IL')!, rateId: 'txr_il' }, soloTrial: true, trialEndsAt: new Date(NOW.getTime() + 10 * DAY) }, {}, SOLO);
    if (!result.ok) throw new Error('expected a plan');
    expect(SOLO_TRIAL_DAYS).toBe(14);
    expect(result.params.payment_method_collection).toBe('always');
    expect(result.params.subscription_data).toEqual({
      metadata: { mutaba3a_user_id: USER, mutaba3a_plan: 'solo', mutaba3a_seller: 'barmajiyat', mutaba3a_trial: 'solo' },
      trial_period_days: 14,
      trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
    });
  });

  it('a Freelancer Checkout (no plan) is unchanged: Stripe collects the address', () => {
    const result = plan();
    if (!result.ok) throw new Error('expected a plan');
    expect(result.params.customer_update).toEqual({ address: 'auto', name: 'auto' });
    expect(result.params.billing_address_collection).toBe('required');
    expect(result.params).not.toHaveProperty('metadata');
  });

  it('addressRefusalOf: a two-letter country and every line, trimmed', () => {
    expect(addressRefusalOf(ADDRESS)).toBeNull();
    expect(addressRefusalOf({ ...ADDRESS, country: 'Israel' })).toBe('ADDRESS_INVALID');
    expect(addressRefusalOf({ ...ADDRESS, country: 'il' })).toBe('ADDRESS_INVALID');
    expect(addressRefusalOf({ ...ADDRESS, line1: '  ' })).toBe('ADDRESS_INVALID');
    expect(addressRefusalOf({ ...ADDRESS, city: '' })).toBe('ADDRESS_INVALID');
    expect(addressRefusalOf({ ...ADDRESS, postalCode: ' ' })).toBe('ADDRESS_INVALID');
  });

  describe('soloTrialOpen: once, for a new Starter account the web onboarding offered it to', () => {
    const SINCE = new Date('2026-11-20T00:00:00Z');
    const open = (over: Partial<Parameters<typeof soloTrialOpen>[0]> = {}) =>
      soloTrialOpen({ since: SINCE, starterPlan: true, currentPlan: 'starter', createdAt: new Date('2026-11-25T00:00:00Z'), trial: { offeredAt: NOW, usedAt: null }, ...over });
    it('is open on the offered, unused trial', () => expect(open()).toBe(true));
    it('is closed with no switch date, Starter off, or another plan', () => {
      expect(open({ since: null })).toBe(false);
      expect(open({ starterPlan: false })).toBe(false);
      expect(open({ currentPlan: 'solo' })).toBe(false);
    });
    it('is closed for an older account, one never offered it, or one that used it', () => {
      expect(open({ createdAt: new Date('2026-11-19T00:00:00Z') })).toBe(false);
      expect(open({ trial: { offeredAt: null, usedAt: null } })).toBe(false);
      expect(open({ trial: { offeredAt: NOW, usedAt: NOW } })).toBe(false);
      expect(open({ trial: null })).toBe(false);
    });
  });
});

describe('taxRatesFor (MUT-750, ADR-290)', () => {
  it('an Israeli address carries the VAT rate', () => {
    expect(taxRatesFor({ layer: IL_ON.live('IL')!, rateId: 'txr_il' })).toEqual({ taxRates: ['txr_il'] });
  });

  it('MUT-2740: anywhere else, or no country, carries no tax', () => {
    expect(taxRatesFor(null)).toEqual({ taxRates: [] });
  });

  it('Israel with no rate in Stripe is not sold (null)', () => {
    expect(taxRatesFor({ layer: IL_ON.live('IL')!, rateId: null })).toBeNull();
  });
});

/** MUT-1724 (ADR-512 §13.3, Basel B5): the Accountant plan is sold at 0 during the pilot, with no card asked. */
describe('MUT-1724: the Accountant plan at 0', () => {
  const fact = (id: string, currency: string, unitAmount: number, interval: 'month' | 'year' = 'month') => ({ id, currency, unitAmount, interval, productId: 'prod_accountant' });
  const pilot = accountantCatalogFrom(new Map([
    ['accountant_pilot_monthly_ils', fact('p_ils', 'ILS', 0)],
    ['accountant_pilot_monthly_usd', fact('p_usd', 'USD', 0)],
  ]));
  const nobody = { subscriptions: [], grants: [] };

  it('the catalog reads the pilot keys; the old list keys alone leave it unsellable', () => {
    expect(pilot).toEqual({ ILS: { month: { id: 'p_ils', unitAmount: 0, productId: 'prod_accountant' } }, USD: { month: { id: 'p_usd', unitAmount: 0, productId: 'prod_accountant' } } });
    expect(accountantCatalogFrom(new Map([['accountant_list_monthly_ils', fact('l_ils', 'ILS', 9900)]]))).toEqual({ ILS: null, USD: null });
    expect(expectedTierOfLookupKey('accountant_pilot_monthly_ils')).toBe('accountant');
  });

  it('Checkout: the pilot price, no card unless the price needs one, named accountant, no trial or offer', () => {
    const result = planAccountantCheckout(input(), nobody, COUNTRIES, pilot);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.params.line_items).toEqual([{ price: 'p_ils', quantity: 1 }]);
    expect(result.params.payment_method_collection).toBe('if_required');
    expect(result.params.metadata).toEqual({ mutaba3a_plan: 'accountant' });
    expect(result.params.discounts).toBeUndefined();
    expect(result.params.subscription_data).toEqual({ metadata: { mutaba3a_user_id: USER } });
  });

  it('errors still refuse first: a year, a live subscription, a no-expiry grant, no pilot price', () => {
    expect(planAccountantCheckout(input({ interval: 'year' }), nobody, COUNTRIES, pilot)).toEqual({ ok: false, code: 'VALIDATION_FAILED' });
    const live = { subscriptions: [{ tier: 'ACCOUNTANT' as const, status: 'active', currentPeriodEnd: new Date(NOW.getTime() + 86_400_000) }], grants: [] };
    expect(planAccountantCheckout(input(), live as never, COUNTRIES, pilot)).toEqual({ ok: false, code: 'ALREADY_SUBSCRIBED' });
    const comped = { subscriptions: [], grants: [{ tier: 'ACCOUNTANT' as const, userId: USER, organizationId: null, expiresAt: null, revokedAt: null }] };
    expect(planAccountantCheckout(input(), comped, COUNTRIES, pilot)).toEqual({ ok: false, code: 'COVERED_BY_GRANT' });
    expect(planAccountantCheckout(input(), nobody, COUNTRIES, { ILS: null, USD: null })).toEqual({ ok: false, code: 'PRICES_NOT_SET' });
  });
});
