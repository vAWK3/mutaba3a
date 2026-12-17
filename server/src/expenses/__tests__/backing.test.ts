import { describe, expect, it } from 'vitest';
import { RECEIPT_DOCUMENT_KINDS } from '../../repositories/ports.js';
import { billBackingOf, expenseBackingOf, isProofKind, isTaxInvoiceKind, NON_PROOF_KINDS, reviewSuggestionOf, TAX_INVOICE_PROVES_PAYMENT } from '../backing.js';

const r = (id: string, kind: (typeof RECEIPT_DOCUMENT_KINDS)[number] | null) => ({ id, kind });

describe('expenseBackingOf (MUT-2029)', () => {
  it('each kind: which proves the payment and which makes VAT deductible', () => {
    const table = RECEIPT_DOCUMENT_KINDS.map((kind) => [kind, isProofKind(kind), isTaxInvoiceKind(kind)]);
    expect(table).toEqual([
      ['RECEIPT', true, false],
      ['BILL', false, false],
      ['TAX_INVOICE', TAX_INVOICE_PROVES_PAYMENT, true],
      ['TAX_INVOICE_RECEIPT', true, true],
      ['CARD_SLIP', true, false],
      ['CREDIT_NOTE', false, false],
      ['DELIVERY_NOTE', false, false],
      ['ORDER', false, false],
      ['OTHER', false, false],
    ]);
    // An unread receipt proves the payment (Needs receipt's rule) but never makes VAT deductible.
    expect([isProofKind(null), isTaxInvoiceKind(null)]).toEqual([true, false]);
  });

  it('no receipt: Needs receipt; marked No receipt: Without receipt; rejected: nothing awaited', () => {
    expect(expenseBackingOf({ receiptWaived: false, approval: 'APPROVED' }, [])).toEqual({ state: 'PAID', documents: [], proof: false, vatDeductible: false, awaiting: 'NEEDS_RECEIPT' });
    expect(expenseBackingOf({ receiptWaived: true }, []).awaiting).toBe('WITHOUT_RECEIPT');
    expect(expenseBackingOf({ approval: 'REJECTED' }, []).awaiting).toBeNull();
  });

  it('a tax invoice alone: deductible VAT, and (while it is no proof) still Needs receipt', () => {
    const b = expenseBackingOf({}, [r('t', 'TAX_INVOICE')]);
    expect(b).toMatchObject({ vatDeductible: true, proof: TAX_INVOICE_PROVES_PAYMENT, awaiting: TAX_INVOICE_PROVES_PAYMENT ? null : 'NEEDS_RECEIPT' });
  });

  it('several receipts of different kinds: deductible if any is a tax invoice, proved if any proves; all are listed', () => {
    const b = expenseBackingOf({}, [r('bill', 'BILL'), r('ti', 'TAX_INVOICE'), r('slip', 'CARD_SLIP')]);
    expect(b).toEqual({ state: 'PAID', documents: [{ receiptId: 'bill', kind: 'BILL' }, { receiptId: 'ti', kind: 'TAX_INVOICE' }, { receiptId: 'slip', kind: 'CARD_SLIP' }], proof: true, vatDeductible: true, awaiting: null });
  });

  it('a bill and a credit note never prove a payment', () => {
    expect(expenseBackingOf({}, [r('b', 'BILL'), r('c', 'CREDIT_NOTE')])).toMatchObject({ proof: false, awaiting: 'NEEDS_RECEIPT' });
    expect(NON_PROOF_KINDS).toEqual(expect.arrayContaining(['BILL', 'CREDIT_NOTE']));
  });
});

describe('billBackingOf (MUT-2029)', () => {
  it('To pay, partly paid and paid, with credits counting as paid', () => {
    expect(billBackingOf({ grossMinor: 100n, paidMinor: 0n }, []).state).toBe('TO_PAY');
    expect(billBackingOf({ grossMinor: 100n, paidMinor: 40n }, []).state).toBe('PARTLY_PAID');
    expect(billBackingOf({ grossMinor: 100n, paidMinor: 60n, creditedMinor: 40n }, []).state).toBe('PAID');
    expect(billBackingOf({ grossMinor: 100n, paidMinor: 0n }, [r('t', 'TAX_INVOICE')])).toEqual({ state: 'TO_PAY', documents: [{ receiptId: 't', kind: 'TAX_INVOICE' }], vatDeductible: true });
  });
});

describe('reviewSuggestionOf (MUT-2029, D3 recommended A)', () => {
  it('a business scan read as a bill or tax invoice is offered as To pay; a personal one never', () => {
    expect(reviewSuggestionOf(true, 'BILL')).toBe('BILL');
    expect(reviewSuggestionOf(true, 'TAX_INVOICE')).toBe(TAX_INVOICE_PROVES_PAYMENT ? null : 'BILL');
    expect(reviewSuggestionOf(true, 'RECEIPT')).toBeNull();
    expect(reviewSuggestionOf(true, 'TAX_INVOICE_RECEIPT')).toBeNull();
    expect(reviewSuggestionOf(true, null)).toBeNull();
    expect(reviewSuggestionOf(false, 'BILL')).toBeNull();
  });
});
