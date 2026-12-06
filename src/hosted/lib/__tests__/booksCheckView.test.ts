import { describe, expect, it } from 'vitest';
import type { BooksCheckExpenseSubject, BooksCheckReceiptSubject, ReceiptCheck } from '../../api/client';
import { libraryFlagOf, reviewMatchOf } from '../booksCheckView';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const R = (n: number) => uuid(100 + n);
const E = (n: number) => uuid(200 + n);
const F = (n: number) => uuid(300 + n);

const receipt = (n: number, over: Partial<BooksCheckReceiptSubject> = {}): BooksCheckReceiptSubject => ({
  id: R(n), vendorName: 'AWS', totalMinor: '2999', currency: 'USD', date: '2026-11-05', time: null, documentNumber: null, filingStatus: 'TO_REVIEW', expenseId: null, kind: 'invoice', mimeType: 'application/pdf', hasPreview: false, ...over,
});
const expense = (n: number): BooksCheckExpenseSubject => ({ id: E(n), vendorName: 'AWS', amountMinor: '11152', currency: 'ILS', occurredOn: '2026-11-06', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false });

const match = (candidates: number[], confidence: 'EXACT' | 'SUGGESTED' = 'EXACT'): ReceiptCheck => ({
  rule: 'R5', findingId: F(1), confidence, action: 'FILE_ONTO', receiptIds: [R(1)], role: null,
  candidates: candidates.map((n, i) => ({ expenseId: E(n), score: 1 - i / 10, amountMatch: 'conversion' as const })),
  subjects: { receipts: { [R(1)]: receipt(1) }, expenses: Object.fromEntries(candidates.map((n) => [E(n), expense(n)])) },
});

describe('reviewMatchOf', () => {
  it('asks nothing without checks, for R3 and for the expense-side rules', () => {
    expect(reviewMatchOf(R(1), undefined)).toEqual({ kind: 'none' });
    expect(reviewMatchOf(R(1), [])).toEqual({ kind: 'none' });
    for (const rule of ['R3', 'R4', 'R6', 'R7'] as const) expect(reviewMatchOf(R(1), [{ rule, findingId: F(2), confidence: 'EXACT', receiptIds: [R(1)] }])).toEqual({ kind: 'none' });
  });

  it('R5 exact: one candidate, exact', () => {
    const m = reviewMatchOf(R(1), [match([1])]);
    expect(m).toMatchObject({ kind: 'question', findingId: F(1), exact: true });
    if (m.kind === 'question') {
      expect(m.kind).toBe('question');
      expect(m.candidates.map((c) => c.expenseId)).toEqual([E(1)]);
    }
  });

  it('R5 suggested with three candidates keeps the server order, best first', () => {
    const m = reviewMatchOf(R(1), [match([3, 1, 2], 'SUGGESTED')]);
    expect(m).toMatchObject({ kind: 'question', exact: false });
    expect(m.kind === 'question' && m.candidates.map((c) => c.expenseId)).toEqual([E(3), E(1), E(2)]);
  });

  it('R5 with no candidate asks nothing', () => {
    expect(reviewMatchOf(R(1), [match([])])).toEqual({ kind: 'none' });
  });

  it('a free or trial plan (rule only) gets the teaser, never details', () => {
    expect(reviewMatchOf(R(1), [{ rule: 'R5' }])).toEqual({ kind: 'teaser', rule: 'R5' });
    expect(reviewMatchOf(R(1), [{ rule: 'R3' }])).toEqual({ kind: 'none' });
  });

  it('R1: the copy asks, with the original and its expense; the kept original asks nothing', () => {
    const subjects = { receipts: { [R(1)]: receipt(1), [R(2)]: receipt(2, { filingStatus: 'FILED', expenseId: E(1) }) }, expenses: { [E(1)]: expense(1) } };
    const copy: ReceiptCheck = { rule: 'R1', findingId: F(3), confidence: 'EXACT', action: 'DELETE_COPY', receiptIds: [R(1), R(2)], role: 'copy', subjects };
    const m = reviewMatchOf(R(1), [copy]);
    expect(m).toMatchObject({ kind: 'question', exact: true });
    if (m.kind === 'question') {
      expect(m.row.finding.rule).toBe('R1');
      expect(m.original?.id).toBe(R(2));
      expect(m.originalExpense?.id).toBe(E(1));
    }
    expect(reviewMatchOf(R(2), [{ ...copy, role: 'original' }])).toEqual({ kind: 'none' });
  });

  it('R2: nothing filed → the form files the other one with it; one filed → the fix files this one onto its expense', () => {
    const open = { receipts: { [R(1)]: receipt(1, { kind: 'invoice' }), [R(2)]: receipt(2, { kind: 'receipt' }) }, expenses: {} };
    const pair: ReceiptCheck = { rule: 'R2', findingId: F(4), confidence: 'EXACT', action: 'FILE_TOGETHER', receiptIds: [R(1), R(2)], role: 'invoice', subjects: open };
    const a = reviewMatchOf(R(1), [pair]);
    expect(a.kind === 'question' && { with: a.fileWith, onto: a.pairExpenseId, others: a.others.map((s) => s.id) }).toEqual({ with: [R(2)], onto: null, others: [R(2)] });
    const filed = { ...open, receipts: { ...open.receipts, [R(2)]: receipt(2, { kind: 'receipt', filingStatus: 'FILED', expenseId: E(9) }) } };
    const b = reviewMatchOf(R(1), [{ ...pair, subjects: filed }]);
    expect(b.kind === 'question' && { with: b.fileWith, onto: b.pairExpenseId }).toEqual({ with: [], onto: E(9) });
  });

  it('a match comes before a copy before a pair', () => {
    const copy: ReceiptCheck = { rule: 'R1', findingId: F(3), confidence: 'EXACT', receiptIds: [R(1), R(2)], role: 'copy', subjects: { receipts: { [R(2)]: receipt(2) }, expenses: {} } };
    const m = reviewMatchOf(R(1), [copy, match([1])]);
    expect(m.kind === 'question' && m.row.finding.rule).toBe('R5');
  });
});

describe('libraryFlagOf', () => {
  it('names the kind, never colour alone', () => {
    expect(libraryFlagOf(R(1), [match([1])])).toEqual({ key: 'exact', tone: 'exact' });
    expect(libraryFlagOf(R(1), [match([1], 'SUGGESTED')])).toEqual({ key: 'possible', tone: 'possible' });
    const subjects = { receipts: { [R(2)]: receipt(2) }, expenses: {} };
    expect(libraryFlagOf(R(1), [{ rule: 'R1', findingId: F(3), confidence: 'EXACT', receiptIds: [R(1), R(2)], role: 'copy', subjects }])).toEqual({ key: 'copy', tone: 'copy' });
    expect(libraryFlagOf(R(1), [{ rule: 'R2', findingId: F(4), confidence: 'EXACT', receiptIds: [R(1), R(2)], role: 'invoice', subjects }])).toEqual({ key: 'samePayment', tone: 'pair' });
  });

  it('shows no flag for the kept original, R3 or no check; a free plan gets the kind words', () => {
    expect(libraryFlagOf(R(1), undefined)).toBeNull();
    expect(libraryFlagOf(R(1), [{ rule: 'R3', findingId: F(2) }])).toBeNull();
    expect(libraryFlagOf(R(2), [{ rule: 'R1', findingId: F(3), receiptIds: [R(1), R(2)], role: 'original', subjects: { receipts: {}, expenses: {} } }])).toBeNull();
    expect(libraryFlagOf(R(1), [{ rule: 'R1' }])).toEqual({ key: 'starterCopy', tone: 'paid' });
    expect(libraryFlagOf(R(1), [{ rule: 'R5' }])).toEqual({ key: 'starterMatch', tone: 'paid' });
    expect(libraryFlagOf(R(1), [{ rule: 'R2' }])).toEqual({ key: 'starterPair', tone: 'paid' });
  });
});
