import { describe, expect, it } from 'vitest';
import { IL_AFTER_ISSUE, type IssuedAllocationFacts } from '../il/after-issue.js';

const base: IssuedAllocationFacts = { docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', netMinor: 500_000n, vatMinor: 90_000n, customer: { taxId: '516123452', country: 'IL', kind: 'BUSINESS' } };
const needs = (over: Partial<IssuedAllocationFacts> = {}) => IL_AFTER_ISSUE.allocation.needs({ ...base, ...over });

describe('MUT-2799: which issued documents need an allocation number', () => {
  it('a 305 or 320 with VAT at the threshold of its date, to a business in Israel', () => {
    expect(needs()).toBe(true);
    expect(needs({ docType: 'TAX_INVOICE_RECEIPT' })).toBe(true);
    expect(needs({ netMinor: 499_999n })).toBe(false);
    // Before 1 June 2026 the threshold was 10,000.
    expect(needs({ documentDate: '2026-05-31' })).toBe(false);
    expect(needs({ documentDate: '2026-05-31', netMinor: 1_000_000n })).toBe(true);
  });

  it('never a credit note or a receipt, no VAT, a client abroad, a private sale or no client', () => {
    expect(needs({ docType: 'CREDIT_NOTE' })).toBe(false);
    expect(needs({ docType: 'RECEIPT' })).toBe(false);
    expect(needs({ vatMinor: 0n })).toBe(false);
    expect(needs({ customer: { taxId: '516123452', country: 'US', kind: 'BUSINESS' } })).toBe(false);
    expect(needs({ customer: { taxId: null, country: null, kind: 'PERSON' } })).toBe(false);
    expect(needs({ customer: null })).toBe(false);
  });

  it('a business with no number recorded counts, and so does a person who gave one', () => {
    expect(needs({ customer: { taxId: null, country: null, kind: 'BUSINESS' } })).toBe(true);
    expect(needs({ customer: { taxId: '516123452', country: null, kind: 'PERSON' } })).toBe(true);
  });
});
