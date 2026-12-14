import { describe, expect, it } from 'vitest';
import { CANCELLED_MARK, DOC_TYPE_TITLES, documentNumberLabel, EXPIRED_MARK, QUOTE_NOTICE } from '../labels.js';
import { amendmentOf, convertRefusal, convertStartOf, defaultValidUntil, matchesQuoteState, parsePercent, QUOTE_STATUSES, QUOTE_VALIDITY_DAYS, quoteFacts, shareOf, validUntilRefusal, type ConvertLine } from '../quote.js';

/** MUT-1975 (ADR-568): a quote's own facts, derived and never stored (as a payment request's, MUT-662). */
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

// ---- The convert slice (Basel's N1–N8, 2026-12-14) ----


describe('shareOf (N3, N8)', () => {
  const gross = 1_239_000n;
  it('FULL is the remainder; PERCENT of the quoted gross, half up to the agora; AMOUNT as typed', () => {
    expect(shareOf({ mode: 'FULL' }, gross, gross)).toEqual({ coversMinor: gross, percentBasisPoints: null });
    expect(shareOf({ mode: 'PERCENT', percent: '50' }, gross, gross)).toEqual({ coversMinor: 619_500n, percentBasisPoints: 5000 });
    expect(shareOf({ mode: 'PERCENT', percent: '12.5' }, 100_001n, 100_001n)).toEqual({ coversMinor: 12_500n, percentBasisPoints: 1250 }); // 12,500.125 → 12,500
    expect(shareOf({ mode: 'PERCENT', percent: '12.5' }, 100_005n, 100_005n)).toEqual({ coversMinor: 12_501n, percentBasisPoints: 1250 }); // 12,500.625 → 12,501
    expect(shareOf({ mode: 'AMOUNT', amountMinor: 600_000n }, gross, gross)).toEqual({ coversMinor: 600_000n, percentBasisPoints: null });
  });

  it('more than remains is SHARE_EXCEEDS_REMAINING with the remainder', () => {
    expect(shareOf({ mode: 'PERCENT', percent: '60' }, gross, 619_500n)).toEqual({ refused: 'SHARE_EXCEEDS_REMAINING', remainingMinor: 619_500n });
    expect(shareOf({ mode: 'AMOUNT', amountMinor: 619_501n }, gross, 619_500n)).toEqual({ refused: 'SHARE_EXCEEDS_REMAINING', remainingMinor: 619_500n });
  });

  it('0%, over 100%, three decimals and an amount at or below zero are SHARE_INVALID', () => {
    for (const percent of ['0', '100.01', '12.345', '-5', 'abc', '']) expect(shareOf({ mode: 'PERCENT', percent }, gross, gross), percent).toEqual({ refused: 'SHARE_INVALID' });
    expect(shareOf({ mode: 'AMOUNT', amountMinor: 0n }, gross, gross)).toEqual({ refused: 'SHARE_INVALID' });
    expect(parsePercent('100')).toBe(10_000);
    expect(parsePercent('0.01')).toBe(1);
  });

  it('after 33.33% three times, FULL takes the exact remainder', () => {
    let remaining = gross;
    for (let i = 0; i < 3; i += 1) {
      const s = shareOf({ mode: 'PERCENT', percent: '33.33' }, gross, remaining);
      if ('refused' in s) throw new Error('refused');
      remaining -= s.coversMinor;
    }
    expect(shareOf({ mode: 'FULL' }, gross, remaining)).toEqual({ coversMinor: remaining, percentBasisPoints: null });
    expect(remaining).toBe(1_239_000n - 3n * 412_959n);
  });
});

describe('convertStartOf (N1, N2)', () => {
  const quoteLines = [
    { index: 0, description: 'Website', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 400_000n, discountMinor: 0n, netMinor: 400_000n, pricesIncludeVat: false, vatRateBasisPoints: 1800, vatMinor: 72_000n },
    { index: 1, description: 'Domain fee', kind: 'GOODS', quantityMilli: 1_000n, unitPriceMinor: 50_000n, discountMinor: 0n, netMinor: 50_000n, pricesIncludeVat: false, vatRateBasisPoints: 0, vatMinor: 0n },
  ];
  const quote = { number: 7, language: 'ar', grossMinor: 522_000n, discountMinor: 0n, pricesIncludeVat: false, vatRateBasisPoints: 1800, lines: quoteLines };

  it('FULL on an untouched quote starts from the quote’s own lines, discount and VAT setting', () => {
    const start = convertStartOf(quote, { mode: 'FULL', coversMinor: 522_000n, untouched: true });
    expect(start.pricesIncludeVat).toBe(false);
    expect(start.discountMinor).toBe(0n);
    expect(start.lines).toEqual([
      { description: 'Website', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 400_000n, discountMinor: 0n, pricesIncludeVat: false, vatExempt: false },
      { description: 'Domain fee', kind: 'GOODS', quantityMilli: 1_000n, unitPriceMinor: 50_000n, discountMinor: 0n, pricesIncludeVat: false, vatExempt: true },
    ]);
  });

  it('a percent share is one VAT-included line per VAT treatment, in proportion, adding up to the share exactly', () => {
    const start = convertStartOf(quote, { mode: 'PERCENT', percentBasisPoints: 5000, coversMinor: 261_000n, untouched: true });
    expect(start.lines.map((l) => l.description)).toEqual(['50% من عرض السعر QT-0007', '50% من عرض السعر QT-0007']);
    expect(start.lines.map((l) => [l.unitPriceMinor, l.pricesIncludeVat, l.vatExempt])).toEqual([[236_000n, true, false], [25_000n, true, true]]);
    expect(start.lines.reduce((s, l) => s + l.unitPriceMinor, 0n)).toBe(261_000n);
  });

  it('the rest after an earlier share is one "remaining balance" line; an amount share names the quote', () => {
    const onlyTaxable = { ...quote, language: 'en', grossMinor: 472_000n, lines: [quoteLines[0]!] };
    expect(convertStartOf(onlyTaxable, { mode: 'FULL', coversMinor: 236_000n, untouched: false }).lines).toEqual([{ description: 'Remaining balance of quote QT-0007', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 236_000n, discountMinor: 0n, pricesIncludeVat: true, vatExempt: false }]);
    expect(convertStartOf({ ...onlyTaxable, language: 'he' }, { mode: 'AMOUNT', coversMinor: 100_000n, untouched: true }).lines[0]!.description).toBe('חלק מהצעת מחיר QT-0007');
  });
});

describe('amendmentOf', () => {
  const line: ConvertLine = { description: 'Website', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 400_000n, discountMinor: 0n, pricesIncludeVat: false, vatExempt: false };
  const start = { lines: [line], discountMinor: 0n, pricesIncludeVat: false };
  it('identical to the start: not amended', () => {
    expect(amendmentOf(start, start, 472_000n, 472_000n)).toEqual({ amended: false, deltaPercent: '0.0' });
  });
  it('a price, quantity, line discount, VAT flag, added or removed line, or document discount: amended', () => {
    for (const changed of [{ unitPriceMinor: 380_000n }, { quantityMilli: 2_000n }, { discountMinor: 1n }, { vatExempt: true }, { pricesIncludeVat: true }, { description: 'Web site' }]) {
      expect(amendmentOf(start, { ...start, lines: [{ ...line, ...changed }] }, 472_000n, 472_000n).amended, JSON.stringify(changed, (_, v) => (typeof v === 'bigint' ? String(v) : v))).toBe(true);
    }
    expect(amendmentOf(start, { ...start, lines: [line, line] }, 472_000n, 944_000n).amended).toBe(true);
    expect(amendmentOf(start, { ...start, lines: [] }, 472_000n, 0n).amended).toBe(true);
    expect(amendmentOf(start, { ...start, discountMinor: 10_000n }, 472_000n, 460_200n).amended).toBe(true);
  });
  it('deltaPercent is (issued − covers) / covers, to one decimal, lower and higher', () => {
    expect(amendmentOf(start, start, 472_000n, 448_400n).deltaPercent).toBe('-5.0');
    expect(amendmentOf(start, start, 300_000n, 310_000n).deltaPercent).toBe('3.3');
    expect(amendmentOf(start, start, 300_000n, 299_850n).deltaPercent).toBe('-0.1');
  });
});

describe('convertRefusal', () => {
  const base = { status: 'OPEN' as const, remainingMinor: 10n };
  it('cancelled, fully converted, a target outside the dealer’s; an expired quote converts (D-B4)', () => {
    expect(convertRefusal({ ...base, status: 'CANCELLED' }, 'TAX_INVOICE', ['TAX_INVOICE'])).toBe('QUOTE_CANCELLED');
    expect(convertRefusal({ status: 'CONVERTED', remainingMinor: 0n }, 'TAX_INVOICE', ['TAX_INVOICE'])).toBe('QUOTE_FULLY_CONVERTED');
    expect(convertRefusal(base, 'TAX_INVOICE', ['PAYMENT_REQUEST', 'RECEIPT'])).toBe('QUOTE_TARGET_NOT_ALLOWED');
    expect(convertRefusal(base, 'CREDIT_NOTE', ['TAX_INVOICE'])).toBe('QUOTE_TARGET_NOT_ALLOWED');
    expect(convertRefusal({ ...base, status: 'EXPIRED' }, 'TAX_INVOICE', ['TAX_INVOICE'])).toBeNull();
    expect(convertRefusal({ ...base, status: 'PARTLY_CONVERTED' }, 'RECEIPT', ['PAYMENT_REQUEST', 'RECEIPT'])).toBeNull();
  });
});
