import { describe, expect, it } from 'vitest';
import type { BillRecord, ExpenseRecord } from '../../repositories/ports.js';
import { MAX_SUGGESTIONS, digitsOf, sameNumber, suggestTargets, type CreditToPlace } from '../suggest.js';

let n = 0;
const bill = (over: Partial<BillRecord> = {}): BillRecord => ({
  id: `b${++n}`, organizationId: 'o', vendorId: 'v1', vendor: 'Print House', currency: 'ILS', grossMinor: 117000n, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null,
  issueDate: '2026-11-01', dueDate: '2026-12-01', status: 'OPEN', paidMinor: 0n, creditedMinor: 0n, title: null, reference: null, notes: null, categoryId: null, createdByUserId: null,
  version: 1, createdAt: new Date(0), updatedAt: new Date(0), deletedAt: null, ...over,
});
const expense = (over: Partial<ExpenseRecord> = {}): ExpenseRecord => ({
  id: `e${++n}`, organizationId: 'o', occurredOn: '2026-11-10', amountMinor: 50000n, currency: 'ILS', title: null, vendor: 'Print House', vendorId: 'v1', categoryId: null, customerId: null, projectId: null, notes: null,
  createdByUserId: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, version: 1, createdAt: new Date(0), updatedAt: new Date(0), deletedAt: null, ...over,
});
const credit: CreditToPlace = { vendorId: 'v1', vendor: 'Print House', currency: 'ILS', amountMinor: 11700n, issueDate: '2026-12-05', referencedNumber: null };
const ids = (s: ReturnType<typeof suggestTargets>) => s.map((x) => (x.target.kind === 'bill' ? x.target.bill.id : x.target.expense.id));

describe('MUT-1800: suggestTargets (T7)', () => {
  it('the bill the credit note names comes first, by digits, even outside the window', () => {
    const near = bill({ grossMinor: 11800n, issueDate: '2026-12-01' });
    const named = bill({ reference: 'INV-0012345', issueDate: '2025-01-01' });
    const s = suggestTargets({ ...credit, referencedNumber: "חשבונית מס' 12345" }, [near, named], []);
    expect(ids(s)).toEqual([named.id, near.id]);
    expect(s[0]!.matchedBy).toBe('reference');
    expect(s[1]!.matchedBy).toBe('vendor_amount');
  });

  it('a referenced number of another supplier is not taken when the credit knows its vendor', () => {
    const other = bill({ vendorId: 'v2', vendor: 'Landlord', reference: '12345' });
    expect(suggestTargets({ ...credit, referencedNumber: '12345' }, [other], [])).toEqual([]);
  });

  it('then the vendor\'s bills in the window that owe at least the credit, nearest amount first; then its expenses', () => {
    const big = bill({ grossMinor: 500000n, issueDate: '2026-10-01' });
    const close = bill({ grossMinor: 12000n, issueDate: '2026-11-20' });
    const small = bill({ grossMinor: 5000n });
    const old = bill({ grossMinor: 12000n, issueDate: '2026-05-01' });
    const later = bill({ grossMinor: 12000n, issueDate: '2026-12-06' });
    const usd = bill({ currency: 'USD' });
    const exp = expense({ amountMinor: 20000n });
    const s = suggestTargets(credit, [big, close, small, old, later, usd], [{ expense: exp, creditedMinor: 0n, documentNumbers: [] }]);
    expect(ids(s)).toEqual([close.id, big.id, exp.id]);
  });

  it('expenses match on their receipts\' numbers, net of credits already on them', () => {
    const e = expense({ amountMinor: 20000n, occurredOn: '2025-01-01' });
    const spent = expense({ amountMinor: 20000n });
    const s = suggestTargets({ ...credit, referencedNumber: '777' }, [], [{ expense: e, creditedMinor: 5000n, documentNumbers: ['A-777'] }, { expense: spent, creditedMinor: 20000n, documentNumbers: ['777'] }]);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ matchedBy: 'reference', leftMinor: 15000n });
  });

  it('the expense its credit note is filed on is first, once', () => {
    const e = expense();
    const s = suggestTargets(credit, [], [{ expense: e, creditedMinor: 0n, documentNumbers: [] }], e.id);
    expect(s).toHaveLength(1);
    expect(s[0]!.matchedBy).toBe('filed');
  });

  it('at most five, each target once', () => {
    const many = Array.from({ length: 9 }, () => bill({ reference: '9' }));
    expect(suggestTargets({ ...credit, referencedNumber: '9' }, many, [])).toHaveLength(MAX_SUGGESTIONS);
  });

  it('numbers compare by digits, leading zeros aside, never empty', () => {
    expect(digitsOf('INV-12/34')).toBe('1234');
    expect(sameNumber('00123', 'No. 123')).toBe(true);
    expect(sameNumber('abc', 'def')).toBe(false);
  });
});
