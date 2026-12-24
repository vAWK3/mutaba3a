import { describe, expect, it } from 'vitest';
import { documentMatch, parseDocumentSearch } from '../document-search.js';

const doc = (over: Partial<Parameters<typeof documentMatch>[1]> = {}) => ({ docType: 'TAX_INVOICE' as const, number: 1042, customerName: 'مخبز أحمد', grossMinor: 118_000n, currency: 'ILS', ...over });
const match = (q: string, over: Parameters<typeof doc>[0] = {}) => {
  const search = parseDocumentSearch(q);
  return search ? documentMatch(search, doc(over)) : 'nothing';
};

describe('parseDocumentSearch: the minimums (MUT-1837)', () => {
  it.each(['', '  ', '7', '٧', 'PR', 'ab', 'שם', '%_', '-- 4'])('%j is too short', (q) => expect(parseDocumentSearch(q)).toBeNull());
  it.each(['10', '٤٢', 'abc', 'PR-0007', '%_%'])('%j searches', (q) => expect(parseDocumentSearch(q)).not.toBeNull());
});

describe('documentMatch', () => {
  it('a number is exact, never a prefix; Arabic-Indic digits too', () => {
    expect(match('1042')).toBe('number');
    expect(match('١٠٤٢')).toBe('number');
    expect(match('10')).toBeNull();
    expect(match('104')).toBeNull();
  });
  it('the number as shown', () => {
    expect(match('PR-0007', { docType: 'PAYMENT_REQUEST', number: 7 })).toBe('number');
    expect(match('pr-0007', { docType: 'PAYMENT_REQUEST', number: 7 })).toBe('number');
    expect(match('200-0007', { docType: 'DELIVERY_NOTE', number: 7 })).toBe('number');
    expect(match('PR-0007', { docType: 'TAX_INVOICE', number: 7 })).toBeNull();
  });
  it('the exact total, in the currency’s own decimals', () => {
    expect(match('1,180')).toBe('total');
    expect(match('1180.00')).toBe('total');
    expect(match('1,180.5')).toBeNull();
    expect(match('118')).toBeNull();
    expect(match('1180', { currency: 'JOD', grossMinor: 1_180_000n })).toBe('total');
    expect(match('12.345', { currency: 'JOD', grossMinor: 12_345n })).toBe('total');
    expect(match('1180', { currency: 'JOD', grossMinor: 118_000n })).toBeNull();
    // Three decimals never mean a two-decimal amount.
    expect(match('12.345', { grossMinor: 1_234n })).toBeNull();
    expect(match('9'.repeat(40))).toBeNull();
  });
  it('the customer’s name, folded; % and _ are ordinary characters', () => {
    expect(match('احمد')).toBe('customer');
    expect(match('כהנ', { customerName: 'משה כהן' })).toBe('customer');
    expect(match('100%', { customerName: 'Save 100% Ltd' })).toBe('customer');
    expect(match('a_b', { customerName: 'axb' })).toBeNull();
    expect(match('547', { customerName: 'Studio 547' })).toBe('customer');
    expect(match('54', { customerName: 'Studio 54' })).toBeNull();
  });
});
