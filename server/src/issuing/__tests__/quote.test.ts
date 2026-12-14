import { describe, expect, it } from 'vitest';
import { CANCELLED_MARK, DOC_TYPE_TITLES, documentNumberLabel, EXPIRED_MARK, QUOTE_NOTICE } from '../labels.js';
import { defaultValidUntil, matchesQuoteState, QUOTE_STATUSES, QUOTE_VALIDITY_DAYS, quoteFacts, validUntilRefusal } from '../quote.js';

/** MUT-1975 (ADR-567): a quote's own facts, derived and never stored (as a payment request's, MUT-662). */
const quote = { grossMinor: 1_239_000n, validUntil: '2027-01-13' };
const cancellation = { number: 2, cancelledAt: new Date('2026-12-20T10:00:00Z'), reason: null };

describe('quoteFacts: the status', () => {
  it('is OPEN on the valid-until day itself', () => {
    const f = quoteFacts(quote, [], null, '2027-01-13');
    expect(f).toMatchObject({ status: 'OPEN', expired: false, validUntil: '2027-01-13', quotedGrossMinor: 1_239_000n, convertedMinor: 0n, remainingMinor: 1_239_000n, conversions: [], cancellation: null });
  });

  it('is EXPIRED from the day after', () => {
    expect(quoteFacts(quote, [], null, '2027-01-14')).toMatchObject({ status: 'EXPIRED', expired: true });
  });

  it('is CANCELLED once a cancellation record stands, expired or not', () => {
    expect(quoteFacts(quote, [], cancellation, '2026-12-20')).toMatchObject({ status: 'CANCELLED', expired: false, cancellation });
    expect(quoteFacts(quote, [], cancellation, '2027-02-01')).toMatchObject({ status: 'CANCELLED', expired: true });
  });

  it('leaves room for conversions: live shares count, returned ones do not, and nothing goes below zero', () => {
    const half = { documentId: 'a', coversMinor: 619_500n, live: true };
    const returned = { documentId: 'b', coversMinor: 619_500n, live: false };
    expect(quoteFacts(quote, [half, returned], null, '2027-02-01')).toMatchObject({ status: 'PARTLY_CONVERTED', expired: true, convertedMinor: 619_500n, remainingMinor: 619_500n });
    expect(quoteFacts(quote, [half, { ...half, documentId: 'c' }], null, '2026-12-20')).toMatchObject({ status: 'CONVERTED', remainingMinor: 0n });
    expect(quoteFacts(quote, [{ ...half, coversMinor: 2_000_000n }], null, '2026-12-20').remainingMinor).toBe(0n);
    expect(quoteFacts(quote, [half], cancellation, '2026-12-20').status).toBe('CANCELLED');
  });

  it('names the five statuses the API answers', () => {
    expect(QUOTE_STATUSES).toEqual(['OPEN', 'PARTLY_CONVERTED', 'CONVERTED', 'EXPIRED', 'CANCELLED']);
  });
});

describe('valid until', () => {
  it('defaults to the quote date + 30 days, across months and years', () => {
    expect(QUOTE_VALIDITY_DAYS).toBe(30);
    expect(defaultValidUntil('2026-12-14')).toBe('2027-01-13');
    expect(defaultValidUntil('2027-02-01')).toBe('2027-03-03');
    expect(defaultValidUntil('2028-02-15')).toBe('2028-03-16');
  });

  it('is refused before the quote date or more than 365 days after it', () => {
    expect(validUntilRefusal('2026-12-14', '2026-12-14')).toBeNull();
    expect(validUntilRefusal('2026-12-14', '2027-12-14')).toBeNull();
    expect(validUntilRefusal('2026-12-14', '2026-12-13')).toBe('VALID_UNTIL_INVALID');
    expect(validUntilRefusal('2026-12-14', '2027-12-15')).toBe('VALID_UNTIL_INVALID');
    expect(validUntilRefusal('2026-12-14', '2026-02-30')).toBe('VALID_UNTIL_INVALID');
  });
});

describe('the quote list filter', () => {
  it('open, expired and cancelled each keep their own', () => {
    const open = quoteFacts(quote, [], null, '2027-01-01');
    const expired = quoteFacts(quote, [], null, '2027-02-01');
    const cancelled = quoteFacts(quote, [], cancellation, '2027-02-01');
    expect([open, expired, cancelled].map((f) => matchesQuoteState(f, 'open'))).toEqual([true, false, false]);
    expect([open, expired, cancelled].map((f) => matchesQuoteState(f, 'expired'))).toEqual([false, true, false]);
    expect([open, expired, cancelled].map((f) => matchesQuoteState(f, 'cancelled'))).toEqual([false, false, true]);
  });
});

describe('labels', () => {
  it('a quote reads QT-0007 in every language; its cancellation CX-0002', () => {
    expect(documentNumberLabel('QUOTE', 7)).toBe('QT-0007');
    expect(documentNumberLabel('QUOTE', 12345)).toBe('QT-12345');
    expect(documentNumberLabel('CANCELLATION', 2)).toBe('CX-0002');
  });

  it('its title, notice and expired mark in he, ar and en', () => {
    expect(DOC_TYPE_TITLES.he.QUOTE).toBe('הצעת מחיר');
    expect(DOC_TYPE_TITLES.ar.QUOTE).toBe('عرض سعر');
    expect(DOC_TYPE_TITLES.en.QUOTE).toBe('Quote');
    expect(QUOTE_NOTICE).toEqual({ he: 'הצעת מחיר · אינה חשבונית מס', ar: 'عرض سعر · ليس فاتورة ضريبية', en: 'Quote · not a tax invoice' });
    expect(EXPIRED_MARK).toEqual({ he: 'פג תוקף', ar: 'منتهي', en: 'Expired' });
    expect(CANCELLED_MARK.he).toBe('בוטל');
  });
});
