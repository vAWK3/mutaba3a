import { describe, expect, it } from 'vitest';
import type { IssueDocumentRequest } from '../../api/client';
import { asksAboutMoney, fromRecorded, onInvoice } from '../recordedMoney';

/** MUT-2829 (ADR-828): which documents are asked about, and what each answer sends. */
const body: IssueDocumentRequest = {
  docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: 'c1', projectId: 'm1', notes: 'Thanks', pricesIncludeVat: false,
  payment: { method: 'BANK', reference: null, receivedOn: '2026-11-04' }, transfer: null,
  lines: [{ description: 'Design', kind: 'SERVICE', quantity: '2', unitPrice: '500.00' }],
} as IssueDocumentRequest;

describe('asksAboutMoney', () => {
  it('asks for a receipt and an invoice-receipt with a client, and for a payment recorded already', () => {
    expect(asksAboutMoney(body)).toBe(true);
    expect(asksAboutMoney({ ...body, docType: 'RECEIPT' })).toBe(true);
    expect(asksAboutMoney({ ...body, fromEntry: { kind: 'received', id: 'p1' } })).toBe(true);
  });
  it('asks nothing for other types, without a client, or for a document whose money is its own', () => {
    expect(asksAboutMoney({ ...body, docType: 'TAX_INVOICE' })).toBe(false);
    expect(asksAboutMoney({ ...body, customerId: undefined })).toBe(false);
    expect(asksAboutMoney({ ...body, fromDeliveryNote: 'n1' })).toBe(false);
    expect(asksAboutMoney({ ...body, fromRepeat: { scheduleId: 's', date: '2026-11-05' } })).toBe(false);
    expect(asksAboutMoney({ ...body, fromEntry: { kind: 'received', id: 'p1', shareOf: 'd1' } })).toBe(false);
  });
});

describe('onInvoice', () => {
  it('turns an invoice-receipt into the invoice’s receipt for the same total, VAT included', () => {
    const sent = onInvoice(body, { documentId: 'inv' }, '1180.00', 'Payment for Tax invoice 12');
    expect(sent).toMatchObject({ docType: 'RECEIPT', appliesToDocumentId: 'inv', customerId: 'c1', payment: body.payment, notes: 'Thanks', pricesIncludeVat: true });
    expect(sent.lines).toEqual([{ description: 'Payment for Tax invoice 12', kind: 'SERVICE', quantity: '1', unitPrice: '1180.00', pricesIncludeVat: true }]);
    expect(sent).not.toHaveProperty('transfer');
    expect(sent).not.toHaveProperty('projectId');
  });
  it('keeps a receipt’s own lines, and the payment it is issued from', () => {
    const receipt = { ...body, docType: 'RECEIPT' as const, payment: undefined, fromEntry: { kind: 'received' as const, id: 'p1' } };
    const sent = onInvoice(receipt, { documentId: 'inv' }, '1000.00', 'x');
    expect(sent.lines).toEqual(body.lines);
    expect(sent.fromEntry).toEqual({ kind: 'received', id: 'p1' });
    expect(sent).not.toHaveProperty('payment');
  });
});

describe('fromRecorded', () => {
  it('issues from the payment, with the same lines when the totals are equal', () => {
    const sent = fromRecorded(body, { id: 'p1', amount: '1180.00' }, '1180.00');
    expect(sent).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', fromEntry: { kind: 'received', id: 'p1' }, lines: body.lines, pricesIncludeVat: false });
    expect(sent).not.toHaveProperty('payment');
  });
  it('is for the payment’s own amount when it differs', () => {
    expect(fromRecorded(body, { id: 'p1', amount: '900.00' }, '1180.00')).toMatchObject({ pricesIncludeVat: true, lines: [{ description: 'Design', quantity: '1', unitPrice: '900.00', pricesIncludeVat: true }] });
  });
});
