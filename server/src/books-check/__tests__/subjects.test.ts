import { describe, expect, it } from 'vitest';
import type { BooksCheckExpenseSubjectRow, BooksCheckFindingRecord, BooksCheckReceiptSubjectRow, LedgerStore } from '../../repositories/ports.js';
import { checkRole, documentKindOf, expenseSubjectOf, loadSubjects, receiptSubjectOf, subjectIdsOf } from '../subjects.js';

/**
 * MUT-1219 (AC2, AC3, AC9): what the views draw of the records a finding names. Receipt fields read `approved ?? suggested`
 * like the engine (plan D2); an expense's posted-by-bill and receipt flags; the copy/original and invoice/receipt roles.
 */
const field = <T>(value: T) => ({ value, source: 'ocr' as const, confidence: 0.9 });

const receiptRow = (over: Partial<BooksCheckReceiptSubjectRow> = {}): BooksCheckReceiptSubjectRow => ({
  id: 'r1',
  filename: 'Invoice-UESWCH-00020.pdf',
  mimeType: 'application/pdf',
  status: 'READY',
  scanStatus: 'CLEAN',
  filingStatus: 'TO_REVIEW',
  expenseId: null,
  suggested: { readerVersion: 't', vendorName: field('Netlify'), totalMinor: field('1900'), currency: field('USD'), date: field('2026-11-20'), time: field('14:32'), documentNumber: field('UESWCH-00020') },
  approved: null,
  ...over,
});

const expenseRow = (over: Partial<BooksCheckExpenseSubjectRow> = {}): BooksCheckExpenseSubjectRow => ({
  id: 'e1',
  vendor: 'Netlify',
  amountMinor: 6840n,
  currency: 'ILS',
  occurredOn: '2026-11-21',
  occurredTime: null,
  categoryId: 'c1',
  billId: null,
  billPaymentId: null,
  readyReceipts: 0,
  notes: null,
  vatMinor: null,
  statementConfirmId: null,
  statementLinkConfirmId: null,
  pictures: [],
  ...over,
});

const findingOf = (over: Partial<BooksCheckFindingRecord>): BooksCheckFindingRecord => ({
  id: 'f1',
  runId: 'run',
  organizationId: 'org',
  rule: 'R5',
  confidence: 'SUGGESTED',
  subjectKey: 'k',
  dataFingerprint: 'f'.repeat(64),
  subjectOn: null,
  refs: { receiptIds: [], expenseIds: [], candidates: [] },
  action: 'FILE_ONTO',
  actionArgs: {},
  status: 'OPEN',
  appliedAt: null,
  appliedByUserId: null,
  fixAllId: null,
  ...over,
});

describe('MUT-1219 receipt subjects', () => {
  it('reads the suggestion when nothing was approved, money in minor units as digits', () => {
    expect(receiptSubjectOf(receiptRow(), true)).toEqual({
      id: 'r1',
      vendorName: 'Netlify',
      totalMinor: '1900',
      currency: 'USD',
      date: '2026-11-20',
      time: '14:32',
      documentNumber: 'UESWCH-00020',
      filingStatus: 'TO_REVIEW',
      expenseId: null,
      kind: 'invoice',
      mimeType: 'application/pdf',
      hasPreview: true,
    });
  });

  it('an approval wins over the suggestion, field by field as the engine reads it', () => {
    const subject = receiptSubjectOf(receiptRow({ filingStatus: 'FILED', expenseId: 'e1', approved: { occurredOn: '2026-11-21', amountMinor: '6840', currency: 'ILS', vendor: null, categoryId: null } }), true);
    expect(subject).toMatchObject({ vendorName: null, totalMinor: '6840', currency: 'ILS', date: '2026-11-21', time: '14:32', documentNumber: 'UESWCH-00020', filingStatus: 'FILED', expenseId: 'e1' });
  });

  it('nothing read: every field null; a file not scanned clean has no preview (unless scanning is off)', () => {
    const subject = receiptSubjectOf(receiptRow({ suggested: null, filename: 'scan.jpg', mimeType: 'image/jpeg', scanStatus: 'PENDING' }), true);
    expect(subject).toMatchObject({ vendorName: null, totalMinor: null, currency: null, date: null, time: null, documentNumber: null, kind: null, hasPreview: false });
    expect(receiptSubjectOf(receiptRow({ scanStatus: 'PENDING' }), false).hasPreview).toBe(true);
    expect(receiptSubjectOf(receiptRow({ status: 'PENDING_UPLOAD' }), false).hasPreview).toBe(false);
  });

  it('a malformed amount or date is unknown, never passed on', () => {
    expect(receiptSubjectOf(receiptRow({ suggested: { readerVersion: 't', totalMinor: field('12.50'), date: field('20/11/2026') } }), true)).toMatchObject({ totalMinor: null, date: null });
  });
});

describe('MUT-1219 document kind', () => {
  it.each([
    ['Invoice-UESWCH-00020.pdf', null, 'invoice'],
    ['Receipt-2741-7744.pdf', null, 'receipt'],
    ['scan.pdf', 'INV-2026-11', 'invoice'],
    ['scan.pdf', 'RCPT 77', 'receipt'],
    ['חשבונית 1201.pdf', null, 'invoice'],
    ['קבלה 1201.pdf', null, 'receipt'],
    ['فاتورة.pdf', null, 'invoice'],
    ['إيصال.jpg', null, 'receipt'],
    ['חשבונית מס קבלה 55.pdf', null, 'receipt'],
    ['Tax invoice-receipt 55.pdf', null, 'receipt'],
    ['IMG_2031.jpg', '00453', null],
    ['invoices-and-more.png', null, 'invoice'],
  ])('%s / %s → %s', (filename, documentNumber, kind) => {
    expect(documentKindOf(filename, documentNumber)).toBe(kind);
  });
});

describe('MUT-1219 expense subjects', () => {
  it('the expense as the views draw it; posted by a bill only with both ids', () => {
    expect(expenseSubjectOf(expenseRow())).toEqual({ id: 'e1', vendorName: 'Netlify', amountMinor: '6840', currency: 'ILS', occurredOn: '2026-11-21', occurredTime: null, categoryId: 'c1', hasReceipt: false, postedByBill: false });
    expect(expenseSubjectOf(expenseRow({ readyReceipts: 2, billId: 'b', billPaymentId: 'p', occurredTime: '09:10' }))).toMatchObject({ hasReceipt: true, postedByBill: true, occurredTime: '09:10' });
    expect(expenseSubjectOf(expenseRow({ billId: 'b' })).postedByBill).toBe(false);
  });
});

describe('MUT-1219 ids, roles and the batched load', () => {
  const r1 = findingOf({ id: 'copy', rule: 'R1', action: 'DELETE_COPY', refs: { receiptIds: ['keep', 'dup'], expenseIds: [], candidates: [] }, actionArgs: { keepReceiptId: 'keep', deleteReceiptIds: ['dup'] } });
  const r2 = findingOf({ id: 'pair', rule: 'R2', action: 'FILE_TOGETHER', refs: { receiptIds: ['inv', 'rcpt'], expenseIds: ['e2'], candidates: [{ expenseId: 'e3', score: 0.9, amountMatch: 'exact' }] }, actionArgs: { receiptIds: ['inv', 'rcpt'], expenseId: 'e2' } });
  const r5 = findingOf({ id: 'match', refs: { receiptIds: ['dup'], expenseIds: ['e1'], candidates: [{ expenseId: 'e1', score: 1, amountMatch: 'exact' }, { expenseId: 'e2', score: 0.5, amountMatch: 'slip' }] } });

  it('every id named once: receipts, expenses and candidates', () => {
    expect(subjectIdsOf([r1, r2, r5])).toEqual({ receiptIds: ['dup', 'inv', 'keep', 'rcpt'], expenseIds: ['e1', 'e2', 'e3'] });
  });

  it('R1: the kept file is the original, the rest copies; R2: invoice, receipt or document by kind; other rules: none', () => {
    expect(checkRole(r1, 'keep', null)).toBe('original');
    expect(checkRole(r1, 'dup', null)).toBe('copy');
    expect(checkRole(r2, 'inv', 'invoice')).toBe('invoice');
    expect(checkRole(r2, 'rcpt', 'receipt')).toBe('receipt');
    expect(checkRole(r2, 'rcpt', null)).toBe('document');
    expect(checkRole(r5, 'dup', 'receipt')).toBeNull();
  });

  it('one store read for every finding; a deleted record is absent and its finding stays', async () => {
    const calls: Array<[string[], string[], unknown]> = [];
    const store = {
      booksCheck: {
        subjects: async (_org: string, receiptIds: readonly string[], expenseIds: readonly string[], options?: unknown) => {
          calls.push([[...receiptIds], [...expenseIds], options]);
          return { receipts: [receiptRow({ id: 'keep' }), receiptRow({ id: 'dup', filename: 'Invoice-UESWCH-00020 (1).pdf' })], expenses: [expenseRow({ id: 'e1' })] };
        },
      },
    } as unknown as Pick<LedgerStore, 'booksCheck'>;
    const subjects = await loadSubjects(store, 'org', [r1, r5], true);
    expect(calls).toEqual([[['dup', 'keep'], ['e1', 'e2'], undefined]]);
    expect(Object.keys(subjects.receipts).sort()).toEqual(['dup', 'keep']);
    expect(Object.keys(subjects.expenses)).toEqual(['e1']);
    expect(subjects.expenses.e1).toMatchObject({ id: 'e1', amountMinor: '6840' });
    expect(await loadSubjects(store, 'org', [], true)).toEqual({ receipts: {}, expenses: {} });
    expect(calls).toHaveLength(1);
  });
});
