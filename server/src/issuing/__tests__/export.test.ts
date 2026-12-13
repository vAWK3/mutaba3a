import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import { approvalBody } from '../../jurisdictions/il/tax-authority/client.js';
import { approvalRequest, needsAllocation } from '../../jurisdictions/il/tax-authority/service.js';
import { composeDocument } from '../compose.js';
import { exportClient, isForeignCustomer, resolveVatTreatment } from '../export.js';

/** MUT-1866 (ADR-544, plan T6/T7): a client's country and zero-rated export. */

const reasonOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    return ((err as ApiError).details as { reason?: unknown } | undefined)?.reason;
  }
  throw new Error('expected an ApiError');
};

const abroad = { country: 'DE', vatTreatment: null };
const home = { country: null, vatTreatment: null };
const base = { requested: undefined, foreignOn: true, vatApplies: true, issuerCountry: 'IL', original: null } as const;

describe('who is abroad', () => {
  it('a country other than the issuer\'s; a client from before with no country but marked ZERO_RATED exports too', () => {
    expect(isForeignCustomer({ country: 'DE' })).toBe(true);
    expect(isForeignCustomer({ country: 'IL' })).toBe(false);
    expect(isForeignCustomer({ country: null })).toBe(false);
    expect(exportClient({ country: null, vatTreatment: 'ZERO_RATED' })).toBe(true);
    expect(exportClient({ country: 'IL', vatTreatment: 'ZERO_RATED' })).toBe(false);
  });
});

describe('resolveVatTreatment', () => {
  it('defaults to export for a client abroad, standard otherwise and where no VAT applies', () => {
    expect(resolveVatTreatment({ ...base, customer: abroad })).toBe('ZERO_RATED_EXPORT');
    expect(resolveVatTreatment({ ...base, customer: home })).toBe('STANDARD');
    expect(resolveVatTreatment({ ...base, customer: null })).toBe('STANDARD');
    expect(resolveVatTreatment({ ...base, customer: abroad, vatApplies: false })).toBe('STANDARD');
  });

  it('the person may switch a client abroad to standard VAT', () => {
    expect(resolveVatTreatment({ ...base, customer: abroad, requested: 'STANDARD' })).toBe('STANDARD');
  });

  it('refuses export for a client in Israel, and where no VAT applies', () => {
    expect(reasonOf(() => resolveVatTreatment({ ...base, customer: { country: 'IL', vatTreatment: null }, requested: 'ZERO_RATED_EXPORT' }))).toBe('ZERO_RATED_NEEDS_FOREIGN_CUSTOMER');
    expect(reasonOf(() => resolveVatTreatment({ ...base, customer: null, requested: 'ZERO_RATED_EXPORT' }))).toBe('ZERO_RATED_NEEDS_FOREIGN_CUSTOMER');
    expect(reasonOf(() => resolveVatTreatment({ ...base, customer: abroad, vatApplies: false, requested: 'ZERO_RATED_EXPORT' }))).toBe('VAT_TREATMENT_NOT_APPLICABLE');
  });

  it('a credit note keeps its original\'s', () => {
    expect(resolveVatTreatment({ ...base, customer: home, original: { vatTreatment: 'ZERO_RATED_EXPORT' } })).toBe('ZERO_RATED_EXPORT');
    expect(resolveVatTreatment({ ...base, customer: abroad, original: { vatTreatment: null } })).toBe('STANDARD');
    expect(reasonOf(() => resolveVatTreatment({ ...base, customer: abroad, original: { vatTreatment: null }, requested: 'ZERO_RATED_EXPORT' }))).toBe('VAT_TREATMENT_FIXED_BY_ORIGINAL');
  });

  it('gate off: nothing stored, and export is refused', () => {
    expect(resolveVatTreatment({ ...base, foreignOn: false, customer: abroad })).toBeNull();
    expect(reasonOf(() => resolveVatTreatment({ ...base, foreignOn: false, customer: abroad, requested: 'ZERO_RATED_EXPORT' }))).toBe('FEATURE_OFF');
  });
});

describe('zero-rated documents', () => {
  const doc = (zeroRated: boolean, pricesIncludeVat = false) =>
    composeDocument({ pack: IL_PACK, docType: 'TAX_INVOICE', currency: 'ILS', documentDate: '2026-11-22', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat, zeroRated, lines: [{ description: 'Dev', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 1_000_000n, discountMinor: 0n }] });

  it('every line at 0%, and an inclusive price is the price', () => {
    expect(doc(true)).toMatchObject({ vatRateBasisPoints: 0, vatMinor: 0n, grossMinor: 1_000_000n, lines: [{ vatRateBasisPoints: 0, vatMinor: 0n }] });
    expect(doc(true, true)).toMatchObject({ netMinor: 1_000_000n, vatMinor: 0n, pricesIncludeVat: false });
    expect(doc(false).vatMinor).toBe(180_000n);
  });

  it('needs no allocation number; a client\'s free-text number never asks for one', () => {
    expect(needsAllocation({ docType: 'TAX_INVOICE', currency: 'ILS', documentDate: '2026-11-22', composed: doc(true), customerTaxId: '516123452' })).toBe(false);
    expect(needsAllocation({ docType: 'TAX_INVOICE', currency: 'ILS', documentDate: '2026-11-22', composed: doc(false), customerTaxId: '516123452' })).toBe(true);
    expect(needsAllocation({ docType: 'TAX_INVOICE', currency: 'ILS', documentDate: '2026-11-22', composed: doc(false), customerTaxId: 'DE811569869' })).toBe(false);
  });

  it('the approval request names a client abroad by country code', () => {
    const request = approvalRequest({ invoiceId: 'x', docType: 'TAX_INVOICE', number: 1, vatNumber: '777777715', customerTaxId: '516123452', customerName: 'Acme GmbH', documentDate: '2026-11-22', issuedOn: '2026-11-22', composed: doc(false), accountingSoftwareNumber: 1, userName: 'Basel', customerCountryCode: 'DE' });
    expect(approvalBody(request)).toMatchObject({ customer_country_code: 'DE' });
    const home = { ...request };
    delete home.customerCountryCode;
    expect(approvalBody(home)).not.toHaveProperty('customer_country_code');
  });
});
