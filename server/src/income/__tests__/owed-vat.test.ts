import { describe, expect, it } from 'vitest';
import { composeDocument } from '../../issuing/compose.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import { withIssuingCurrencies } from '../../issuing/foreign-currency.js';
import type { Organization } from '../../repositories/ports.js';
import { owedIssueLine, owedVatDefaultOf, owedVatFields } from '../compose.js';
import { owedVatRateFrom } from '../owed-vat.js';

const RATE = 1800;
const business = { id: 'b', personalOwnerUserId: null, profileType: 'BUSINESS' } as Pick<Organization, 'id' | 'personalOwnerUserId' | 'profileType'>;
const personal = { id: 'p', personalOwnerUserId: 'u', profileType: 'PERSONAL' } as Pick<Organization, 'id' | 'personalOwnerUserId' | 'profileType'>;

/** The tax invoice issued from an Owed the way documents-due's `requestFor` issues it. */
function invoiceFrom(owed: ReturnType<typeof owedVatFields>, currency = 'ILS') {
  const line = owedIssueLine(owed, owed.grossMinor);
  return composeDocument({ pack: withIssuingCurrencies(IL_PACK, true), docType: 'TAX_INVOICE', currency, documentDate: '2026-12-14', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: line.pricesIncludeVat, lines: [{ description: 'Design', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: line.unitPriceMinor, discountMinor: 0n, pricesIncludeVat: line.pricesIncludeVat }] });
}

describe('owedVatFields (MUT-2028)', () => {
  it('no choice, no rate, or a zero rate: today\'s Owed (OUT_OF_SCOPE, net = gross = typed)', () => {
    const today = { vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, netMinor: 4250_00n, vatMinor: 0n, grossMinor: 4250_00n, pricesIncludeVat: null };
    expect(owedVatFields(4250_00n)).toEqual(today);
    expect(owedVatFields(4250_00n, { vatRateBasisPoints: RATE })).toEqual(today);
    expect(owedVatFields(4250_00n, { vatRateBasisPoints: null, pricesIncludeVat: false })).toEqual(today);
    expect(owedVatFields(4250_00n, { vatRateBasisPoints: 0, pricesIncludeVat: false })).toEqual(today);
  });

  it('VAT included: gross = typed, net and VAT split out (₪1,180 → 1,000 + 180)', () => {
    expect(owedVatFields(1180_00n, { vatRateBasisPoints: RATE, pricesIncludeVat: true })).toEqual({ vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: RATE, netMinor: 1000_00n, vatMinor: 180_00n, grossMinor: 1180_00n, pricesIncludeVat: true });
  });

  it('Plus VAT: net = typed, gross = net + VAT ($4,250 → 4,250 + 765 = 5,015)', () => {
    expect(owedVatFields(4250_00n, { vatRateBasisPoints: RATE, pricesIncludeVat: false })).toEqual({ vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: RATE, netMinor: 4250_00n, vatMinor: 765_00n, grossMinor: 5015_00n, pricesIncludeVat: false });
  });

  it('rounds half up to the agora', () => {
    expect(owedVatFields(1_01n, { vatRateBasisPoints: RATE, pricesIncludeVat: false })).toMatchObject({ vatMinor: 18n, grossMinor: 1_19n });
    expect(owedVatFields(1_00n, { vatRateBasisPoints: RATE, pricesIncludeVat: true })).toMatchObject({ netMinor: 85n, vatMinor: 15n });
  });
});

describe('owedIssueLine: the document issued from an Owed lands on its gross (AC3)', () => {
  it('the $4,250 plus-VAT Owed issues $4,250 + VAT, not $4,250', () => {
    const owed = owedVatFields(4250_00n, { vatRateBasisPoints: RATE, pricesIncludeVat: false });
    expect(owedIssueLine(owed, owed.grossMinor)).toEqual({ unitPriceMinor: 4250_00n, pricesIncludeVat: false });
    expect(invoiceFrom(owed, 'USD')).toMatchObject({ netMinor: 4250_00n, vatMinor: 765_00n, grossMinor: 5015_00n });
  });

  it('₪1,180 VAT included issues ₪1,180 with VAT ₪180', () => {
    const owed = owedVatFields(1180_00n, { vatRateBasisPoints: RATE, pricesIncludeVat: true });
    expect(invoiceFrom(owed)).toMatchObject({ netMinor: 1000_00n, vatMinor: 180_00n, grossMinor: 1180_00n });
  });

  it('an Owed with no VAT split issues its amount VAT included, as before', () => {
    expect(owedIssueLine(owedVatFields(500_00n), 500_00n)).toEqual({ unitPriceMinor: 500_00n, pricesIncludeVat: true });
  });

  it('a partly credited plus-VAT Owed issues its net pro rata', () => {
    const owed = owedVatFields(1000_00n, { vatRateBasisPoints: RATE, pricesIncludeVat: false });
    // Gross 1,180, 118 credited: 1,062 left, 900 of net.
    expect(owedIssueLine(owed, 1062_00n)).toEqual({ unitPriceMinor: 900_00n, pricesIncludeVat: false });
  });

  it('every gross from 0.01 to 50.00 lands exactly, both ways', () => {
    for (let n = 1n; n <= 5000n; n += 7n) {
      for (const pricesIncludeVat of [true, false]) {
        const owed = owedVatFields(n, { vatRateBasisPoints: RATE, pricesIncludeVat });
        expect(invoiceFrom(owed).grossMinor, `${n} ${pricesIncludeVat}`).toBe(owed.grossMinor);
      }
    }
  });
});

describe('owedVatRateFrom and owedVatDefaultOf (MUT-2028, D2 recommended)', () => {
  it('a business with a VAT-charging dealer type splits at the pack rate on the posting date', () => {
    expect(owedVatRateFrom(business, { dealerType: 'COMPANY', country: 'IL' }, '2026-12-14')).toBe(RATE);
    expect(owedVatRateFrom(business, { dealerType: 'LICENSED', country: null }, '2024-06-01')).toBe(1700);
  });

  it('no VAT for a personal profile, an exempt dealer (עוסק פטור) or no dealer type yet', () => {
    expect(owedVatRateFrom(personal, { dealerType: 'COMPANY', country: 'IL' }, '2026-12-14')).toBeNull();
    expect(owedVatRateFrom(business, { dealerType: 'EXEMPT', country: 'IL' }, '2026-12-14')).toBeNull();
    expect(owedVatRateFrom(business, { dealerType: null, country: 'IL' }, '2026-12-14')).toBeNull();
    expect(owedVatRateFrom(business, undefined, '2026-12-14')).toBeNull();
  });

  it('the default: hidden when no VAT; else the last choice; first time VAT included', () => {
    expect(owedVatDefaultOf(false, false)).toBeNull();
    expect(owedVatDefaultOf(true, null)).toBe(true);
    expect(owedVatDefaultOf(true, false)).toBe(false);
  });
});
