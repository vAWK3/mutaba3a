import { describe, expect, it } from 'vitest';
import { basisPointsOf, carriedRate, creditRateOf, lineTaxOf, ownTaxOf, ownTaxProblems, rateText, taxTotalsOf } from '../ownTax';

/** MUT-2420 (ADR-785): the business's own tax, read digit by digit. */
describe('a typed rate', () => {
  it.each([['20', 2000], ['8.25', 825], ['8,5', 850], ['0', 0], ['100', 10_000], [' 7 ', 700]] as const)('%s is %i basis points', (typed, points) => expect(basisPointsOf(typed)).toBe(points));
  it.each(['', '-1', '100.01', '101', '8.255', '20%', 'abc'])('%s is no rate', (typed) => expect(basisPointsOf(typed)).toBeNull());
  it.each([[2000, '20'], [825, '8.25'], [850, '8.5'], [5, '0.05'], [0, '0']] as const)('%i reads %s', (points, text) => expect(rateText(points)).toBe(text));
});

describe('the setting', () => {
  it('asks for an answer, then for the name and the rate', () => {
    expect(ownTaxProblems({ charges: null, name: '', rate: '' })).toEqual(['charges']);
    expect(ownTaxProblems({ charges: true, name: ' ', rate: 'x' })).toEqual(['name', 'rate']);
    expect(ownTaxProblems({ charges: false, name: '', rate: '' })).toEqual([]);
  });
  it('saves the tax, or none', () => {
    expect(ownTaxOf({ charges: true, name: ' VAT ', rate: '20' })).toEqual({ name: 'VAT', rateBasisPoints: 2000 });
    expect(ownTaxOf({ charges: false, name: 'VAT', rate: '20' })).toBeNull();
  });
});

describe('a line', () => {
  it('sends its own rate, 0 included, and nothing while it follows the business', () => {
    expect(lineTaxOf({ taxRate: '0' }, true, true)).toEqual({ taxRateBasisPoints: 0 });
    expect(lineTaxOf({ taxRate: '9' }, true, true)).toEqual({ taxRateBasisPoints: 900 });
    expect(lineTaxOf({ vatExempt: true }, true, true)).toEqual({ taxRateBasisPoints: 0 });
    expect(lineTaxOf({}, true, true)).toEqual({});
  });
  it('sends no rate while the business charges no tax, and never one where the country sets it', () => {
    expect(lineTaxOf({ taxRate: '9' }, true, false)).toEqual({});
    expect(lineTaxOf({ taxRate: '9' }, false, false)).toEqual({});
    expect(lineTaxOf({ vatExempt: true }, false, false)).toEqual({ vatExempt: true });
  });
  it('carries a document line’s rate', () => {
    expect(carriedRate(2200)).toEqual({ taxRate: '22' });
    expect(carriedRate(undefined)).toEqual({});
  });
});

it('MUT-2743: part of a document is credited at its one rate; with several the person says which', () => {
  expect(creditRateOf([{ vatRateBasisPoints: 2000 }, { vatRateBasisPoints: 2000 }])).toEqual({ taxRate: '20' });
  expect(creditRateOf([{ vatRateBasisPoints: 2000 }, { vatRateBasisPoints: 0 }])).toEqual({ taxRate: '' });
  // Empty is a rate still to type under the business's own rules, and nothing at all where the country sets it.
  expect(basisPointsOf('')).toBeNull();
  expect(lineTaxOf({ taxRate: '' }, false, false)).toEqual({});
});

it('the totals print one row per rate, highest first, exactly', () => {
  expect(taxTotalsOf([{ vatRateBasisPoints: 0, vat: '0.00' }, { vatRateBasisPoints: 2200, vat: '0.10' }, { vatRateBasisPoints: 2200, vat: '0.20' }])).toEqual([
    { rateBasisPoints: 2200, tax: '0.30' },
    { rateBasisPoints: 0, tax: '0.00' },
  ]);
  expect(taxTotalsOf([{ vatRateBasisPoints: 2000, vat: '-1.05' }])).toEqual([{ rateBasisPoints: 2000, tax: '-1.05' }]);
});
