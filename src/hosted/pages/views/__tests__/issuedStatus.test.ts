import { describe, expect, it } from 'vitest';
import { daysOverdue, deliveryOf, statusOf } from '../issuedStatus';

type Doc = Parameters<typeof statusOf>[0];
const doc = (o: Partial<Doc>): Doc => ({ docType: 'TAX_INVOICE', settlement: 'OPEN', outstanding: '1000.00', gross: '1000.00', dueDate: null, overdue: false, paymentRequest: null, quote: null, ...o });
const TODAY = '2026-12-09';

describe('statusOf (MUT-1589)', () => {
  it('unpaid shows what is owed and when it is due', () => {
    expect(statusOf(doc({ dueDate: '2026-12-20' }), TODAY)).toEqual({ chip: { key: 'UNPAID', tone: 'unpaid', days: null }, owed: { amount: '1000.00', of: null }, due: '2026-12-20' });
  });
  it('partly paid carries "of gross"', () => {
    expect(statusOf(doc({ settlement: 'PARTLY_PAID', outstanding: '400.00' }), TODAY)).toMatchObject({ chip: { key: 'PARTLY_PAID', tone: 'neutral' }, owed: { amount: '400.00', of: '1000.00' } });
  });
  it('overdue counts days from the due date, whether unpaid or partly paid', () => {
    expect(statusOf(doc({ dueDate: '2026-11-27', overdue: true }), TODAY)).toMatchObject({ chip: { key: 'OVERDUE', tone: 'overdue', days: 12 } });
    expect(statusOf(doc({ settlement: 'PARTLY_PAID', outstanding: '10.00', dueDate: '2026-12-08', overdue: true }), TODAY)).toMatchObject({ chip: { key: 'OVERDUE', days: 1 }, owed: { of: '1000.00' } });
  });
  it('paid, receipts and invoice-receipts owe nothing', () => {
    expect(statusOf(doc({ settlement: 'PAID', outstanding: '0.00' }), TODAY)).toEqual({ chip: { key: 'PAID', tone: 'paid', days: null }, owed: null, due: null });
    expect(statusOf(doc({ docType: 'RECEIPT', settlement: 'PAID', outstanding: null }), TODAY).chip.key).toBe('PAID');
  });
  it('a credit note has its own chip and no amount', () => {
    expect(statusOf(doc({ docType: 'CREDIT_NOTE', settlement: null, outstanding: null }), TODAY)).toEqual({ chip: { key: 'CREDIT_NOTE', tone: 'neutral', days: null }, owed: null, due: null });
  });
  it('cancelled by credit note vs a cancelled payment request', () => {
    expect(statusOf(doc({ settlement: 'CANCELLED', outstanding: '0.00' }), TODAY).chip.key).toBe('CANCELLED_BY_CREDIT_NOTE');
    expect(statusOf(doc({ docType: 'PAYMENT_REQUEST', settlement: 'CANCELLED', outstanding: '0.00' }), TODAY).chip.key).toBe('CANCELLED');
  });
  it('daysOverdue is at least one', () => {
    expect(daysOverdue('2026-12-09', '2026-12-09')).toBe(1);
  });
});

describe('deliveryOf (MUT-1589)', () => {
  const d = (state: 'SENT' | 'SHARED' | 'NOT_SENT', at: string | null = null, to: string | null = null) => ({ delivery: { state, at, channel: null, to } });
  it('Sent and Shared always show', () => {
    expect(deliveryOf(d('SENT', '2026-12-09T12:32:00Z', 'a@b.co'), false)).toEqual({ state: 'SENT', at: '2026-12-09T12:32:00Z', to: 'a@b.co' });
    expect(deliveryOf(d('SHARED', '2026-12-09T12:32:00Z'), false)?.state).toBe('SHARED');
  });
  it('Not sent only while MTB3A can send', () => {
    expect(deliveryOf(d('NOT_SENT'), false)).toBeNull();
    expect(deliveryOf(d('NOT_SENT'), true)).toEqual({ state: 'NOT_SENT', at: null, to: null });
  });
});

/** MUT-1975: a quote's state, the same table as the phone's (`issued_status.dart`). A chip only when it needs attention. */
describe('statusOf for a quote (MUT-1975)', () => {
  type Quote = NonNullable<Doc['quote']>;
  const facts = (o: Partial<Quote> = {}): Quote => ({ status: 'OPEN', expired: false, validUntil: '2027-01-13', quoted: '12390.00', converted: '0.00', remaining: '12390.00', conversions: [], cancellation: null, ...o });
  const quote = (o: Partial<Quote> = {}) => doc({ docType: 'QUOTE', settlement: null, outstanding: null, gross: '12390.00', quote: facts(o) });

  it('open: no chip, the plain "Until" date, nothing owed', () => {
    expect(statusOf(quote(), TODAY)).toEqual({ chip: { key: 'QUOTE_OPEN', tone: 'plain', days: null, date: '2027-01-13' }, owed: null, due: null, quote: { remaining: '12390.00', expired: false, validUntil: '2027-01-13' } });
  });
  it('partly converted: neutral, with the whole percent converted; still expired when past its date', () => {
    expect(statusOf(quote({ status: 'PARTLY_CONVERTED', converted: '6195.00', remaining: '6195.00' }), TODAY).chip).toEqual({ key: 'QUOTE_PARTLY', tone: 'neutral', days: null, percent: '50' });
    expect(statusOf(quote({ status: 'PARTLY_CONVERTED', expired: true, converted: '4130.00', remaining: '8260.00' }), TODAY)).toMatchObject({ chip: { key: 'QUOTE_PARTLY', percent: '33' }, quote: { expired: true, remaining: '8260.00' } });
  });
  it('a tiny share still reads at least 1%', () => {
    expect(statusOf(quote({ status: 'PARTLY_CONVERTED', converted: '1.00', remaining: '12389.00' }), TODAY).chip.percent).toBe('1');
  });
  it('converted and cancelled are neutral; expired is a warning', () => {
    expect(statusOf(quote({ status: 'CONVERTED', converted: '12390.00', remaining: '0.00' }), TODAY).chip).toMatchObject({ key: 'QUOTE_CONVERTED', tone: 'neutral' });
    expect(statusOf(quote({ status: 'CANCELLED' }), TODAY).chip).toMatchObject({ key: 'QUOTE_CANCELLED', tone: 'neutral' });
    expect(statusOf(quote({ status: 'EXPIRED', expired: true }), TODAY).chip).toMatchObject({ key: 'QUOTE_EXPIRED', tone: 'warning' });
  });
  it('a quote read before its facts arrive is open', () => {
    expect(statusOf(doc({ docType: 'QUOTE', settlement: null, outstanding: null, quote: null }), TODAY).chip.key).toBe('QUOTE_OPEN');
  });
});
