import { describe, expect, it } from 'vitest';
import type { ComposedDocument } from '../compose.js';
import { allocationSkippedOf } from '../allocation-skipped.js';
import { allocationAmountsQualify } from '../../jurisdictions/il/tax-authority/service.js';

/** MUT-1966 (ADR-555): why no allocation number will be requested for a document that would otherwise need one. */
const clearance = { allocationAmountsQualify };
const doc = (netMinor: bigint, over: Record<string, unknown> = {}) => ({
  docType: 'TAX_INVOICE' as const,
  currency: 'ILS',
  documentDate: '2026-11-05',
  composed: { netMinor, vatMinor: (netMinor * 18n) / 100n } as ComposedDocument,
  ...over,
});
const customer = (over: { taxId?: string | null; country?: string | null } = {}) => ({ taxId: null, country: null, ...over });

describe('allocationSkippedOf (MUT-1966)', () => {
  it('CUSTOMER_NO_NUMBER: a home customer with no number at all, above the threshold', () => {
    expect(allocationSkippedOf(clearance, doc(1_000_000n), customer(), 'IL')).toEqual({ reason: 'CUSTOMER_NO_NUMBER' });
    expect(allocationSkippedOf(clearance, doc(1_000_000n), customer({ taxId: '  ' }), 'IL')).toEqual({ reason: 'CUSTOMER_NO_NUMBER' });
    expect(allocationSkippedOf(clearance, doc(1_000_000n), customer({ country: 'IL' }), 'IL')).toEqual({ reason: 'CUSTOMER_NO_NUMBER' });
  });

  it('NO_CUSTOMER: no customer on the document, above the threshold', () => {
    expect(allocationSkippedOf(clearance, doc(1_000_000n, { docType: 'TAX_INVOICE_RECEIPT' }), null, 'IL')).toEqual({ reason: 'NO_CUSTOMER' });
  });

  it('null when the customer has any number (a person with an ID number is asked for as today, D4)', () => {
    expect(allocationSkippedOf(clearance, doc(1_000_000n), customer({ taxId: '516123452' }), 'IL')).toBeNull();
  });

  it('null for a customer abroad, under the threshold, other types, zero-rated, and with no clearance', () => {
    expect(allocationSkippedOf(clearance, doc(1_000_000n), customer({ country: 'DE' }), 'IL')).toBeNull();
    expect(allocationSkippedOf(clearance, doc(499_999n), customer(), 'IL')).toBeNull();
    expect(allocationSkippedOf(clearance, doc(1_000_000n, { docType: 'RECEIPT' }), customer(), 'IL')).toBeNull();
    expect(allocationSkippedOf(clearance, doc(1_000_000n, { docType: 'CREDIT_NOTE' }), null, 'IL')).toBeNull();
    expect(allocationSkippedOf(clearance, doc(1_000_000n, { composed: { netMinor: 1_000_000n, vatMinor: 0n } as ComposedDocument }), customer(), 'IL')).toBeNull();
    expect(allocationSkippedOf(undefined, doc(1_000_000n), customer(), 'IL')).toBeNull();
  });
});
