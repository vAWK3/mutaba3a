import { describe, expect, it } from 'vitest';
import type { ExpenseReceiptRecord, ReceiptDocumentKind, SupplierCreditOnTarget } from '../../repositories/ports.js';
import { linkedOfBill, linkedOfExpense, MAX_LINKED } from '../linked-papers.js';

let n = 0;
function file(kind: ReceiptDocumentKind | null, over: Partial<ExpenseReceiptRecord> = {}): ExpenseReceiptRecord {
  n += 1;
  return {
    id: `r${String(n).padStart(3, '0')}`,
    organizationId: 'o',
    expenseId: null,
    filename: 'a.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1,
    status: 'READY',
    filingStatus: 'FILED',
    receivedOn: '2026-11-01',
    suggested: null,
    approved: null,
    createdAt: new Date(Date.UTC(2026, 10, 1, 0, 0, n)),
    deletedAt: null,
    documentKind: kind,
    ...over,
  } as ExpenseReceiptRecord;
}
const credit = (id: string, amountMinor = 11700n): SupplierCreditOnTarget =>
  ({ application: { id: `app-${id}`, amountMinor }, credit: { id, reference: 'CN-9', issueDate: '2026-12-05', currency: 'ILS' }, receiptId: `cr-${id}` }) as unknown as SupplierCreditOnTarget;

describe('linked[] (MUT-2177)', () => {
  it('a bill: own files, payment receipts by payment date, credits, then papers', () => {
    const items = linkedOfBill({
      receipts: [file('DELIVERY_NOTE', { suggested: { readerVersion: 't', documentNumber: { value: '5534', source: 'ocr', confidence: 1 } } }), file('BILL'), file('ORDER')],
      payments: [
        { billPaymentId: 'p2', paidOn: '2026-12-20', receipts: [file('RECEIPT')] },
        { billPaymentId: 'p1', paidOn: '2026-12-14', receipts: [file('TAX_INVOICE_RECEIPT')] },
      ],
      credits: [credit('c1')],
    });
    expect(items.map((i) => [i.source, i.kind, i.billPaymentId])).toEqual([
      ['BILL_FILE', 'BILL', null],
      ['PAYMENT_RECEIPT', 'TAX_INVOICE_RECEIPT', 'p1'],
      ['PAYMENT_RECEIPT', 'RECEIPT', 'p2'],
      ['CREDIT', 'CREDIT_NOTE', null],
      ['PAPER', 'DELIVERY_NOTE', null],
      ['PAPER', 'ORDER', null],
    ]);
    expect(items.find((i) => i.kind === 'DELIVERY_NOTE')?.number).toBe('5534');
    expect(items.find((i) => i.source === 'CREDIT')?.amount).toBe('117.00');
    // A paper carries no money.
    expect(items.filter((i) => i.source !== 'CREDIT').every((i) => i.amount === null)).toBe(true);
  });

  it('skips files not READY or deleted, and caps at 50', () => {
    const many = Array.from({ length: 60 }, () => file('ORDER'));
    expect(linkedOfBill({ receipts: [...many, file('BILL', { status: 'PENDING_UPLOAD' }), file('BILL', { deletedAt: new Date() })], payments: [], credits: [] })).toHaveLength(MAX_LINKED);
    expect(linkedOfBill({ receipts: [file('BILL', { status: 'PENDING_UPLOAD' })], payments: [], credits: [] })).toEqual([]);
  });

  it('an expense: credits then papers; its own receipts are not repeated', () => {
    const items = linkedOfExpense({ receipts: [file('TAX_INVOICE'), file(null), file('DELIVERY_NOTE'), file('OTHER')], credits: [credit('c2')] });
    expect(items.map((i) => [i.source, i.kind])).toEqual([['CREDIT', 'CREDIT_NOTE'], ['PAPER', 'DELIVERY_NOTE'], ['PAPER', 'OTHER']]);
  });
});
