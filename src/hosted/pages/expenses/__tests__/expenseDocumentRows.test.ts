import { describe, expect, it } from 'vitest';
import { billRow, bucketsShown, composeDocumentRows, documentKindOf, expenseRow, needsBucketCurrencies, offersToPay } from '../expenseDocumentRows';
import { bill } from '../../__tests__/billFixtures';
import type { ExpenseListItem } from '../../../api/client';

/** MUT-2070 (layout C): the rows of Expenses' Documents list. The portal decides no rule: state and VAT come from `backing`. */
const vat = { treatment: 'STANDARD_RATED', rateBasisPoints: 1700, net: '1000.00', vat: '170.00', gross: '1170.00' } as const;
const doc = (kind: string | null) => ({ receiptId: 'r1', kind }) as never;
const expense = (over: Record<string, unknown> = {}) =>
  ({ id: 'x1', occurredOn: '2026-12-01', amount: '1170.00', currency: 'ILS', title: 'Toner', vendor: 'Al-Quds', vat, firstReceipt: null, ...over }) as unknown as ExpenseListItem;

describe('a rejected expense (MUT-2822)', () => {
  const backing = (documents: unknown[], awaiting: string | null = null) => ({ state: 'PAID', documents, proof: true, vatDeductible: false, awaiting });

  it('reads Rejected with a document or without, marks on or off, and keeps its naming', () => {
    for (const marks of [false, true]) {
      const filed = expenseRow(expense({ approval: 'REJECTED', backing: backing([doc('RECEIPT')]) }), marks);
      expect(filed).toMatchObject({ mark: 'REJECTED', kind: 'RECEIPT', whatFor: 'Toner' });
      expect(filed.name).toBeUndefined();
    }
    expect(expenseRow(expense({ approval: 'REJECTED', backing: backing([]) }))).toMatchObject({ mark: 'REJECTED', whatFor: 'Toner' });
    expect(expenseRow(expense({ approval: 'REJECTED', backing: backing([]) })).name).toBeUndefined();
    expect(expenseRow(expense({ approval: 'REJECTED' })).mark).toBe('REJECTED');
  });

  it('says an expense waits for approval, with a document or without', () => {
    expect(expenseRow(expense({ approval: 'PENDING', backing: backing([doc('RECEIPT')]) })).mark).toBe('WAITING_APPROVAL');
    expect(expenseRow(expense({ approval: 'PENDING', backing: backing([], 'NEEDS_RECEIPT') }), true)).toMatchObject({ mark: 'WAITING_APPROVAL', name: 'Toner' });
  });

  it('marks nothing else', () => {
    expect(expenseRow(expense({ approval: 'APPROVED', backing: backing([doc('RECEIPT')]) })).mark).toBeUndefined();
    expect(expenseRow(expense({ backing: backing([], 'NEEDS_RECEIPT') })).mark).toBeUndefined();
  });
});

describe('documentKindOf', () => {
  it('names the row by the document that proves most, a bill last, null when none is read', () => {
    expect(documentKindOf([doc('BILL'), doc('TAX_INVOICE')])).toBe('TAX_INVOICE');
    expect(documentKindOf([doc('TAX_INVOICE'), doc('TAX_INVOICE_RECEIPT')])).toBe('TAX_INVOICE_RECEIPT');
    expect(documentKindOf([doc(null)])).toBeNull();
    expect(documentKindOf(undefined)).toBeNull();
  });
});

describe('billRow', () => {
  it('reads the state and the Deductible VAT from backing, the number from the bill reference', () => {
    const row = billRow(bill({ backing: { state: 'TO_PAY', documents: [doc('TAX_INVOICE')], vatDeductible: true } as never }));
    expect(row).toMatchObject({ source: 'bill', state: 'TO_PAY', kind: 'TAX_INVOICE', number: 'INV-88231', deductibleVat: '170.00', left: null, supplier: 'Al-Quds Office Supplies', whatFor: 'Paper and toner' });
  });
  it('shows no Deductible VAT without a tax invoice, and the dash is the row\'s to draw', () => {
    expect(billRow(bill({ backing: { state: 'TO_PAY', documents: [doc('BILL')], vatDeductible: false } as never })).deductibleVat).toBeNull();
  });
  it('is partly paid with what is left, and overdue only while it is not paid', () => {
    const partly = billRow(bill({ overdue: true, daysOverdue: 4, outstanding: '500.00', backing: { state: 'PARTLY_PAID', documents: [], vatDeductible: false } as never }));
    expect(partly).toMatchObject({ state: 'PARTLY_PAID', left: '500.00', overdue: true });
    expect(billRow(bill({ overdue: true, backing: { state: 'PAID', documents: [], vatDeductible: false } as never })).overdue).toBe(false);
  });
  it('falls back to the payment state, and an unknown kind stays null, against an older API', () => {
    expect(billRow(bill({ paymentState: 'PARTIAL', outstanding: '10.00' })).state).toBe('PARTLY_PAID');
    expect(billRow(bill()).kind).toBeNull();
  });
});

describe('expenseRow', () => {
  it('is Paid, with its VAT only when a tax invoice is filed', () => {
    expect(expenseRow(expense({ backing: { state: 'PAID', documents: [doc('TAX_INVOICE_RECEIPT')], proof: true, vatDeductible: true, awaiting: null } })).deductibleVat).toBe('170.00');
    const bare = expenseRow(expense({ backing: { state: 'PAID', documents: [doc('RECEIPT')], proof: true, vatDeductible: false, awaiting: null } }));
    expect(bare).toMatchObject({ state: 'PAID', deductibleVat: null, kind: 'RECEIPT', overdue: false });
  });
});

describe('composeDocumentRows', () => {
  const bills = [bill({ id: 'b1' }), bill({ id: 'b2' })];
  const paid = [expense({ id: 'p1' }), expense({ id: 'p2' })];
  it('lists the To pay rows, then the Paid rows, on All', () => {
    expect(composeDocumentRows('all', bills, paid).map((r) => r.id)).toEqual(['b1', 'b2', 'p1', 'p2']);
  });
  it('lists one side on To pay and on Paid', () => {
    expect(composeDocumentRows('to-pay', bills, paid).map((r) => r.id)).toEqual(['b1', 'b2']);
    expect(composeDocumentRows('paid', bills, paid).map((r) => r.id)).toEqual(['p1', 'p2']);
  });
  it('has no bucket rows on To pay', () => {
    expect([bucketsShown('all'), bucketsShown('paid'), bucketsShown('to-pay')]).toEqual([true, true, false]);
  });
});

describe('offersToPay', () => {
  it('offers To pay for a supplier tax invoice or bill with no proof, never for a plain receipt or nothing', () => {
    expect(offersToPay({ state: 'PAID', documents: [doc('TAX_INVOICE')], proof: false, vatDeductible: true, awaiting: 'NEEDS_RECEIPT' })).toBe(true);
    expect(offersToPay({ state: 'PAID', documents: [doc('BILL')], proof: false, vatDeductible: false, awaiting: 'NEEDS_RECEIPT' })).toBe(true);
    expect(offersToPay({ state: 'PAID', documents: [], proof: false, vatDeductible: false, awaiting: 'NEEDS_RECEIPT' })).toBe(false);
    expect(offersToPay(undefined)).toBe(false);
  });
});

describe('needsBucketCurrencies', () => {
  it('totals per currency, the most first, never across currencies', () => {
    const rows = needsBucketCurrencies([
      { amount: '10.50', currency: 'ILS' },
      { amount: '-4.50', currency: 'ILS' },
      { amount: '200.00', currency: 'USD' },
    ] as never);
    expect(rows.map((r) => [r.currency, r.total, r.count])).toEqual([['USD', '200.00', 1], ['ILS', '15.00', 2]]);
  });
  it('is empty with nothing waiting', () => {
    expect(needsBucketCurrencies([])).toEqual([]);
  });
});
