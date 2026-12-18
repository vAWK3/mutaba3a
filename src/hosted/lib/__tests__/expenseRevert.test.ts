import { describe, expect, it } from 'vitest';
import type { Expense } from '../../api/client';
import { revertBodyOf } from '../expenseRevert';

const before = {
  id: 'e1',
  occurredOn: '2026-11-09',
  amount: '119.90',
  currency: 'ILS',
  vendor: 'Bezeq',
  notes: null,
  categoryId: 'cat-1',
  vat: { treatment: 'INCLUDED', rateBasisPoints: 1800, amountMinor: '1829' },
  allocationNumber: null,
  version: 3,
} as unknown as Expense;

describe('revertBodyOf (MUT-2206)', () => {
  it('money goes back as amount and currency together', () => {
    expect(revertBodyOf(before, ['amount'])).toEqual({ amount: '119.90', currency: 'ILS' });
    expect(revertBodyOf(before, ['currency'])).toEqual({ amount: '119.90', currency: 'ILS' });
  });

  it('a field that was empty is cleared; others get their old value', () => {
    expect(revertBodyOf(before, ['notes', 'vendor', 'occurredOn'])).toEqual({ notes: null, vendor: 'Bezeq', occurredOn: '2026-11-09' });
  });

  it('VAT goes back as its treatment and rate, or null when there was none', () => {
    expect(revertBodyOf(before, ['vat'])).toEqual({ vat: { treatment: 'INCLUDED', rateBasisPoints: 1800 } });
    expect(revertBodyOf({ ...before, vat: null } as unknown as Expense, ['vat'])).toEqual({ vat: null });
  });

  it('nothing changed, nothing to send', () => {
    expect(revertBodyOf(before, [])).toEqual({});
  });
});
