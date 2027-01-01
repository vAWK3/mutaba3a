import { describe, expect, it } from 'vitest';
import type { Receivable, StatementRead } from '../../api/client';
import { applyOptimistic, choosesPayment, countsOf, effectiveChoice, groupRows, itemFor, linkable, optionsOf, patchItem, rowsOf, sectionOf, shortEntryFor, totalMismatch, waitsForDecision } from '../statementReview';

const base = { page: 1, category: null, currency: 'ILS', original: null, installment: null, balanceMinor: null, matches: [], choice: null };
const read = {
  id: 'r', status: 'DONE', version: 1, failReason: null, pagesTotal: 1, pagesDone: 1, expiresAt: '', createdAt: '', periodFrom: null, periodTo: null, total: null, currency: null, hasFile: true,
  reading: {
    kind: 'card', accountTail: '1', statementDate: null, currency: 'ILS', unreadable: [],
    checks: [{ page: 1, printedMinor: '1000', readMinor: '900', matches: false }],
    transactions: [
      { ...base, date: '2026-11-01', description: 'A', amountMinor: '-100', rowKey: 'a', suggestion: { choice: 'EXPENSE', reason: null, categoryId: 'cat' } },
      { ...base, date: '2026-11-02', description: 'B', amountMinor: '-200', rowKey: 'b', suggestion: { choice: 'LINK', reason: 'match', link: { kind: 'expense', id: 'e1' } }, matches: [{ kind: 'expense', id: 'e1', score: 1, daysApart: 0, reasons: [], vendorMatch: 'similar', occurredOn: '2026-11-02', vendor: 'B' }] },
      { ...base, date: '2026-11-03', description: 'C', amountMinor: '300', rowKey: 'c', suggestion: { choice: 'INCOME', reason: null, customerId: 'cu' } },
      { ...base, date: '2026-11-04', description: 'D', amountMinor: '-50', rowKey: 'd', suggestion: { choice: 'SKIP', reason: 'dup', statementMonth: '2026-10' } },
    ],
    undecided: [{ page: 1, date: '2026-11-05', description: 'U', amountMinor: '700', currency: 'ILS', rowKey: 'u', suggestion: { choice: 'SKIP', reason: 'sign' }, matches: [], choice: null }],
  },
} as unknown as StatementRead;

describe('statement review rules (MUT-793)', () => {
  const rows = rowsOf(read);

  it('sections by suggestion: the unsure rows first, nothing moves when a choice changes', () => {
    const groups = groupRows(rows);
    expect(groups.decide.map((r) => r.rowKey)).toEqual(['u']);
    expect(groups.add.map((r) => r.rowKey)).toEqual(['a', 'c']);
    expect(groups.inBooks.map((r) => r.rowKey)).toEqual(['b']);
    expect(groups.skipped.map((r) => r.rowKey)).toEqual(['d']);
    const changed = applyOptimistic(read, [{ rowKey: 'a', choice: 'SKIP' }], 'now');
    expect(groupRows(rowsOf(changed)).add.map((r) => r.rowKey)).toEqual(['a', 'c']);
  });

  it('counts what Confirm will write: the choice, else the suggestion; a row with no sign read is Skip', () => {
    expect(countsOf(rows)).toEqual({ expenses: 1, income: 1, linked: 1, skipped: 2 });
    const decided = rowsOf(applyOptimistic(read, [{ rowKey: 'u', choice: 'INCOME', sign: 'IN' }], 'now'));
    expect(countsOf(decided)).toEqual({ expenses: 1, income: 2, linked: 1, skipped: 1 });
    expect(waitsForDecision(rows[0]!)).toBe(true);
    expect(waitsForDecision(decided[0]!)).toBe(false);
  });

  it('a row not read takes its sign from the choice; Link carries the best match; a refund-side row may be an expense', () => {
    const u = rows.find((r) => r.rowKey === 'u')!;
    expect(itemFor(u, 'EXPENSE')).toEqual({ rowKey: 'u', choice: 'EXPENSE', sign: 'OUT' });
    expect(itemFor(u, 'INCOME')).toEqual({ rowKey: 'u', choice: 'INCOME', sign: 'IN' });
    const b = rows.find((r) => r.rowKey === 'b')!;
    expect(itemFor(b, 'LINK')).toEqual({ rowKey: 'b', choice: 'LINK', linkTo: { kind: 'expense', id: 'e1' } });
    const c = rows.find((r) => r.rowKey === 'c')!;
    expect(optionsOf(c, true)).toMatchObject({ expense: true, income: true, link: false });
    expect(optionsOf(c, false).income).toBe(false);
    expect(optionsOf(b, true).link).toBe(true);
  });

  it('a field edit keeps the row’s choice and carries only what the choice needs', () => {
    const a = rows.find((r) => r.rowKey === 'a')!;
    expect(effectiveChoice(a)).toBe('EXPENSE');
    expect(patchItem(a, { categoryId: 'other' })).toEqual({ rowKey: 'a', choice: 'EXPENSE', categoryId: 'other' });
    expect(patchItem(a, { description: 'Pharmacy' })).toEqual({ rowKey: 'a', choice: 'EXPENSE', categoryId: 'cat', description: 'Pharmacy' });
  });

  it('reads the first section total that does not match', () => {
    expect(totalMismatch(read)).toEqual({ read: '900', printed: '1000', currency: 'ILS' });
  });
});

describe('money in and recorded payments (MUT-2558)', () => {
  const match = (kind: string, id: string) => ({ kind, id, score: 1, daysApart: 0, reasons: [], vendorMatch: 'unknown', occurredOn: '2026-11-03', vendor: 'Acme' });
  const one = (amountMinor: string, suggestion: object, matches: object[] = [], choice: object | null = null) =>
    rowsOf({ ...read, reading: { ...read.reading!, undecided: [], transactions: [{ ...base, date: '2026-11-03', description: 'X', amountMinor, rowKey: 'x', suggestion, matches, choice }] } } as unknown as StatementRead)[0]!;
  const choose = { choice: 'SKIP', reason: 'choose' };

  it('a linked payment sits in the books; what needs the person’s word waits in To decide, until they answer', () => {
    const linked = one('300', { choice: 'LINK', reason: 'match', link: { kind: 'payment', id: 'p1' } }, [match('payment', 'p1')]);
    expect([sectionOf(linked), waitsForDecision(linked)]).toEqual(['inBooks', false]);
    for (const row of [one('300', choose, [match('payment', 'p1')]), one('-300', { choice: 'SKIP', reason: 'dup', statementMonth: '2026-10', probable: true }), one('300', { choice: 'EXPENSE', reason: 'refund' })]) {
      expect([sectionOf(row), waitsForDecision(row)]).toEqual(['decide', true]);
      expect(waitsForDecision({ ...row, choice: { choice: 'SKIP' } as never })).toBe(false);
    }
    const refund = one('300', { choice: 'EXPENSE', reason: 'refund', refundOf: { kind: 'expense', id: 'e1' } }, [match('expense', 'e1')]);
    expect([sectionOf(refund), waitsForDecision(refund)]).toEqual(['add', false]);
  });

  it('Link points money in at payments only and money out at expenses only', () => {
    const refund = one('300', { choice: 'EXPENSE', reason: 'refund' }, [match('expense', 'e1'), match('payment', 'p1')]);
    expect(linkable(refund).map((m) => m.id)).toEqual(['p1']);
    expect(itemFor(refund, 'LINK')).toEqual({ rowKey: 'x', choice: 'LINK', linkTo: { kind: 'payment', id: 'p1' } });
    expect(optionsOf(one('300', { choice: 'EXPENSE', reason: 'refund' }, [match('expense', 'e1')]), true).link).toBe(false);
  });

  it('with several payments Link never picks one for the person; with one it does', () => {
    const several = one('300', choose, [match('payment', 'p1'), match('payment', 'p2')]);
    expect([choosesPayment(several), optionsOf(several, true).link]).toEqual([true, false]);
    const single = one('300', choose, [match('payment', 'p1')]);
    expect([choosesPayment(single), optionsOf(single, true).link]).toEqual([true, true]);
  });

  it('a row with no sign linked to a payment is money in', () => {
    const u = { ...one('300', { choice: 'SKIP', reason: 'sign' }, [match('payment', 'p1')]), undecided: true, moneyIn: null };
    expect(itemFor(u, 'LINK')).toEqual({ rowKey: 'x', choice: 'LINK', sign: 'IN', linkTo: { kind: 'payment', id: 'p1' } });
  });

  it('a chosen payment that is gone waits for the person again', () => {
    expect(waitsForDecision(one('300', { choice: 'INCOME', reason: null }, [], { choice: 'LINK', link: { kind: 'payment', id: 'p1' } }))).toBe(true);
  });
});

describe('what a money-in row falls short of (MUT-2763)', () => {
  const row = { amountMinor: '369930', currency: 'ILS' as const };
  const open = (id: string, outstanding: string, currency = 'ILS') => ({ id, outstanding, currency, origin: 'ADJUSTMENT' }) as unknown as Receivable;
  it('one open amount above the row: that one, and by how much', () => {
    expect(shortEntryFor(row, [open('a', '3894.00')], ['ADJUSTMENT'])).toEqual({ receivable: open('a', '3894.00'), short: '194.70' });
  });
  it('an open amount that is exactly the row is what it pays: nothing is asked', () => {
    expect(shortEntryFor(row, [open('a', '3894.00'), open('b', '3699.30')], ['ADJUSTMENT'])).toBeNull();
  });
  it('several above: the one short by a usual rate, else none', () => {
    expect(shortEntryFor(row, [open('a', '9000.00'), open('b', '3894.00')], ['ADJUSTMENT'])?.receivable.id).toBe('b');
    expect(shortEntryFor(row, [open('a', '9000.00'), open('b', '5000.00')], ['ADJUSTMENT'])).toBeNull();
    expect(shortEntryFor(row, [open('a', '3894.00'), open('b', '3894.00')], ['ADJUSTMENT'])).toBeNull();
  });
  it('an issued document of exactly the row is what it pays, and is never the one offered', () => {
    const issued = (outstanding: string) => ({ ...open('inv', outstanding), origin: 'ISSUED_DOCUMENT' as const });
    expect(shortEntryFor(row, [open('a', '3894.00'), issued('3699.30')], ['ADJUSTMENT'])).toBeNull();
    expect(shortEntryFor(row, [issued('3894.00')], ['ADJUSTMENT'])).toBeNull();
  });
  it('smaller amounts and other currencies are not it', () => {
    expect(shortEntryFor(row, [open('a', '100.00'), open('b', '3894.00', 'USD')], ['ADJUSTMENT'])).toBeNull();
  });
});
