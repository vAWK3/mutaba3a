import { describe, expect, it } from 'vitest';
import type { StatementRead } from '../../api/client';
import { applyOptimistic, countsOf, effectiveChoice, groupRows, itemFor, optionsOf, patchItem, rowsOf, totalMismatch, waitsForDecision } from '../statementReview';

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
