import { describe, expect, it } from 'vitest';
import type { VendorSuggestion } from '../../api/client';
import { autofillWords, offeredCategoryId, undoVendorAccept, vendorPickFills, type VendorPickInput } from '../vendorPick';

const vendor = (over: Partial<VendorSuggestion> = {}): VendorSuggestion => ({
  id: 'v1', name: 'Aroma', matchedName: 'Aroma', exact: false, registrationNo: null, phone: null, email: null,
  lastCategoryId: null, lastCurrency: null, lastVat: null, suggestedCategoryId: null, usualAmount: null, ...over,
});
const input = (over: Partial<VendorPickInput> = {}): VendorPickInput => ({
  vendor: vendor(),
  categories: [{ id: 'cat-food' }, { id: 'cat-old', archived: true }, { id: 'cat-last' }],
  values: { amount: '', currency: 'USD', categoryId: '', vatTreatment: '', vatRate: '' },
  locked: { currency: false, vat: false, amount: false },
  firm: true,
  prefillDefaults: true,
  withAmount: true,
  ...over,
});
const usual = { amount: '18.00', amountMinor: '1800', currency: 'ILS' as const };

describe('vendorPickFills', () => {
  it('fills the suggested category, else the last one, never an archived one', () => {
    expect(vendorPickFills(input({ vendor: vendor({ suggestedCategoryId: 'cat-food', lastCategoryId: 'cat-last' }) })).categoryId).toBe('cat-food');
    expect(vendorPickFills(input({ vendor: vendor({ suggestedCategoryId: 'cat-old', lastCategoryId: 'cat-last' }) })).categoryId).toBe('cat-last');
    expect(offeredCategoryId(vendor({ suggestedCategoryId: 'cat-old' }), input().categories)).toBeNull();
  });
  it('keeps a category the person chose', () => {
    expect(vendorPickFills(input({ vendor: vendor({ suggestedCategoryId: 'cat-food' }), values: { ...input().values, categoryId: 'cat-last' } })).categoryId).toBeUndefined();
  });
  it('fills the usual amount with its currency into an empty, untouched amount', () => {
    expect(vendorPickFills(input({ vendor: vendor({ usualAmount: usual }) }))).toMatchObject({ amount: '18.00', currency: 'ILS' });
  });
  it('never fills the amount without withAmount, into a typed amount, or in an edit', () => {
    const v = vendor({ usualAmount: usual });
    expect(vendorPickFills(input({ vendor: v, withAmount: false })).amount).toBeUndefined();
    expect(vendorPickFills(input({ vendor: v, values: { ...input().values, amount: '5' } })).amount).toBeUndefined();
    expect(vendorPickFills(input({ vendor: v, locked: { currency: false, vat: false, amount: true } })).amount).toBeUndefined();
    expect(vendorPickFills(input({ vendor: v, prefillDefaults: false }))).toEqual({});
  });
  it('does not switch a currency the person chose; a usual amount in another currency then stays out', () => {
    const fills = vendorPickFills(input({ vendor: vendor({ usualAmount: usual }), locked: { currency: true, vat: false, amount: false } }));
    expect(fills.amount).toBeUndefined();
    expect(fills.currency).toBeUndefined();
  });
  it('fills the amount without touching a currency that already matches', () => {
    const fills = vendorPickFills(input({ vendor: vendor({ usualAmount: usual, lastCurrency: 'ILS' }), values: { ...input().values, currency: 'ILS' } }));
    expect(fills).toEqual({ amount: '18.00' });
  });
  it('fills VAT on a business profile only', () => {
    const v = vendor({ lastVat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1800 } });
    expect(vendorPickFills(input({ vendor: v }))).toMatchObject({ vatTreatment: 'STANDARD_RATED', vatRate: '18' });
    expect(vendorPickFills(input({ vendor: v, firm: false })).vatTreatment).toBeUndefined();
  });
});

describe('undoVendorAccept', () => {
  const accept = { vendorId: 'v1', name: 'Aroma', previousCurrency: 'USD' as const, filled: { categoryId: 'cat-food', amount: '18.00', currency: 'ILS' as const, vatTreatment: 'STANDARD_RATED' as const, vatRate: '18' } };
  it('clears exactly what the click filled and restores the currency', () => {
    expect(undoVendorAccept(accept, { amount: '18.00', currency: 'ILS', categoryId: 'cat-food', vatTreatment: 'STANDARD_RATED', vatRate: '18' })).toEqual({ categoryId: '', amount: '', currency: 'USD', vatTreatment: '', vatRate: '' });
  });
  it('leaves what the person changed since', () => {
    expect(undoVendorAccept(accept, { amount: '25', currency: 'ILS', categoryId: 'cat-last', vatTreatment: '', vatRate: '' })).toEqual({ currency: 'USD' });
  });
  it('names the filled fields for the autofill cue', () => {
    expect(autofillWords(accept.filled)).toBe('category amount currency vat');
    expect(autofillWords({})).toBe('');
  });
});
