import { describe, expect, it } from 'vitest';
import type { BooksCheckFinding, BooksCheckSubjects } from '../../../api/client';
import { rowOf } from '../../../data/booksCheckRules';
import { changedFieldsEvent, removedLeftBucket, removedRow } from '../recordChanges';

/** MUT-2091: the event values for a record's change, and an R2 group drawn without the receipts taken out. */

describe('changedFieldsEvent', () => {
  it('names the one kind of field an edit changed', () => {
    expect(changedFieldsEvent(['amount'])).toBe('amount');
    expect(changedFieldsEvent(['occurredOn'])).toBe('date');
    expect(changedFieldsEvent(['vendor'])).toBe('supplier');
    expect(changedFieldsEvent(['paidWith', 'paymentAccountId'])).toBe('paid_how');
    expect(changedFieldsEvent(['notes'])).toBe('other');
  });

  it('a currency changes with its amount: one change, currency', () => {
    expect(changedFieldsEvent(['amount', 'currency'])).toBe('currency');
  });

  it('several kinds read several; nothing reads none', () => {
    expect(changedFieldsEvent(['amount', 'vendor'])).toBe('several');
    expect(changedFieldsEvent([])).toBe('none');
  });
});

describe('removedLeftBucket', () => {
  it('buckets what the group kept', () => {
    expect([1, 2, 3, 7].map(removedLeftBucket)).toEqual(['one', 'two', 'three_plus', 'three_plus']);
  });
});

describe('removedRow', () => {
  const r = (n: number, totalMinor: string) => ({ id: `r${n}`, vendorName: 'Namecheap', totalMinor, currency: 'USD', date: '2026-11-20', time: null, documentNumber: 'INV-2207', filingStatus: 'TO_REVIEW', expenseId: null, kind: 'receipt', mimeType: 'application/pdf', hasPreview: false }) as const;
  const subjects: BooksCheckSubjects = { receipts: { r1: r(1, '4600'), r2: r(2, '4600'), r3: r(3, '999') }, expenses: {} };
  const finding: BooksCheckFinding = { id: 'f1', rule: 'R2', confidence: 'SUGGESTED', action: 'FILE_TOGETHER', actionArgs: { receiptIds: ['r1', 'r2', 'r3'], expenseId: null }, receiptIds: ['r1', 'r2', 'r3'], expenseIds: [], candidates: [], subjectOn: '2026-11-20', status: 'OPEN' };

  it('drops the receipts taken out; with the odd amount gone the group is offered as one expense again', () => {
    const row = rowOf(finding, subjects);
    expect(row.action.type).toBe('none');
    const without = removedRow(row, ['r3'], subjects);
    expect(without.sides.map((s) => s.id)).toEqual(['r1', 'r2']);
    expect(without.action.type).toBe('review');
    // The finding itself is the stored one (its id and arguments go to the server).
    expect(without.finding).toBe(finding);
  });

  it('leaves other rules and an empty exclusion as they are', () => {
    const row = rowOf(finding, subjects);
    expect(removedRow(row, [], subjects)).toBe(row);
  });
});
