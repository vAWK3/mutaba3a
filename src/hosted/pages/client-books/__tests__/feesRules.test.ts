import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../api/client';
import { billingRows, chargeBody, chargeFormValid, feeBody, feeFormOf, feeFormValid, feeRefusal, matchCustomers, monthOptions, type FeeForm } from '../feesRules';

/** MUT-1730 (design §17.6, ux F3): the Fees table and drawer's rules, pure. */
const fee = { agreementId: 'a1', amount: '1500.00', currency: 'ILS', cadence: 'BIMONTHLY', startMonth: '2026-11', billingDay: 5, pricingBasis: 'VAT_EXCLUSIVE', nextBillingDate: '2027-01-05' } as const;
const form = (over: Partial<FeeForm> = {}): FeeForm => ({ cadence: 'MONTHLY', amount: '1,200.50', startMonth: '2026-12', billingDay: '1', ...over });

describe('feeFormOf', () => {
  it('opens a client with no fee on None, this month, day 1', () => {
    expect(feeFormOf(null, '2026-12-12')).toEqual({ cadence: 'NONE', amount: '', startMonth: '2026-12', billingDay: '1' });
  });
  it('opens an existing fee as it is', () => {
    expect(feeFormOf(fee, '2026-12-12')).toEqual({ cadence: 'BIMONTHLY', amount: '1500.00', startMonth: '2026-11', billingDay: '5' });
  });
});

describe('feeBody', () => {
  it('None sends the fee as null (it ends)', () => {
    expect(feeBody(form({ cadence: 'NONE' }), 'ILS')).toEqual({ fee: null });
  });
  it('sends the amount as a canonical decimal in the currency, with day as a number', () => {
    expect(feeBody(form(), 'ILS')).toEqual({ fee: { amount: '1200.50', currency: 'ILS', cadence: 'MONTHLY', startMonth: '2026-12', billingDay: 1 } });
  });
  it('is null for an amount that is not one, zero, or a day outside 1–28', () => {
    expect(feeBody(form({ amount: 'abc' }), 'ILS')).toBeNull();
    expect(feeBody(form({ amount: '0' }), 'ILS')).toBeNull();
    expect(feeBody(form({ billingDay: '0' }), 'ILS')).toBeNull();
    expect(feeBody(form({ billingDay: '29' }), 'ILS')).toBeNull();
  });
});

describe('feeFormValid', () => {
  it('needs a link first, whatever the form says', () => {
    expect(feeFormValid(form(), 'ILS', false)).toBe(false);
    expect(feeFormValid(form(), 'ILS', true)).toBe(true);
  });
  it('None is valid when linked (it ends the fee)', () => {
    expect(feeFormValid(form({ cadence: 'NONE', amount: '' }), 'ILS', true)).toBe(true);
  });
});

describe('chargeBody', () => {
  it('sends the label trimmed and the amount canonical, no date (the server says today)', () => {
    expect(chargeBody({ label: '  Annual report ', amount: '300' }, 'ILS')).toEqual({ label: 'Annual report', amount: '300.00', currency: 'ILS' });
  });
  it('is null without a label or a positive amount', () => {
    expect(chargeBody({ label: ' ', amount: '300' }, 'ILS')).toBeNull();
    expect(chargeBody({ label: 'x', amount: '' }, 'ILS')).toBeNull();
    expect(chargeFormValid({ label: 'x', amount: '0' }, 'ILS', true)).toBe(false);
    expect(chargeFormValid({ label: 'x', amount: '10' }, 'ILS', false)).toBe(false);
  });
});

describe('billingRows', () => {
  const client = (profileId: string, name: string, over = {}) => ({ profileId, name, customerId: 'c', fee: null, owed: [], ...over });
  it('keeps the server order and marks the unlinked', () => {
    const rows = billingRows([client('a', 'Alef'), client('b', 'Bet', { customerId: null, owed: null })]);
    expect(rows.map((r) => [r.profileId, r.linked])).toEqual([['a', true], ['b', false]]);
  });
  it('drops zero balances from the owed list; none owed is an empty list, never a total', () => {
    const rows = billingRows([client('a', 'Alef', { owed: [{ currency: 'ILS', balance: '0.00' }, { currency: 'USD', balance: '40.00' }] })]);
    expect(rows[0]!.owed).toEqual([{ currency: 'USD', balance: '40.00' }]);
  });
});

describe('feeRefusal', () => {
  const refusal = (status: number, code: string, reason?: string, extra: object = {}) => new ApiError(status, code as never, code, reason ? { reason, ...extra } : null);
  it('names a missing VAT rate, an unlinked client and a covered start month', () => {
    expect(feeRefusal(refusal(422, 'VALIDATION_FAILED', 'VAT_RATE_MISSING'))).toEqual({ key: 'hosted.fees.errors.vatRateMissing' });
    expect(feeRefusal(refusal(422, 'VALIDATION_FAILED', 'CLIENT_NOT_LINKED'))).toEqual({ key: 'hosted.fees.errors.notLinked' });
    expect(feeRefusal(refusal(422, 'VALIDATION_FAILED', 'START_MONTH_COVERED', { from: '2027-01' }))).toEqual({ key: 'hosted.fees.errors.startCovered', month: '2027-01' });
  });
  it('maps a customer that another client holds, and anything else to failed', () => {
    expect(feeRefusal(refusal(409, 'CONFLICT', 'CUSTOMER_LINKED'))).toEqual({ key: 'hosted.fees.errors.customerLinked' });
    expect(feeRefusal(new Error('x'))).toEqual({ key: 'hosted.fees.errors.failed' });
  });
});

describe('matchCustomers', () => {
  const customers = [
    { id: '1', name: 'Zeitoun Restaurant', taxId: '514000001' },
    { id: '2', name: 'Zeitoun', taxId: null },
    { id: '3', name: 'Other', taxId: '514000001' },
  ];
  it('puts the exact tax-ID and exact-name matches first, then the rest by the typed text', () => {
    expect(matchCustomers(customers as never, '', { name: 'Zeitoun', taxId: '514000001' }).map((c) => c.id)).toEqual(['2', '1', '3']);
  });
  it('filters by what is typed', () => {
    expect(matchCustomers(customers as never, 'rest', null).map((c) => c.id)).toEqual(['1']);
  });
});

describe('monthOptions', () => {
  it('lists the month before, this month and the next eleven', () => {
    const months = monthOptions('2026-12-12');
    expect(months[0]).toBe('2026-11');
    expect(months[1]).toBe('2026-12');
    expect(months).toHaveLength(13);
    expect(months.at(-1)).toBe('2027-11');
  });
});
