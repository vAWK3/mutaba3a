import { describe, expect, it } from 'vitest';
import { incomeBucketsShown, incomeRow, serverStateOf } from '../incomeDocumentRows';

const TODAY = '2026-12-15';
const doc = (o: Record<string, unknown> = {}) =>
  ({ id: 'd1', docType: 'TAX_INVOICE', number: 141, displayNumber: '0141', documentDate: '2026-11-05', currency: 'ILS', customer: { name: 'Client' }, gross: '1170.00', settlement: 'OPEN', outstanding: '1170.00', dueDate: '2026-12-30', overdue: false, paymentRequest: null, paidBy: [], ...o }) as never;

describe('incomeRow', () => {
  it('names the state from the server settlement, with no chip while nothing is wrong', () => {
    expect(incomeRow(doc(), TODAY)).toMatchObject({ word: 'UNPAID', chip: null, left: null });
    expect(incomeRow(doc({ settlement: 'PAID', outstanding: '0.00' }), TODAY)).toMatchObject({ word: 'PAID', chip: null });
  });
  it('is Overdue as a chip, keeping Partly collected as the word under it', () => {
    expect(incomeRow(doc({ overdue: true, dueDate: '2026-12-10' }), TODAY)).toMatchObject({ word: 'UNPAID', chip: { kind: 'overdue', days: 5 } });
    expect(incomeRow(doc({ settlement: 'PARTLY_PAID', outstanding: '200.00', overdue: true, dueDate: '2026-12-10' }), TODAY)).toMatchObject({ word: 'PARTLY_PAID', left: '200.00', chip: { kind: 'overdue' } });
  });
  it('is Due on the due date only while something is owed', () => {
    expect(incomeRow(doc({ dueDate: TODAY }), TODAY).chip).toEqual({ kind: 'due' });
    expect(incomeRow(doc({ dueDate: TODAY, settlement: 'PAID', outstanding: '0.00' }), TODAY).chip).toBeNull();
  });
  it('carries the receipts that paid it, in order', () => {
    const row = incomeRow(doc({ paidBy: [{ id: 'r', docType: 'RECEIPT', number: 93, displayNumber: '0093' }] }), TODAY);
    expect(row.paidBy).toEqual([{ docType: 'RECEIPT', number: '0093' }]);
  });
});

describe('segments', () => {
  it('asks the server for unpaid on To collect and paid on Collected, nothing on All', () => {
    expect(serverStateOf('to-collect')).toBe('unpaid');
    expect(serverStateOf('collected')).toBe('paid');
    expect(serverStateOf('all')).toBeUndefined();
  });
  it('shows the bucket rows on All only', () => {
    expect(incomeBucketsShown('all')).toBe(true);
    expect(incomeBucketsShown('to-collect')).toBe(false);
    expect(incomeBucketsShown('collected')).toBe(false);
  });
});
