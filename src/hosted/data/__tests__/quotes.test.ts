import { describe, expect, it } from 'vitest';
import { addDays, conversionDelta, conversionProps, shareText, deltaPctOf, quoteAgeBucket, quoteIssuable, quoteTargetsOf, quotesOn, shareOf, startLinesOf, validDaysBucket, validUntilError, QUOTE_VALID_DAYS } from '../quotes';
import type { IssuingRules } from '../../api/client';

/** MUT-1975 (ADR-627): the portal's quote rules, pure. */
const rules = (dealers: Array<{ value: string; issues: string[]; quoteTargets: string[] }>) => ({ rules: { dealerTypes: dealers } }) as unknown as IssuingRules;

describe('quotesOn and the rules (MUT-1975)', () => {
  it('quotes show only while /v1/me names the feature', () => {
    expect(quotesOn(['invoicing', 'quotes'])).toBe(true);
    expect(quotesOn(['invoicing'])).toBe(false);
    expect(quotesOn(undefined)).toBe(false);
  });
  it('the targets come from the rules for the business type, never a fixed list', () => {
    const r = rules([
      { value: 'LICENSED', issues: ['TAX_INVOICE', 'QUOTE'], quoteTargets: ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'] },
      { value: 'EXEMPT', issues: ['RECEIPT', 'PAYMENT_REQUEST', 'QUOTE'], quoteTargets: ['PAYMENT_REQUEST', 'RECEIPT'] },
    ]);
    expect(quoteTargetsOf(r, 'LICENSED')).toEqual(['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT']);
    expect(quoteTargetsOf(r, 'EXEMPT')).toEqual(['PAYMENT_REQUEST', 'RECEIPT']);
    expect(quoteTargetsOf(r, 'COMPANY')).toEqual([]);
    expect(quoteTargetsOf(undefined, 'LICENSED')).toEqual([]);
  });
  it('a quote is issuable only where the business type issues one', () => {
    const r = rules([{ value: 'LICENSED', issues: ['TAX_INVOICE', 'QUOTE'], quoteTargets: [] }, { value: 'COMPANY', issues: ['TAX_INVOICE'], quoteTargets: [] }]);
    expect(quoteIssuable(r, 'LICENSED')).toBe(true);
    expect(quoteIssuable(r, 'COMPANY')).toBe(false);
    expect(quoteIssuable(undefined, 'LICENSED')).toBe(false);
  });
});

describe('shareOf (N8)', () => {
  it('All is the exact remainder', () => {
    expect(shareOf({ mode: 'FULL', percent: '', amount: '' })).toEqual({ mode: 'FULL' });
  });
  it('a percent above 0, at most 100, with up to 2 decimals', () => {
    expect(shareOf({ mode: 'PERCENT', percent: '50', amount: '' })).toEqual({ mode: 'PERCENT', percent: '50' });
    expect(shareOf({ mode: 'PERCENT', percent: ' 12.5 ', amount: '' })).toEqual({ mode: 'PERCENT', percent: '12.5' });
    expect(shareOf({ mode: 'PERCENT', percent: '100', amount: '' })).toEqual({ mode: 'PERCENT', percent: '100' });
    for (const bad of ['', '0', '0.00', '100.01', '101', '12.345', '-5', 'abc']) expect(shareOf({ mode: 'PERCENT', percent: bad, amount: '' }), bad).toBeNull();
  });
  it('an amount above 0 in the currency’s digits', () => {
    expect(shareOf({ mode: 'AMOUNT', percent: '', amount: '6000' })).toEqual({ mode: 'AMOUNT', amount: '6000.00' });
    expect(shareOf({ mode: 'AMOUNT', percent: '', amount: '6000.5' })).toEqual({ mode: 'AMOUNT', amount: '6000.50' });
    expect(shareOf({ mode: 'AMOUNT', percent: '', amount: '10.125' }, 3)).toEqual({ mode: 'AMOUNT', amount: '10.125' });
    for (const bad of ['', '0', '0.00', '-1', '1.234', 'x']) expect(shareOf({ mode: 'AMOUNT', percent: '', amount: bad }), bad).toBeNull();
  });
});

describe('dates and buckets', () => {
  it('valid until defaults to 30 days after the date, across months and years', () => {
    expect(QUOTE_VALID_DAYS).toBe(30);
    expect(addDays('2026-12-14', QUOTE_VALID_DAYS)).toBe('2027-01-13');
    expect(addDays('2027-02-27', 2)).toBe('2027-03-01');
  });
  it('valid until may not be before the date or more than 365 days after it', () => {
    expect(validUntilError('2026-12-14', '2026-12-14')).toBe(false);
    expect(validUntilError('2026-12-14', '2026-12-13')).toBe(true);
    expect(validUntilError('2026-12-14', '2027-12-14')).toBe(false);
    expect(validUntilError('2026-12-14', '2027-12-15')).toBe(true);
    expect(validUntilError('2026-12-14', '')).toBe(true);
  });
  it('valid_days buckets', () => {
    expect(validDaysBucket('2026-12-01', '2026-12-10')).toBe('under_15');
    expect(validDaysBucket('2026-12-01', '2026-12-16')).toBe('from_15_to_30');
    expect(validDaysBucket('2026-12-01', '2026-12-31')).toBe('from_15_to_30');
    expect(validDaysBucket('2026-12-01', '2027-01-30')).toBe('from_31_to_60');
    expect(validDaysBucket('2026-12-01', '2027-02-01')).toBe('over_60');
  });
  it('quote_age buckets', () => {
    expect(quoteAgeBucket('2026-12-14', '2026-12-14')).toBe('same_day');
    expect(quoteAgeBucket('2026-12-14', '2026-12-20')).toBe('under_7');
    expect(quoteAgeBucket('2026-12-01', '2026-12-31')).toBe('from_7_to_30');
    expect(quoteAgeBucket('2026-11-01', '2026-12-14')).toBe('over_30');
  });
  it('quote_delta_pct is an integer, rounded and clamped to ±100', () => {
    expect(deltaPctOf('-4.8')).toBe(-5);
    expect(deltaPctOf('0.0')).toBe(0);
    expect(deltaPctOf('12.4')).toBe(12);
    expect(deltaPctOf('250.0')).toBe(100);
    expect(deltaPctOf('-100.0')).toBe(-100);
    expect(deltaPctOf('garbage')).toBe(0);
  });
});

describe('conversionProps (contract 2.161.0)', () => {
  const source = { id: 'q', displayNumber: 'QT-0007', documentDate: '2026-12-10', expired: false, liveConversions: 0, remaining: '12390.00' };
  it('a first conversion as quoted', () => {
    expect(conversionProps(source, 'PERCENT', { covers: '6195.00', remainingAfter: '6195.00', amended: false, deltaPercent: '0.0' }, null, '2026-12-14')).toEqual({
      from_quote: true, quote_share: 'percent', quote_amended: false, quote_outcome: 'as_quoted', quote_delta_pct: 0, quote_remaining_after: 'some', quote_conversion_index: 'first', quote_age: 'under_7', quote_expired: false,
    });
  });
  it('a later, negotiated conversion of an expired quote that leaves nothing; never the note or an amount', () => {
    const props = conversionProps({ ...source, expired: true, liveConversions: 1 }, 'FULL', { covers: '6195.00', remainingAfter: '0.00', amended: true, deltaPercent: '-3.2' }, 'NEGOTIATED', '2026-12-14');
    expect(props).toMatchObject({ quote_share: 'full', quote_amended: true, quote_outcome: 'negotiated', quote_delta_pct: -3, quote_remaining_after: 'none', quote_conversion_index: 'later', quote_expired: true });
    expect(JSON.stringify(props)).not.toMatch(/6195|QT-0007/);
  });
});

describe('startLinesOf', () => {
  it('turns the convert start into editable lines: zero discounts empty, the VAT flags kept', () => {
    expect(
      startLinesOf({
        lines: [
          { description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00', discount: '0.00', pricesIncludeVat: false, vatExempt: false },
          { description: 'Export', kind: 'GOODS', quantity: '2', unitPrice: '100.00', discount: '10.00', pricesIncludeVat: true, vatExempt: true },
        ],
        discount: '0.00',
        pricesIncludeVat: false,
      }),
    ).toEqual([
      { description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00', discount: '', pricesIncludeVat: false },
      { description: 'Export', kind: 'GOODS', quantity: '2', unitPrice: '100.00', discount: '10.00', pricesIncludeVat: true, vatExempt: true },
    ]);
  });
});

describe('the conversions list (MUT-1975)', () => {
  it('a share reads as the percent chosen, 100% for the whole untouched quote, else the amount it covers', () => {
    expect(shareText({ mode: 'PERCENT', percent: '50', covers: '6195.00' }, '12390.00')).toEqual({ percent: '50' });
    expect(shareText({ mode: 'FULL', percent: null, covers: '12390.00' }, '12390.00')).toEqual({ percent: '100' });
    expect(shareText({ mode: 'FULL', percent: null, covers: '6195.00' }, '12390.00')).toEqual({ amount: '6195.00' });
    expect(shareText({ mode: 'AMOUNT', percent: null, covers: '1000.00' }, '12390.00')).toEqual({ amount: '1000.00' });
  });
  it('the change from the share in whole percent, with a real minus; none when it is the same', () => {
    expect(conversionDelta('6195.00', '6000.00')).toBe('−3%');
    expect(conversionDelta('1000.00', '1100.00')).toBe('+10%');
    expect(conversionDelta('1000.00', '1000.00')).toBeNull();
    expect(conversionDelta('1000.00', '1002.00')).toBeNull();
  });
});
