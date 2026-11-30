import { describe, expect, it } from 'vitest';
import type { BillingPlan } from '../billingPlans';
import { planPriceRowsOf } from '../billingPlans';

/**
 * MUT-768 follow-up (Basel, 2026-11-30): at Take card the accountant reads out what the customer will pay, monthly and
 * yearly. In the billing country's currency with its VAT; before a country is chosen, each currency's list price.
 */
const IL18 = { country: 'IL' as const, percent: 18 };
const solo = { plan: 'solo', catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } }, limits: { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100 } } as unknown as BillingPlan;

describe('planPriceRowsOf', () => {
  it('gives Israel both intervals in shekels with VAT added', () => {
    expect(planPriceRowsOf(solo, 'IL', IL18)).toEqual([
      { interval: 'month', currency: 'ILS', lines: { price: 3900, vat: { percent: 18, amount: 702 }, total: 4602 } },
      { interval: 'year', currency: 'ILS', lines: { price: 39000, vat: { percent: 18, amount: 7020 }, total: 46020 } },
    ]);
  });

  it('gives any other country both intervals in dollars, no VAT', () => {
    expect(planPriceRowsOf(solo, 'PS', IL18)).toEqual([
      { interval: 'month', currency: 'USD', lines: { price: 1200, vat: null, total: 1200 } },
      { interval: 'year', currency: 'USD', lines: { price: 12000, vat: null, total: 12000 } },
    ]);
  });

  it('before a country, lists each currency the plan sells in', () => {
    expect(planPriceRowsOf(solo, null, IL18).map((r) => [r.interval, r.currency, r.lines.total])).toEqual([
      ['month', 'ILS', 3900],
      ['month', 'USD', 1200],
      ['year', 'ILS', 39000],
      ['year', 'USD', 12000],
    ]);
  });

  it('is empty when the plan has no price in that currency', () => {
    const ilsOnly = { ...solo, catalog: { ILS: solo.catalog.ILS, USD: null } } as unknown as BillingPlan;
    expect(planPriceRowsOf(ilsOnly, 'PS', IL18)).toEqual([]);
  });
});
