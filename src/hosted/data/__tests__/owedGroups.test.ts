import { describe, expect, it } from 'vitest';
import type { Receivable } from '../../api/client';
import { groupOwed } from '../owedGroups';

const row = (customerId: string, status: string, outstanding: string, currency = 'ILS') => ({ customerId, status, outstanding, currency, lastRemindedAt: null }) as unknown as Receivable;
const names = new Map([['c1', 'Al-Quds Bakery'], ['c2', 'Nadia']]);

describe('groupOwed (MUT-2212)', () => {
  it('MUT-409: an Owed not yet due adds nothing to its customer, and a customer with only those has no group', () => {
    const groups = groupOwed([row('c1', 'OVERDUE', '100.00'), row('c1', 'PENDING', '750.00'), row('c1', 'DUE', '50.00'), row('c2', 'PENDING', '20.00')], names);
    expect(groups).toEqual([expect.objectContaining({ customerId: 'c1', client: 'Al-Quds Bakery', count: 2, late: 1, outstanding: '150.00' })]);
  });

  it('keeps each currency in its own group', () => {
    expect(groupOwed([row('c1', 'DUE', '100.00'), row('c1', 'DUE', '30.00', 'USD')], names).map((g) => [g.currency, g.outstanding])).toEqual([['ILS', '100.00'], ['USD', '30.00']]);
  });
});
