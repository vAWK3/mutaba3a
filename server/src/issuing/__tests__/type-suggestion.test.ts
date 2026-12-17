import { describe, expect, it } from 'vitest';
import { preferenceType, suggestType, type TypeRule } from '../type-suggestion.js';

/** MUT-2151 (epic MUT-2132): which type the issue form opens on, from the client's preference, then what was last opened with. */
const REGISTERED: TypeRule = { issues: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST', 'QUOTE'], exemptFromVat: false, defaultType: 'TAX_INVOICE' };
const EXEMPT: TypeRule = { issues: ['RECEIPT', 'PAYMENT_REQUEST', 'QUOTE'], exemptFromVat: true, defaultType: 'RECEIPT' };
const row = (docType: TypeRule['defaultType']) => ({ docType });

const base = { preference: null, customerRows: null, businessRows: [], rule: REGISTERED, quotesOn: false } as const;

describe('preferenceType', () => {
  it('maps each preference to the document it starts with', () => {
    expect(preferenceType('TAX_INVOICE_FIRST', REGISTERED)).toBe('TAX_INVOICE');
    expect(preferenceType('PAYMENT_REQUEST_FIRST', REGISTERED)).toBe('PAYMENT_REQUEST');
    expect(preferenceType('ON_PAYMENT', REGISTERED)).toBe('TAX_INVOICE_RECEIPT');
  });
  it('NO_DOCUMENT and no preference suggest nothing', () => {
    expect(preferenceType('NO_DOCUMENT', REGISTERED)).toBeNull();
    expect(preferenceType(null, REGISTERED)).toBeNull();
  });
  it('an exempt dealer starts with a payment request instead of a tax invoice, and a receipt on payment', () => {
    expect(preferenceType('TAX_INVOICE_FIRST', EXEMPT)).toBe('PAYMENT_REQUEST');
    expect(preferenceType('ON_PAYMENT', EXEMPT)).toBe('RECEIPT');
    expect(preferenceType('PAYMENT_REQUEST_FIRST', EXEMPT)).toBe('PAYMENT_REQUEST');
  });
  it('a type the dealer may not issue is nothing', () => {
    expect(preferenceType('PAYMENT_REQUEST_FIRST', { ...REGISTERED, issues: ["TAX_INVOICE"] })).toBeNull();
  });
});

describe('suggestType', () => {
  it('the client\'s preference comes first', () => {
    expect(suggestType({ ...base, preference: 'PAYMENT_REQUEST_FIRST', customerRows: [row('TAX_INVOICE')], businessRows: [row('RECEIPT')] })).toEqual({ docType: 'PAYMENT_REQUEST', source: 'PREFERENCE' });
  });
  it('NO_DOCUMENT falls through to the last opening document issued to the client', () => {
    expect(suggestType({ ...base, preference: 'NO_DOCUMENT', customerRows: [row('PAYMENT_REQUEST'), row('TAX_INVOICE')] })).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_TO_CLIENT' });
  });
  it('no preference: the client\'s last, then the business\'s last, then the pack default', () => {
    expect(suggestType({ ...base, customerRows: [row('TAX_INVOICE_RECEIPT')], businessRows: [row('RECEIPT')] })).toEqual({ docType: 'TAX_INVOICE_RECEIPT', source: 'LAST_TO_CLIENT' });
    expect(suggestType({ ...base, customerRows: [], businessRows: [row('RECEIPT')] })).toEqual({ docType: 'RECEIPT', source: 'LAST_BY_BUSINESS' });
    expect(suggestType({ ...base, customerRows: [], businessRows: [] })).toEqual({ docType: 'TAX_INVOICE', source: 'DEFAULT' });
  });
  it('no client asked about: the business, then the default', () => {
    expect(suggestType({ ...base, customerRows: null, businessRows: [row('PAYMENT_REQUEST')] })).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_BY_BUSINESS' });
    expect(suggestType({ ...base })).toEqual({ docType: 'TAX_INVOICE', source: 'DEFAULT' });
  });
  it('an exempt dealer\'s default is its own', () => {
    expect(suggestType({ ...base, rule: EXEMPT })).toEqual({ docType: 'RECEIPT', source: 'DEFAULT' });
  });
  it('rows outside what the dealer may issue fall through to the next row, then the next source', () => {
    expect(suggestType({ ...base, rule: EXEMPT, customerRows: [row('TAX_INVOICE'), row('PAYMENT_REQUEST')] })).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_TO_CLIENT' });
    expect(suggestType({ ...base, rule: EXEMPT, customerRows: [row('TAX_INVOICE')], businessRows: [row('RECEIPT')] })).toEqual({ docType: 'RECEIPT', source: 'LAST_BY_BUSINESS' });
  });
  it('a credit note is never a suggestion, even if a row says so', () => {
    expect(suggestType({ ...base, customerRows: [row('CREDIT_NOTE'), row('RECEIPT')] })).toEqual({ docType: 'RECEIPT', source: 'LAST_TO_CLIENT' });
  });
  it('a quote counts only while quotes are on', () => {
    expect(suggestType({ ...base, customerRows: [row('QUOTE'), row('PAYMENT_REQUEST')] })).toEqual({ docType: 'PAYMENT_REQUEST', source: 'LAST_TO_CLIENT' });
    expect(suggestType({ ...base, quotesOn: true, customerRows: [row('QUOTE'), row('PAYMENT_REQUEST')] })).toEqual({ docType: 'QUOTE', source: 'LAST_TO_CLIENT' });
  });
  it('after the history, the profile\'s default preference, then the pack default', () => {
    expect(suggestType({ ...base, profilePreference: 'ON_PAYMENT' })).toEqual({ docType: 'TAX_INVOICE_RECEIPT', source: 'PROFILE_PREFERENCE' });
    expect(suggestType({ ...base, profilePreference: 'PAYMENT_REQUEST_FIRST', customerRows: [], businessRows: [] })).toEqual({ docType: 'PAYMENT_REQUEST', source: 'PROFILE_PREFERENCE' });
    expect(suggestType({ ...base, profilePreference: 'NO_DOCUMENT' })).toEqual({ docType: 'TAX_INVOICE', source: 'DEFAULT' });
    expect(suggestType({ ...base, profilePreference: null })).toEqual({ docType: 'TAX_INVOICE', source: 'DEFAULT' });
  });
  it('the history and the client\'s own preference come before the profile default', () => {
    expect(suggestType({ ...base, profilePreference: 'ON_PAYMENT', businessRows: [row('RECEIPT')] })).toEqual({ docType: 'RECEIPT', source: 'LAST_BY_BUSINESS' });
    expect(suggestType({ ...base, profilePreference: 'ON_PAYMENT', preference: 'PAYMENT_REQUEST_FIRST' })).toEqual({ docType: 'PAYMENT_REQUEST', source: 'PREFERENCE' });
  });
  it('the profile default respects the dealer type', () => {
    expect(suggestType({ ...base, rule: EXEMPT, profilePreference: 'TAX_INVOICE_FIRST' })).toEqual({ docType: 'PAYMENT_REQUEST', source: 'PROFILE_PREFERENCE' });
    expect(suggestType({ ...base, rule: EXEMPT, profilePreference: 'ON_PAYMENT' })).toEqual({ docType: 'RECEIPT', source: 'PROFILE_PREFERENCE' });
  });
});
