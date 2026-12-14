import { describe, expect, it } from 'vitest';
import { todayFor } from '../../agreements/compose.js';
import { ISSUED_DOC_TYPES } from '../../issuing/types.js';
import type { Organization, PaymentRecord, ReceivableRecord } from '../../repositories/ports.js';
import { amountBackingOfPayment, amountBackingOfReceivable, receivableBackingState, rolesOf, type IncomeBackingFacts, type LinkedDocument } from '../amount-backing.js';

const TODAY = '2026-12-14';

function owed(over: Partial<ReceivableRecord> = {}): ReceivableRecord {
  return {
    id: 'r1', organizationId: 'o', customerId: 'c', projectId: null, agreementId: null, origin: 'ADJUSTMENT', originId: null, currency: 'ILS',
    netMinor: 100_00n, vatMinor: 0n, grossMinor: 100_00n, vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, paidMinor: 0n, creditedMinor: 0n,
    dueDate: '2026-12-31', postingDate: '2026-12-01', postedAt: new Date(0), status: 'OPEN', title: 'Logo', createdByUserId: 'u', deletedAt: null,
    notForInvoice: false, number: 'CHG-2026-0001', version: 1, createdAt: new Date(0), writtenOffMinor: 0n, ...over,
  };
}

function received(over: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'p1', organizationId: 'o', customerId: 'c', projectId: null, number: 'PAY-2026-0001', currency: 'ILS', amountMinor: 100_00n, allocatedMinor: 0n,
    receivedOn: '2026-12-02', method: 'CASH', reference: null, receiptNumber: null, notes: null, status: 'POSTED', reversedAt: null, reversalReason: null,
    reversalReasonCode: null, replacesPaymentId: null, requestId: null, createdByUserId: 'u', origin: 'CAPTURE', captureSource: null, notForInvoice: false,
    version: 1, createdAt: new Date(0), updatedAt: new Date(0), ...over,
  };
}

function doc(id: string, docType: string, over: Partial<LinkedDocument> = {}): LinkedDocument {
  return { id, docType, number: Number(id.replace(/\D/g, '')) || 1, receivableId: null, paymentId: null, shareReceivableId: null, originalId: null, paymentLineIds: [], cancelled: false, ...over };
}

function facts(over: Partial<IncomeBackingFacts> = {}): IncomeBackingFacts {
  return { documents: [], paymentsOf: new Map(), receivablesOf: new Map(), dueEntryIds: new Set(), externalEntryIds: new Set(), issuesElsewhere: false, today: TODAY, ...over };
}

const summary = (b: ReturnType<typeof amountBackingOfReceivable>) => ({ state: b.state, overdue: b.overdue, awaiting: b.awaiting, documents: b.documents.map((d) => `${d.docType}:${d.roles.join('+')}`) });

describe('amountBackingOfReceivable (MUT-2027)', () => {
  it('an Owed with no document is To issue when its client wants a document first', () => {
    expect(summary(amountBackingOfReceivable(owed(), facts({ dueEntryIds: new Set(['r1']) })))).toEqual({ state: 'TO_COLLECT', overdue: false, awaiting: 'TO_ISSUE', documents: [] });
  });

  it('an Owed with nothing due yet (documents on payment) waits for nothing', () => {
    expect(amountBackingOfReceivable(owed(), facts()).awaiting).toBeNull();
  });

  it('an Owed not for invoice is Without document', () => {
    expect(amountBackingOfReceivable(owed({ notForInvoice: true }), facts({ dueEntryIds: new Set(['r1']) })).awaiting).toBe('WITHOUT_DOCUMENT');
  });

  it('an Owed taken by its 305 bills it; a 400 against the 305 proves the part paid; settled once all is paid', () => {
    const taken = owed({ origin: 'ISSUED_DOCUMENT', originId: 'd305' });
    const tax = doc('d305', 'TAX_INVOICE', { receivableId: 'r1' });
    expect(summary(amountBackingOfReceivable(taken, facts({ documents: [tax] })))).toEqual({ state: 'TO_COLLECT', overdue: false, awaiting: null, documents: ['TAX_INVOICE:BILLS'] });
    const receipt = doc('d400', 'RECEIPT', { paymentId: 'p1', originalId: 'd305' });
    const part = amountBackingOfReceivable({ ...taken, paidMinor: 40_00n }, facts({ documents: [tax, receipt], paymentsOf: new Map([['r1', ['p1']]]) }));
    expect(summary(part)).toMatchObject({ state: 'PARTLY_COLLECTED', documents: ['TAX_INVOICE:BILLS', 'RECEIPT:PROVES_PAYMENT'] });
    expect(amountBackingOfReceivable({ ...taken, paidMinor: 100_00n, status: 'SETTLED' }, facts({ documents: [tax, receipt] })).state).toBe('COLLECTED');
  });

  it('an Owed linked to a payment request is billed (no tax event) and To collect', () => {
    const request = doc('d300', 'PAYMENT_REQUEST', { receivableId: 'r1' });
    expect(summary(amountBackingOfReceivable(owed(), facts({ documents: [request], dueEntryIds: new Set(['r1']) })))).toEqual({ state: 'TO_COLLECT', overdue: false, awaiting: null, documents: ['PAYMENT_REQUEST:BILLS'] });
  });

  it('a cancelled payment request backs nothing', () => {
    const request = doc('d300', 'PAYMENT_REQUEST', { receivableId: 'r1', cancelled: true });
    expect(amountBackingOfReceivable(owed(), facts({ documents: [request], dueEntryIds: new Set(['r1']) })).awaiting).toBe('TO_ISSUE');
  });

  it('a credit note credits it, and CREDITED once the credits cover the gross', () => {
    const tax = doc('d305', 'TAX_INVOICE', { receivableId: 'r1' });
    const note = doc('d330', 'CREDIT_NOTE', { originalId: 'd305' });
    const partly = amountBackingOfReceivable(owed({ creditedMinor: 30_00n }), facts({ documents: [tax, note] }));
    expect(summary(partly)).toMatchObject({ state: 'TO_COLLECT', documents: ['TAX_INVOICE:BILLS', 'CREDIT_NOTE:CREDITS'] });
    expect(amountBackingOfReceivable(owed({ creditedMinor: 100_00n, status: 'SETTLED' }), facts({ documents: [tax, note] })).state).toBe('CREDITED');
  });

  it('written off: WRITTEN_OFF once the rest is written off', () => {
    expect(receivableBackingState(owed({ paidMinor: 60_00n, writtenOffMinor: 40_00n }))).toBe('WRITTEN_OFF');
    expect(receivableBackingState(owed({ paidMinor: 60_00n, creditedMinor: 40_00n }))).toBe('COLLECTED');
  });

  it('an invoice issued elsewhere: ISSUED_ELSEWHERE, attached or because the business issues elsewhere', () => {
    expect(amountBackingOfReceivable(owed(), facts({ externalEntryIds: new Set(['r1']) })).awaiting).toBe('ISSUED_ELSEWHERE');
    expect(amountBackingOfReceivable(owed(), facts({ issuesElsewhere: true })).awaiting).toBe('ISSUED_ELSEWHERE');
  });

  it('an Owed paid by a Received with a 320: billed and proved by it', () => {
    const ir = doc('d320', 'TAX_INVOICE_RECEIPT', { paymentId: 'p1' });
    const b = amountBackingOfReceivable(owed({ paidMinor: 100_00n, status: 'SETTLED' }), facts({ documents: [ir], paymentsOf: new Map([['r1', ['p1']]]) }));
    expect(summary(b)).toMatchObject({ state: 'COLLECTED', awaiting: null, documents: ['TAX_INVOICE_RECEIPT:BILLS+PROVES_PAYMENT'] });
  });

  it("a lump sum's share document belongs to its own Owed only", () => {
    const share = doc('d320', 'TAX_INVOICE_RECEIPT', { paymentId: 'p1', shareReceivableId: 'r2' });
    const b = amountBackingOfReceivable(owed({ paidMinor: 50_00n }), facts({ documents: [share], paymentsOf: new Map([['r1', ['p1']]]) }));
    expect(b.documents).toEqual([]);
  });

  it('overdue follows the profile day, on both sides of midnight Asia/Jerusalem', () => {
    const org = { timezone: 'Asia/Jerusalem' } as Organization;
    const late = owed({ dueDate: '2026-12-14' });
    // 21:59Z on the 14th is 23:59 in Jerusalem: due today, not late. 22:01Z is 00:01 on the 15th: late.
    expect(amountBackingOfReceivable(late, facts({ today: todayFor(org, new Date('2026-12-14T21:59:00Z')) })).overdue).toBe(false);
    expect(amountBackingOfReceivable(late, facts({ today: todayFor(org, new Date('2026-12-14T22:01:00Z')) })).overdue).toBe(true);
    expect(amountBackingOfReceivable({ ...late, paidMinor: 100_00n, status: 'SETTLED' }, facts({ today: '2026-12-20' })).overdue).toBe(false);
  });

  it('multi-currency: the backing never converts; each row keeps its own currency', () => {
    const usd = owed({ currency: 'USD', grossMinor: 4250_00n, paidMinor: 1000_00n });
    expect(amountBackingOfReceivable(usd, facts()).state).toBe('PARTLY_COLLECTED');
    expect(Object.keys(amountBackingOfReceivable(usd, facts()))).not.toContain('currency');
  });

  it.skipIf(!(ISSUED_DOC_TYPES as readonly string[]).includes('QUOTE'))('a quote never bills an amount and never makes it To collect (MUT-1975)', () => {
    const quote = doc('dq', 'QUOTE', { receivableId: 'r1' });
    expect(amountBackingOfReceivable(owed(), facts({ documents: [quote] })).documents).toEqual([]);
  });

  it('a type with no role (a quote) is never a backing document', () => {
    expect(rolesOf('QUOTE')).toEqual([]);
    expect(amountBackingOfReceivable(owed(), facts({ documents: [doc('dq', 'QUOTE', { receivableId: 'r1' })] })).documents).toEqual([]);
  });
});

describe('amountBackingOfPayment (MUT-2027)', () => {
  it('a Received with a 320: proved and billed, nothing awaited', () => {
    const b = amountBackingOfPayment(received(), facts({ documents: [doc('d320', 'TAX_INVOICE_RECEIPT', { paymentId: 'p1' })] }));
    expect(summary(b)).toEqual({ state: 'COLLECTED', overdue: false, awaiting: null, documents: ['TAX_INVOICE_RECEIPT:BILLS+PROVES_PAYMENT'] });
  });

  it('a Received with a 400 against a 305: the receipt proves it, the 305 bills it', () => {
    const docs = [doc('d305', 'TAX_INVOICE', { receivableId: 'r1' }), doc('d400', 'RECEIPT', { paymentId: 'p1', originalId: 'd305' })];
    expect(summary(amountBackingOfPayment(received(), facts({ documents: docs })))).toMatchObject({ documents: ['TAX_INVOICE:BILLS', 'RECEIPT:PROVES_PAYMENT'], awaiting: null });
  });

  it('a Received on a later payment line of a receipt is proved by it (MUT-1481)', () => {
    expect(amountBackingOfPayment(received({ id: 'p2' }), facts({ documents: [doc('d400', 'RECEIPT', { paymentId: 'p1', paymentLineIds: ['p2'] })] })).awaiting).toBeNull();
  });

  it("a Received paying an Owed's 305 with no receipt yet names the 305 and is To issue", () => {
    const b = amountBackingOfPayment(received(), facts({ documents: [doc('d305', 'TAX_INVOICE', { receivableId: 'r1' })], receivablesOf: new Map([['p1', ['r1']]]), dueEntryIds: new Set(['p1']) }));
    expect(summary(b)).toMatchObject({ awaiting: 'TO_ISSUE', documents: ['TAX_INVOICE:BILLS'] });
  });

  it('not for invoice: Without document; reversed: REVERSED', () => {
    expect(amountBackingOfPayment(received({ notForInvoice: true }), facts()).awaiting).toBe('WITHOUT_DOCUMENT');
    expect(amountBackingOfPayment(received({ status: 'REVERSED' }), facts()).state).toBe('REVERSED');
  });
});
