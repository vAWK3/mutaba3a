import { describe, expect, it } from 'vitest';
import type { IssuedDocumentRecord } from '../../../repositories/ports.js';
import { buildViewModel, countryName, formatAmount, formatMoney, formatRate, INKS } from '../model.js';

/** MUT-1867 (MUT-667/MUT-1866, T10): what a foreign-currency or export document prints. */

function doc(over: Partial<IssuedDocumentRecord> = {}): IssuedDocumentRecord {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    organizationId: '00000000-0000-4000-8000-000000000002',
    docType: 'TAX_INVOICE',
    number: 7,
    documentDate: '2026-12-11',
    issuedAt: new Date('2026-12-11T10:00:00Z'),
    currency: 'USD',
    subtotalMinor: 100_000n,
    discountMinor: 0n,
    netMinor: 100_000n,
    vatRateBasisPoints: 1800,
    vatMinor: 18_000n,
    grossMinor: 118_000n,
    pricesIncludeVat: false,
    issuer: { legalName: 'Barmajiyat Ltd.', dealerType: 'COMPANY', country: 'IL' },
    customer: { name: 'Acme Inc.', address: '1 Main St, Boston', country: 'US' },
    lines: [{ index: 1, description: 'Dev', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 100_000n, discountMinor: 0n, netMinor: 100_000n, pricesIncludeVat: false, vatRateBasisPoints: 1800, vatMinor: 18_000n }],
    paymentLines: [],
    language: 'en',
    style: 'MODERN',
    ink: 'BLACK',
    baseCurrency: 'ILS',
    fxRate: '3.64200000',
    fxRateDate: '2026-12-11',
    fxRateSource: 'BOI',
    netBaseMinor: 364_200n,
    vatBaseMinor: 65_556n,
    grossBaseMinor: 429_756n,
    ...over,
  } as unknown as IssuedDocumentRecord;
}

const vm = (d: IssuedDocumentRecord) => buildViewModel(d, INKS.BLACK, { mark: 'ORIGINAL', originalNumber: null, logo: null });

describe('money by currency', () => {
  it('prints ILS exactly as before, $ and € by their sign, JOD by its code with three decimals', () => {
    expect(formatMoney(118_000n, 'he')).toBe('1,180.00 ₪');
    expect(formatMoney(118_000n, 'en')).toBe('₪1,180.00');
    expect(formatMoney(118_000n, 'en', 'USD')).toBe('$1,180.00');
    expect(formatMoney(118_000n, 'ar', 'EUR')).toBe('1,180.00 €');
    expect(formatMoney(1_000_500n, 'en', 'JOD')).toBe('JOD 1,000.500');
    expect(formatMoney(1_000_500n, 'he', 'JOD')).toBe('1,000.500 JOD');
    expect(formatAmount(1_000_500n, 3)).toBe('1,000.500');
    expect(formatRate('3.64204999')).toBe('3.6420');
    expect(formatRate('3.64205000')).toBe('3.6421');
  });
});

describe('the shekel block and the export legend', () => {
  it('a USD invoice: totals in dollars, the total named with its currency, then the shekel block and the official rate', () => {
    const m = vm(doc());
    expect(m.grand).toEqual({ label: 'Total due (USD)', value: '$1,180.00' });
    expect(m.shekel).toEqual({
      heading: 'Shekel equivalent',
      rows: [
        { label: 'Net (₪)', value: '₪3,642.00' },
        { label: 'VAT 18% (₪)', value: '₪655.56' },
        { label: 'Total (₪)', value: '₪4,297.56' },
      ],
      rate: 'Bank of Israel representative rate: 3.6420 (11/12/2026)',
    });
    expect(m.legend).toBeNull();
    expect(m.customer?.address).toBe('1 Main St, Boston, United States');
  });

  it('the issuer\'s own rate names its source; Hebrew and Arabic print the block too', () => {
    expect(vm(doc({ fxRateSource: 'ISSUER' })).shekel?.rate).toBe('Rate set by the issuer: 3.6420 (11/12/2026)');
    expect(vm(doc({ language: 'he' })).shekel?.heading).toBe('שווי בשקלים');
    expect(vm(doc({ language: 'ar' })).shekel?.rows[0]).toEqual({ label: 'المجموع قبل الضريبة (₪)', value: '3,642.00 ₪' });
  });

  it('a zero-rated export prints the legend and no shekel VAT row', () => {
    const m = vm(doc({ vatTreatment: 'ZERO_RATED_EXPORT', vatRateBasisPoints: 0, vatMinor: 0n, grossMinor: 100_000n, vatBaseMinor: 0n, grossBaseMinor: 364_200n }));
    expect(m.legend).toBe('VAT at 0% under section 30(a)(5) of the VAT Law · export of services');
    expect(m.shekel?.rows.map((r) => r.label)).toEqual(['Net (₪)', 'Total (₪)']);
  });

  it('an ILS document: no block, no legend, the plain total, the address as it was', () => {
    const m = vm(doc({ currency: 'ILS', baseCurrency: null, fxRate: null, netBaseMinor: null, vatBaseMinor: null, grossBaseMinor: null, customer: { name: 'Levant', address: 'Herzl 5' } }));
    expect(m.shekel).toBeNull();
    expect(m.legend).toBeNull();
    expect(m.grand).toEqual({ label: 'Total due', value: '₪1,180.00' });
    expect(m.customer?.address).toBe('Herzl 5');
  });

  it('country names in the document\'s language', () => {
    expect(countryName('DE', 'en')).toBe('Germany');
    expect(countryName('PS', 'ar')).toBe('فلسطين');
    expect(countryName('JO', 'he')).toBe('ירדן');
  });
});
