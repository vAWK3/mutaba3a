import { describe, expect, it } from 'vitest';
import type { PaymentRecord } from '../../repositories/ports.js';
import { withholdingByClient, withholdingTotals } from '../withholding.js';

const pay = (over: Partial<PaymentRecord>): PaymentRecord => ({ id: 'p', customerId: 'c1', currency: 'ILS', amountMinor: 1_000_000n, withheldMinor: 50_000n, receivedOn: '2026-12-10', status: 'POSTED', ...over }) as PaymentRecord;

/** A payment recorded before MUT-1322: no withholding field at all. */
const withoutWithholding = (p: PaymentRecord): PaymentRecord => {
  const copy = { ...p };
  delete copy.withheldMinor;
  return copy;
};

describe('withholdingByClient (MUT-1322, ADR-705)', () => {
  it('sums what was withheld and what it settled per client and currency, in the range, posted only', () => {
    const rows = withholdingByClient(
      [
        pay({ id: 'a' }),
        pay({ id: 'b', amountMinor: 200_000n, withheldMinor: 20_000n, receivedOn: '2026-12-01' }),
        pay({ id: 'c', customerId: 'c2', currency: 'USD', amountMinor: 50_000n, withheldMinor: 2_500n }),
        pay({ id: 'd', withheldMinor: 0n }),
        withoutWithholding(pay({ id: 'e' })),
        pay({ id: 'f', status: 'REVERSED' }),
        pay({ id: 'g', receivedOn: '2026-11-30' }),
        pay({ id: 'h', receivedOn: '2027-01-01' }),
      ],
      { from: '2026-12-01', to: '2026-12-31' },
    );
    expect(rows.map(({ items, ...row }) => ({ ...row, items: items.map((p) => p.id) }))).toEqual([
      { customerId: 'c1', currency: 'ILS', withheldMinor: 70_000n, settledMinor: 1_200_000n, payments: 2, items: ['a', 'b'] },
      { customerId: 'c2', currency: 'USD', withheldMinor: 2_500n, settledMinor: 50_000n, payments: 1, items: ['c'] },
    ]);
  });

  it('MUT-2763: totals add the clients of one currency, never two currencies', () => {
    const rows = withholdingByClient([pay({}), pay({ customerId: 'c2', withheldMinor: 1_000n }), pay({ customerId: 'c2', currency: 'USD', withheldMinor: 2_500n })], { from: '2026-12-01', to: '2026-12-31' });
    expect(withholdingTotals(rows)).toEqual([
      { currency: 'ILS', withheldMinor: 51_000n, settledMinor: 2_000_000n },
      { currency: 'USD', withheldMinor: 2_500n, settledMinor: 1_000_000n },
    ]);
  });

  it('nothing withheld: no rows', () => {
    expect(withholdingByClient([pay({ withheldMinor: 0n })], { from: '2026-01-01', to: '2026-12-31' })).toEqual([]);
  });
});
