import { describe, expect, it } from 'vitest';
import { currencyControlShown, currencyKind, currencyLockOf, currencyOptionLabel, entryCurrencyRefused, issuingCurrenciesOf, offeredCurrency, priceDecimalsOf, priceTooPrecise } from '../documentCurrency';
import type { IssuingRules } from '../../api/client';

/** MUT-1955 (pick B+C): the rules behind the issue drawer's currency pill and offer. */
describe('documentCurrency (MUT-1955)', () => {
  it('locks the currency of an entry, an original, an earlier document and a quote; a similar document stays free', () => {
    expect(currencyLockOf({ fromEntry: { kind: 'received' } }, 'RECEIPT')).toBe('income');
    expect(currencyLockOf({ fromEntry: { kind: 'bundle' } }, 'RECEIPT')).toBe('income');
    expect(currencyLockOf({ fromEntry: { kind: 'owed' } }, 'TAX_INVOICE')).toBe('owed');
    expect(currencyLockOf({ originalId: 'o1' }, 'CREDIT_NOTE')).toBe('original');
    expect(currencyLockOf({ appliesToDocumentId: 'd1' }, 'RECEIPT')).toBe('original');
    expect(currencyLockOf({ quote: { id: 'q1' } }, 'TAX_INVOICE')).toBe('quote');
    expect(currencyLockOf({}, 'TAX_INVOICE')).toBeNull();
    // A credit-note start whose type was changed issues no credit note, so nothing holds its currency.
    expect(currencyLockOf({ originalId: 'o1' }, 'TAX_INVOICE')).toBeNull();
  });

  it('shows the control on money documents while more than ILS is issuable; never on a delivery note', () => {
    expect(currencyControlShown('TAX_INVOICE', ['ILS', 'USD'])).toBe(true);
    expect(currencyControlShown('QUOTE', ['ILS', 'USD'])).toBe(true);
    expect(currencyControlShown('DELIVERY_NOTE', ['ILS', 'USD'])).toBe(false);
    expect(currencyControlShown('TAX_INVOICE', ['ILS'])).toBe(false);
  });

  it('reads the issuable list, ILS alone without rules', () => {
    expect(issuingCurrenciesOf(undefined)).toEqual(['ILS']);
    expect(issuingCurrenciesOf({ rules: { currency: { issuing: ['ILS', 'EUR'] } } } as unknown as IssuingRules)).toEqual(['ILS', 'EUR']);
  });

  it('offers the client’s last currency only when it is issuable, different, unlocked and not yet chosen', () => {
    const base = { lastCurrency: 'USD', current: 'ILS', issuing: ['ILS', 'USD'], locked: false, chosen: false };
    expect(offeredCurrency(base)).toBe('USD');
    expect(offeredCurrency({ ...base, lastCurrency: null })).toBeNull();
    expect(offeredCurrency({ ...base, current: 'USD' })).toBeNull();
    expect(offeredCurrency({ ...base, issuing: ['ILS'] })).toBeNull();
    expect(offeredCurrency({ ...base, locked: true })).toBeNull();
    expect(offeredCurrency({ ...base, chosen: true })).toBeNull();
    expect(offeredCurrency({ ...base, lastCurrency: 'ILS', current: 'USD' })).toBe('ILS');
  });

  it('names kinds and labels, and spots the entry-currency refusal', () => {
    expect(currencyKind('ILS')).toBe('base');
    expect(currencyKind('JOD')).toBe('foreign');
    expect(currencyOptionLabel('USD')).toBe('USD $');
    expect(currencyOptionLabel('JOD')).toBe('JOD');
    expect(entryCurrencyRefused({ reason: 'ENTRY_MISMATCH', mismatch: 'currency' })).toBe(true);
    expect(entryCurrencyRefused({ reason: 'ENTRY_MISMATCH', mismatch: 'amount' })).toBe(false);
    expect(entryCurrencyRefused(null)).toBe(false);
  });
});

describe('price decimals (MUT-1955 follow-up)', () => {
  it('JOD holds three decimals, the rest two', () => {
    expect(priceDecimalsOf('JOD')).toBe(3);
    expect(priceDecimalsOf('USD')).toBe(2);
    expect(priceDecimalsOf('ILS')).toBe(2);
  });
  it('flags a number with more decimals than the currency holds; never a plain or short number', () => {
    expect(priceTooPrecise('1.234', 'USD')).toBe(true);
    expect(priceTooPrecise('1.234', 'ILS')).toBe(true);
    expect(priceTooPrecise('1.234', 'JOD')).toBe(false);
    expect(priceTooPrecise('1.23', 'USD')).toBe(false);
    expect(priceTooPrecise('300', 'USD')).toBe(false);
    expect(priceTooPrecise('abc', 'USD')).toBe(false);
  });
});
