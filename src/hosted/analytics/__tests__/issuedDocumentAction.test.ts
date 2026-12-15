import { beforeEach, describe, expect, it, vi } from 'vitest';

const track = vi.hoisted(() => vi.fn());
vi.mock('../portalAnalytics', () => ({ trackPortal: track }));
import { trackIssuedDocumentAction } from '../issuedDocumentAction';

/** MUT-1590: issued_document_action carries the action, the type, the state and whether it was the main button; nothing else. */
describe('trackIssuedDocumentAction', () => {
  beforeEach(() => track.mockReset());
  it('sends exactly the contract properties', () => {
    trackIssuedDocumentAction('record_payment', { docType: 'TAX_INVOICE_RECEIPT' }, 'PARTLY_PAID', true);
    expect(track).toHaveBeenCalledWith('issued_document_action', { action: 'record_payment', doc_type: 'tax_invoice_receipt', state: 'partly', main: true });
  });
  it('maps both cancelled chips to cancelled and the overdue chip to overdue', () => {
    trackIssuedDocumentAction('print', { docType: 'PAYMENT_REQUEST' }, 'CANCELLED_BY_CREDIT_NOTE', false);
    trackIssuedDocumentAction('download', { docType: 'TAX_INVOICE' }, 'OVERDUE', false);
    expect(track.mock.calls.map((c) => (c[1] as { state: string }).state)).toEqual(['cancelled', 'overdue']);
  });
  it('MUT-1975: convert and cancel_quote on a quote, with the quote states the contract lists', () => {
    trackIssuedDocumentAction('convert', { docType: 'QUOTE' }, 'QUOTE_PARTLY', true);
    trackIssuedDocumentAction('cancel_quote', { docType: 'QUOTE' }, 'QUOTE_OPEN', false);
    trackIssuedDocumentAction('download', { docType: 'QUOTE' }, 'QUOTE_EXPIRED', false);
    trackIssuedDocumentAction('download', { docType: 'QUOTE' }, 'QUOTE_CONVERTED', true);
    trackIssuedDocumentAction('download', { docType: 'QUOTE' }, 'QUOTE_CANCELLED', true);
    expect(track.mock.calls[0]).toEqual(['issued_document_action', { action: 'convert', doc_type: 'quote', state: 'partly_converted', main: true }]);
    expect(track.mock.calls.map((c) => (c[1] as { action: string; state: string }).action + ':' + (c[1] as { state: string }).state)).toEqual(['convert:partly_converted', 'cancel_quote:open', 'download:expired', 'download:converted', 'download:cancelled']);
  });
});
