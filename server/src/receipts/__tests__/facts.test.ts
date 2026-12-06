import { describe, expect, it } from 'vitest';
import { receiptInvoiceOn, type InvoiceDateBill, type InvoiceDateExpense } from '../facts.js';
import type { ReceiptSuggestion } from '../../repositories/ports.js';

/** MUT-1335 (ADR-463): the one definition of a receipt's invoice date. */
const read: ReceiptSuggestion = { readerVersion: 'server-ocr-1', date: { value: '2026-09-14', source: 'ocr', confidence: 0.9 } };
const dated = (value: string): ReceiptSuggestion => ({ readerVersion: 'x', date: { value, source: 'ocr', confidence: 0.5 } });
const expense: InvoiceDateExpense = { occurredOn: '2026-10-01', deletedAt: null };
const bill: InvoiceDateBill = { issueDate: '2026-08-30', deletedAt: null };

describe('receiptInvoiceOn', () => {
  it('To review: the date read from it', () => {
    expect(receiptInvoiceOn({ suggested: read }, {})).toBe('2026-09-14');
  });

  it('nothing read, or no date read: none', () => {
    expect(receiptInvoiceOn({ suggested: null }, {})).toBeNull();
    expect(receiptInvoiceOn({ suggested: { readerVersion: 'x' } }, {})).toBeNull();
  });

  it('a read value that is not a day is left out', () => {
    for (const value of ['14/09/2026', '2026-13-01', '2026-09-32', '2026-9-1', ' 2026-09-14', '']) expect(receiptInvoiceOn({ suggested: dated(value) }, {})).toBeNull();
  });

  it('Filed to an expense: the expense date wins over what was read', () => {
    expect(receiptInvoiceOn({ suggested: read }, { expense })).toBe('2026-10-01');
  });

  it('Filed to a bill: its issue date', () => {
    expect(receiptInvoiceOn({ suggested: read }, { bill })).toBe('2026-08-30');
  });

  it('a deleted expense or bill counts as none: back to what was read', () => {
    expect(receiptInvoiceOn({ suggested: read }, { expense: { ...expense, deletedAt: new Date() } })).toBe('2026-09-14');
    expect(receiptInvoiceOn({ suggested: null }, { bill: { ...bill, deletedAt: new Date() } })).toBeNull();
  });
});
