import { describe, expect, it } from 'vitest';
import { lineAmount, notesTotal, validNotePrice } from '../deliveryNote';
import { validPrice } from '../documentCurrency';
import { saveCandidates } from '../priceList';

/** MUT-2821: a price holds its currency's decimals (three for JOD and KWD), kept as typed. */
describe('price decimals follow the currency (MUT-2821)', () => {
  it.each(['JOD', 'KWD'] as const)('%s takes three decimals and no more', (currency) => {
    expect(validPrice('1.250', currency)).toBe(true);
    expect(validNotePrice('1.250', currency)).toBe(true);
    expect(validPrice('1.2505', currency)).toBe(false);
    expect(validNotePrice('1.2505', currency)).toBe(false);
  });

  it.each(['ILS', 'USD', 'EUR', 'GBP'] as const)('%s takes two decimals and refuses a third', (currency) => {
    expect(validPrice('1.25', currency)).toBe(true);
    expect(validPrice('1.255', currency)).toBe(false);
    expect(validNotePrice('1.255', currency)).toBe(false);
    expect(validNotePrice('1.250', currency)).toBe(false);
  });

  it('a delivery-note line and total are exact in the currency’s minor units, half up', () => {
    expect(lineAmount({ quantity: '3', unitPrice: '1.250' }, 'JOD')).toBe('3.750');
    expect(lineAmount({ quantity: '0.5', unitPrice: '1.001' }, 'KWD')).toBe('0.501');
    expect(lineAmount({ quantity: '2', unitPrice: '0.005' }, 'JOD')).toBe('0.010');
    expect(lineAmount({ quantity: '1.5', unitPrice: '0.25' }, 'ILS')).toBe('0.38');
    const line = { description: 'Ram', quantity: '1', unit: '', unitPrice: '1.255' };
    expect(notesTotal([line, { ...line, unitPrice: '0.001' }], 'JOD')).toBe('1.256');
    expect(notesTotal([line], 'ILS')).toBeNull();
    expect(notesTotal([{ ...line, unitPrice: '1.2' }], 'ILS')).toBe('1.20');
  });

  it('offers a typed three-decimal dinar line for the price list, never a three-decimal shekel one', () => {
    const lines = [{ description: 'Bread', kind: 'GOODS' as const, unitPrice: '1.250' }];
    expect(saveCandidates(lines, new Set(), false, 'JOD').map((c) => c.unitPrice)).toEqual(['1.250']);
    expect(saveCandidates(lines, new Set(), false, 'KWD').map((c) => c.unitPrice)).toEqual(['1.250']);
    expect(saveCandidates(lines, new Set(), false, 'ILS')).toEqual([]);
  });
});
