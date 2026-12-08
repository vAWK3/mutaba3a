import { describe, expect, it } from 'vitest';
import { clearedSupplierDate, hasSupplierDate, matchesSupplierDate, suppliersOf } from '../supplierDateFilter';

describe('supplier and date filters (MUT-1423)', () => {
  const row = { supplier: 'Bezeq', date: '2026-11-15' };

  it('keeps everything when no filter is set', () => {
    expect(matchesSupplierDate(row, {})).toBe(true);
    expect(hasSupplierDate({})).toBe(false);
  });

  it('matches the supplier exactly', () => {
    expect(matchesSupplierDate(row, { supplier: 'Bezeq' })).toBe(true);
    expect(matchesSupplierDate(row, { supplier: 'Partner' })).toBe(false);
    expect(matchesSupplierDate({ supplier: null, date: row.date }, { supplier: 'Bezeq' })).toBe(false);
  });

  it('takes both date ends inclusively', () => {
    expect(matchesSupplierDate(row, { from: '2026-11-15', to: '2026-11-15' })).toBe(true);
    expect(matchesSupplierDate(row, { from: '2026-11-16' })).toBe(false);
    expect(matchesSupplierDate(row, { to: '2026-11-14' })).toBe(false);
  });

  it('lists suppliers once and clears only its own keys', () => {
    expect(suppliersOf([{ supplier: 'A' }, { supplier: null }, { supplier: 'B' }, { supplier: 'A' }])).toEqual(['A', 'B']);
    expect(clearedSupplierDate({ status: 'paid' as const, supplier: 'A', from: '2026-01-01' })).toEqual({ status: 'paid' });
    expect(hasSupplierDate({ to: '2026-01-01' })).toBe(true);
  });
});
