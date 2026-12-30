import { describe, expect, it } from 'vitest';
import { coreRules } from '../../jurisdictions/index.js';
import { composeDocument, type ComposeInput } from '../compose.js';
import { grossByRate, ratesLeft } from '../credit-rates.js';

/** MUT-2743: a document's money per rate, as credit notes are capped by it. */
const pack = coreRules('GB', { timezone: 'UTC', defaultCurrency: 'USD' });
const line = (unitPriceMinor: bigint, taxRateBasisPoints: number) => ({ description: 'x', kind: 'SERVICE' as const, quantityMilli: 1_000n, unitPriceMinor, discountMinor: 0n, taxRateBasisPoints });
const doc = (over: Partial<ComposeInput>) =>
  composeDocument({ pack, docType: 'TAX_INVOICE', currency: 'USD', documentDate: '2026-11-06', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, vatRateBasisPoints: 2000, lines: [], ...over });
const lines = [line(10_000n, 2000), line(6_000n, 0), line(5_000n, 500)];

describe('grossByRate', () => {
  it('adds each rate’s lines with their tax', () => {
    expect([...grossByRate(doc({ lines }))]).toEqual([[2000, 12_000n], [0, 6_000n], [500, 5_250n]]);
  });

  it.each([false, true])('takes the document’s discount off, and adds up to its total (prices include tax: %s)', (pricesIncludeVat) => {
    const made = doc({ pricesIncludeVat, documentDiscountMinor: 1_234n, lines });
    expect([...grossByRate(made).values()].reduce((sum, v) => sum + v, 0n)).toBe(made.grossMinor);
    expect(grossByRate(made).get(2000)).toBeLessThan(pricesIncludeVat ? 10_000n : 12_000n);
  });
});

describe('ratesLeft', () => {
  it('is what credit notes haven’t covered at each rate, never below zero', () => {
    const invoice = doc({ pricesIncludeVat: true, documentDiscountMinor: 1_000n, lines });
    expect([...ratesLeft(invoice, [invoice]).values()]).toEqual([0n, 0n, 0n]);
    expect([...ratesLeft(doc({ lines }), [doc({ pricesIncludeVat: true, lines: [line(2_000n, 2000)] })])]).toEqual([[2000, 10_000n], [0, 6_000n], [500, 5_250n]]);
  });
});
