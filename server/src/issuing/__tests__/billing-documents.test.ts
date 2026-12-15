import { describe, expect, it } from 'vitest';
import { BILL_DOC_TYPES, MONEY_DOC_TYPES, owedPaidBy, paidByOf, standsForAmount, type MoneyDocument } from '../billing-documents.js';

/** MUT-2069: the one rule of which documents stand for an amount, and what paid each bill. */
const facts = (over: Partial<Parameters<typeof standsForAmount>[1]> = {}) => ({ cancelled: false, originalType: null, paysBilledOwed: false, ...over });
const money = (over: Partial<MoneyDocument> & Pick<MoneyDocument, 'id'>): MoneyDocument => ({ docType: 'RECEIPT', number: 1, documentDate: '2026-11-05', issuedAt: new Date('2026-11-05T10:00:00Z'), originalId: null, shareReceivableId: null, paymentIds: [], ...over });

describe('standsForAmount (MUT-2069)', () => {
  it('derives its type lists from the MUT-2027 roles', () => {
    expect([...BILL_DOC_TYPES].sort()).toEqual(['PAYMENT_REQUEST', 'TAX_INVOICE']);
    expect([...MONEY_DOC_TYPES].sort()).toEqual(['RECEIPT', 'TAX_INVOICE_RECEIPT']);
  });

  it.each([
    ['TAX_INVOICE', facts(), true],
    ['PAYMENT_REQUEST', facts(), true],
    ['PAYMENT_REQUEST', facts({ cancelled: true }), false],
    ['TAX_INVOICE_RECEIPT', facts(), true],
    ['TAX_INVOICE_RECEIPT', facts({ originalType: 'PAYMENT_REQUEST' }), false],
    ['RECEIPT', facts(), true],
    ['RECEIPT', facts({ originalType: 'TAX_INVOICE' }), false],
    ['RECEIPT', facts({ originalType: 'PAYMENT_REQUEST' }), false],
    ['RECEIPT', facts({ paysBilledOwed: true }), false],
    ['TAX_INVOICE_RECEIPT', facts({ paysBilledOwed: true }), false],
    ['CREDIT_NOTE', facts(), false],
    ['QUOTE', facts(), false],
  ] as const)('%s %j → %s', (docType, f, expected) => {
    expect(standsForAmount(docType, f)).toBe(expected);
  });
});

describe('paidByOf and owedPaidBy (MUT-2069)', () => {
  const owedOfPayment = new Map([
    ['lump', ['owed-1', 'owed-2']],
    ['p1', ['owed-1']],
  ]);

  it('a lump sum pays every Owed it is allocated to; a per-entry document only its share', () => {
    expect(owedPaidBy({ shareReceivableId: null, paymentIds: ['lump'] }, owedOfPayment)).toEqual(['owed-1', 'owed-2']);
    expect(owedPaidBy({ shareReceivableId: 'owed-2', paymentIds: ['lump'] }, owedOfPayment)).toEqual(['owed-2']);
  });

  it('referring and paying documents, oldest first by date, issue time, id; never itself; [] for a money document', () => {
    const later = money({ id: 'b', number: 2, documentDate: '2026-11-07', paymentIds: ['p1'] });
    const sameDayLaterIssue = money({ id: 'a', number: 3, issuedAt: new Date('2026-11-05T12:00:00Z'), originalId: 'inv' });
    const first = money({ id: 'c', docType: 'TAX_INVOICE_RECEIPT', number: 4, originalId: 'inv' });
    const share = money({ id: 'd', number: 5, shareReceivableId: 'owed-2', paymentIds: ['lump'] });
    const candidates = [later, sameDayLaterIssue, first, share];
    expect(paidByOf({ id: 'inv', docType: 'TAX_INVOICE', receivableId: 'owed-1' }, candidates, owedOfPayment).map((p) => p.id)).toEqual(['c', 'a', 'b']);
    expect(paidByOf({ id: 'inv2', docType: 'TAX_INVOICE', receivableId: 'owed-2' }, candidates, owedOfPayment).map((p) => p.id)).toEqual(['d']);
    expect(paidByOf({ id: 'c', docType: 'TAX_INVOICE_RECEIPT', receivableId: 'owed-1' }, candidates, owedOfPayment)).toEqual([]);
  });
});
