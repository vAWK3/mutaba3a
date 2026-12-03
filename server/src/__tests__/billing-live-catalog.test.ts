import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listLookupKey } from '../billing/plans.js';
import { PLAN_SPEC } from '../scripts/stripe-plans.js';

/**
 * MUT-708: the release-QA sandbox catalog (qa/support/billing-live.mjs) carries the same three plans and twelve list
 * prices as the script that makes the live ones (stripe-plans.ts, the only place the amounts are written), so a
 * portal-live spec never buys at an amount live doesn't have. Nothing here touches Stripe.
 */
describe('qa/support/billing-live.mjs catalog', () => {
  it('has each plan’s product and its four list prices at PLAN_SPEC’s amounts, VAT-exclusive keys included', async () => {
    const file = path.resolve(__dirname, '../../../qa/support/billing-live.mjs');
    const mod = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as {
      PRICES: Array<{ lookup_key: string; currency: string; unit_amount: number; interval: string; product: string }>;
      PLAN_PRODUCT_IDS: Record<string, string>;
    };
    for (const row of PLAN_SPEC) {
      for (const [currency, amounts] of Object.entries(row.prices)) {
        for (const [interval, amount] of Object.entries(amounts)) {
          const key = listLookupKey(row.plan, interval as 'month' | 'year', currency as 'ILS' | 'USD');
          const price = mod.PRICES.find((p) => p.lookup_key === key);
          expect(price, key).toMatchObject({ currency: currency.toLowerCase(), unit_amount: amount, interval, product: mod.PLAN_PRODUCT_IDS[row.plan] });
        }
      }
    }
    expect(mod.PRICES.filter((p) => /^(solo|business|firm)_list_/.test(p.lookup_key))).toHaveLength(12);
  });
});
