import { describe, expect, it } from 'vitest';
import type { BillingOverview } from '../../api/client';
import { monthlyPriceOf, priceLinesOf, vatRateOf, type BillingPlan } from '../billingPlans';

/** MUT-750 slice A: the price, VAT and total before Checkout, rounded as Stripe rounds a line's tax. */

const IL18 = { country: 'IL', percent: 18 };

describe('priceLinesOf', () => {
  it('adds Israeli VAT half-up in minor units: Solo 3900 → 702, total 4602', () => {
    expect(priceLinesOf(3900, 'IL', IL18)).toEqual({ price: 3900, vat: { percent: 18, amount: 702 }, total: 4602 });
  });

  it('rounds a half up (the yearly Solo, 39000 → 7020; 8925 → 1606.5 → 1607)', () => {
    expect(priceLinesOf(39000, 'IL', IL18).vat?.amount).toBe(7020);
    expect(priceLinesOf(8925, 'IL', IL18).vat?.amount).toBe(1607);
  });

  it('elsewhere, or with no rate from the server, the price alone', () => {
    expect(priceLinesOf(1200, 'JO', IL18)).toEqual({ price: 1200, vat: null, total: 1200 });
    expect(priceLinesOf(3900, 'IL', null)).toEqual({ price: 3900, vat: null, total: 3900 });
    expect(priceLinesOf(3900, null, IL18).vat).toBeNull();
  });
});

describe('vatRateOf', () => {
  const sent = (o: object) => o as Pick<BillingOverview, 'vatRate' | 'vatRates'>;
  it('MUT-2740: the rate of the address’s country, any country the server lists', () => {
    const rates = sent({ vatRate: IL18, vatRates: [IL18, { country: 'ZZ', percent: 7.5 }] });
    expect(vatRateOf(rates, 'IL')).toEqual(IL18);
    expect(vatRateOf(rates, 'ZZ')).toEqual({ country: 'ZZ', percent: 7.5 });
    expect(vatRateOf(rates, 'JO')).toBeNull();
    expect(vatRateOf(rates, null)).toBeNull();
  });
  it('reads an older server’s one rate; none while no tax is on', () => {
    expect(vatRateOf(sent({ vatRate: IL18 }), 'IL')).toEqual(IL18);
    expect(vatRateOf(sent({ vatRate: null }), 'IL')).toBeNull();
    expect(vatRateOf(sent({ vatRate: null, vatRates: [] }), 'IL')).toBeNull();
    expect(vatRateOf(undefined, 'IL')).toBeNull();
  });
});

describe('monthlyPriceOf (MUT-2740)', () => {
  const solo = { plan: 'solo', catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } } } as unknown as BillingPlan;
  const t = (key: string) => (key === 'hosted.billing.plans.plusVat' ? '+ VAT' : key);
  it('says + VAT only where the server adds one, not because the country is Israel', () => {
    expect(monthlyPriceOf(solo, 'IL', IL18, 'en', t)).toBe('₪39.00 + VAT');
    expect(monthlyPriceOf(solo, 'IL', null, 'en', t)).toBe('₪39.00');
    expect(monthlyPriceOf(solo, 'ZZ', { country: 'ZZ', percent: 7.5 }, 'en', t)).toBe('$12.00 + VAT');
  });
});
