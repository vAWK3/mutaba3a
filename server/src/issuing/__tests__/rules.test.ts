import { describe, expect, it } from 'vitest';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import { rulesFor } from '../rules.js';

/** MUT-743: the rules read's body, from the issuer's country and the countries that are live on this server. */
describe('rulesFor', () => {
  it('an Israeli profile gets Israel\'s rules, with the pack version', () => {
    const rules = rulesFor('IL', ['IL']);
    expect(rules).toMatchObject({ country: 'IL', live: true, rulesVersion: '1.8.0' });
    expect(rules.rules).toMatchObject({
      currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: null },
      languages: { available: ['he', 'ar', 'en'], default: 'he' },
      taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
      vat: { perLineExemption: true },
      clearance: { kind: 'IL_ALLOCATION' },
      vatTreatments: [{ value: 'STANDARD', legendKey: null }],
    });
    expect(rules.rules!.documentTypes.map((t) => t.type)).toEqual(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST']);
    expect(rules.rules!.documentTypes.find((t) => t.type === 'PAYMENT_REQUEST')).toEqual({ type: 'PAYMENT_REQUEST', vatBearing: true, takesPayment: false, hasDueDate: true, hasValidUntil: false, needsCustomer: true, pricesOptional: false, hasUnit: false, hasExitTime: false });
    expect(rules.rules!.dealerTypes.find((d) => d.value === 'EXEMPT')).toEqual({ value: 'EXEMPT', labelKey: 'IL.EXEMPT', issues: ['RECEIPT', 'PAYMENT_REQUEST'], exemptFromVat: true, defaultType: 'RECEIPT', entryTypes: { owed: ['PAYMENT_REQUEST'], received: ['RECEIPT'] }, quoteTargets: [] });
  });

  it('MUT-1975: with the quotes flag on, the quote, its valid-until field and what each business type converts it into', () => {
    const rules = rulesFor('IL', ['IL'], undefined, false, true).rules!;
    expect(rules.documentTypes.find((t) => t.type === 'QUOTE')).toEqual({ type: 'QUOTE', vatBearing: true, takesPayment: false, hasDueDate: false, hasValidUntil: true, needsCustomer: true, pricesOptional: false, hasUnit: false, hasExitTime: false });
    expect(rules.dealerTypes.find((d) => d.value === 'COMPANY')).toMatchObject({ issues: ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'QUOTE'], quoteTargets: ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'] });
    expect(rules.dealerTypes.find((d) => d.value === 'EXEMPT')).toMatchObject({ issues: ['RECEIPT', 'PAYMENT_REQUEST', 'QUOTE'], quoteTargets: ['PAYMENT_REQUEST', 'RECEIPT'] });
  });

  it('MUT-667: with the owner\'s issuing_foreign_currency gate on, USD, EUR and JOD are issued too, at the Bank of Israel rate', () => {
    expect(rulesFor('IL', ['IL'], undefined, true).rules!.currency).toEqual({ base: 'ILS', issuing: ['ILS', 'USD', 'EUR', 'JOD'], foreign: ['USD', 'EUR', 'JOD'], rateSource: 'BOI' });
    // MUT-1866: and export at 0% VAT, with its legend.
    expect(rulesFor('IL', ['IL'], undefined, true).rules!.vatTreatments).toEqual([{ value: 'STANDARD', legendKey: null }, { value: 'ZERO_RATED_EXPORT', legendKey: 'IL.ZERO_RATED_EXPORT' }]);
  });

  it('a country that is not live, or has no pack, is "not available yet": no rules, no version', () => {
    expect(rulesFor('JO', ['IL'])).toEqual({ country: 'JO', live: false, rulesVersion: null, rules: null });
    expect(rulesFor('IL', ['SA'])).toEqual({ country: 'IL', live: false, rulesVersion: null, rules: null });
    expect(rulesFor('SA', ['IL', 'SA'])).toEqual({ country: 'SA', live: false, rulesVersion: null, rules: null });
  });

  it('serves a pack that offers fewer dealer types and no clearance, so clients need no release for it', () => {
    const noClearance = { ...IL_PACK };
    delete noClearance.clearance;
    const slim = { ...noClearance, country: 'XX', dealer: { ...IL_PACK.dealer, types: IL_PACK.dealer.types.filter((d) => d.value === 'COMPANY') } };
    const rules = rulesFor('XX', ['XX'], (country) => (country === 'XX' ? slim : IL_PACK));
    expect(rules.rules!.dealerTypes.map((d) => d.value)).toEqual(['COMPANY']);
    expect(rules.rules!.clearance).toBeNull();
  });
});
