import { describe, expect, it } from 'vitest';
import { mainActionOf, menuOf, type ActionContext } from '../issuedActions';

type Doc = Parameters<typeof mainActionOf>[0];
const doc = (o: Partial<Doc> = {}): Doc => ({ docType: 'TAX_INVOICE', settlement: 'OPEN', outstanding: '1000.00', delivery: { state: 'SHARED', at: null, channel: null, to: null }, paymentRequest: null, quote: null, ...o }) as Doc;
const ctx = (o: Partial<ActionContext> = {}): ActionContext => ({ canIssue: true, canSend: false, online: true, canRecordPayment: true, canCredit: true, canConvert: true, ...o });
const NOT_SENT = { state: 'NOT_SENT' as const, at: null, channel: null, to: null };

/** MUT-1590, ux.md §5: one case per row of the main-button rule, first match wins. */
describe('mainActionOf', () => {
  it('1 an accountant gets Download', () => {
    expect(mainActionOf(doc(), ctx({ canIssue: false }))).toBe('download');
  });
  it('3 a cancelled document gets Download, even unsent', () => {
    expect(mainActionOf(doc({ settlement: 'CANCELLED', outstanding: '0.00', delivery: NOT_SENT }), ctx({ canSend: true }))).toBe('download');
  });
  it('4 not sent with Send available gets Send, even while owed', () => {
    expect(mainActionOf(doc({ delivery: NOT_SENT }), ctx({ canSend: true }))).toBe('send');
  });
  it('4 (off) Send unavailable: not sent still falls to the next rule', () => {
    expect(mainActionOf(doc({ delivery: NOT_SENT }), ctx())).toBe('record_payment');
  });
  it('6 owed gets Record payment, partly paid too', () => {
    expect(mainActionOf(doc(), ctx())).toBe('record_payment');
    expect(mainActionOf(doc({ settlement: 'PARTLY_PAID', outstanding: '10.00' }), ctx())).toBe('record_payment');
  });
  it('6 (off) no Owed, or a profile that issues elsewhere: Record payment is not offered', () => {
    expect(mainActionOf(doc(), ctx({ canRecordPayment: false }))).toBe('download');
    expect(menuOf(doc(), ctx({ canRecordPayment: false }))).not.toContain('record_payment');
  });
  it('7 nothing owed gets Download: paid, receipt, invoice-receipt, credit note', () => {
    expect(mainActionOf(doc({ settlement: 'PAID', outstanding: '0.00' }), ctx())).toBe('download');
    expect(mainActionOf(doc({ docType: 'RECEIPT', settlement: 'PAID', outstanding: null }), ctx())).toBe('download');
    expect(mainActionOf(doc({ docType: 'CREDIT_NOTE', settlement: null, outstanding: null }), ctx())).toBe('download');
  });
});

describe('menuOf', () => {
  it('an owner of an unpaid tax invoice: in order, without the main action', () => {
    expect(menuOf(doc(), ctx())).toEqual(['view_pdf', 'download', 'print', 'similar', 'credit_note']);
  });
  it('a paid invoice leads with nothing owed and keeps Download out when it is the main', () => {
    expect(menuOf(doc({ settlement: 'PAID', outstanding: '0.00' }), ctx())).toEqual(['view_pdf', 'print', 'similar', 'credit_note']);
  });
  it('with Send on: Send is main while unsent, and Record payment moves into the menu', () => {
    expect(menuOf(doc({ delivery: NOT_SENT }), ctx({ canSend: true }))).toEqual(['record_payment', 'view_pdf', 'download', 'print', 'similar', 'credit_note']);
    expect(menuOf(doc(), ctx({ canSend: true }))).toEqual(['send_again', 'view_pdf', 'download', 'print', 'similar', 'credit_note']);
  });
  it('a payment request: Cancel is last, only while it is neither cancelled nor paid', () => {
    const request = doc({ docType: 'PAYMENT_REQUEST', paymentRequest: { status: 'UNPAID' } as Doc['paymentRequest'] });
    expect(menuOf(request, ctx({ canCredit: false })).at(-1)).toBe('cancel_request');
    expect(menuOf(doc({ docType: 'PAYMENT_REQUEST', settlement: 'CANCELLED', outstanding: '0.00', paymentRequest: { status: 'CANCELLED' } as Doc['paymentRequest'] }), ctx({ canCredit: false }))).toEqual(['view_pdf', 'print', 'similar']);
  });
  it('a credit note has no Issue a similar document', () => {
    expect(menuOf(doc({ docType: 'CREDIT_NOTE', settlement: null, outstanding: null }), ctx({ canCredit: false }))).toEqual(['view_pdf', 'print']);
  });
  it('an accountant gets View the PDF, and Download as the main button', () => {
    expect(menuOf(doc(), ctx({ canIssue: false }))).toEqual(['view_pdf']);
  });
});

/** MUT-1975: a quote's main button and menu; the phone mirrors the same cases. */
describe('a quote (MUT-1975)', () => {
  type Quote = NonNullable<Doc['quote']>;
  const quote = (status: Quote['status'], remaining = status === 'CONVERTED' ? '0.00' : '1000.00', delivery = { state: 'SHARED' as const, at: null, channel: null, to: null }) =>
    doc({ docType: 'QUOTE', settlement: null, outstanding: null, delivery, quote: { status, expired: status === 'EXPIRED', validUntil: '2027-01-13', quoted: '1000.00', converted: '0.00', remaining, conversions: [], cancellation: null } });
  it('while something remains the main button is Convert, open, partly converted or expired', () => {
    for (const status of ['OPEN', 'PARTLY_CONVERTED', 'EXPIRED'] as const) expect(mainActionOf(quote(status), ctx()), status).toBe('convert');
  });
  it('Send comes first while it is not sent', () => {
    expect(mainActionOf(quote('OPEN', '1000.00', NOT_SENT), ctx({ canSend: true }))).toBe('send');
    expect(menuOf(quote('OPEN', '1000.00', NOT_SENT), ctx({ canSend: true }))).toEqual(['convert', 'view_pdf', 'download', 'print', 'similar', 'cancel_quote']);
  });
  it('the menu: the PDF, Download, Print, Similar and Cancel quote last; no payment or credit note', () => {
    expect(menuOf(quote('OPEN'), ctx())).toEqual(['view_pdf', 'download', 'print', 'similar', 'cancel_quote']);
  });
  it('converted: Download is the main, nothing converts or cancels', () => {
    expect(mainActionOf(quote('CONVERTED'), ctx())).toBe('download');
    expect(menuOf(quote('CONVERTED'), ctx())).toEqual(['view_pdf', 'print', 'similar']);
  });
  it('cancelled: no Convert and no Cancel', () => {
    expect(mainActionOf(quote('CANCELLED'), ctx())).toBe('download');
    expect(menuOf(quote('CANCELLED'), ctx())).toEqual(['view_pdf', 'print', 'similar']);
  });
  it('a profile that may not convert here (issues elsewhere) keeps Cancel but has no Convert', () => {
    expect(mainActionOf(quote('OPEN'), ctx({ canConvert: false }))).toBe('download');
    expect(menuOf(quote('OPEN'), ctx({ canConvert: false }))).toEqual(['view_pdf', 'print', 'similar', 'cancel_quote']);
  });
  it('an accountant gets View and Download only', () => {
    expect(mainActionOf(quote('OPEN'), ctx({ canIssue: false, canConvert: false }))).toBe('download');
    expect(menuOf(quote('OPEN'), ctx({ canIssue: false, canConvert: false }))).toEqual(['view_pdf']);
  });
});
