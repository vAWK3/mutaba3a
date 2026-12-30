import type { Jurisdiction } from '../data/jurisdiction';
import type { IssuingRules } from '../api/client';

/** MUT-2420: what `/v1/me` and `/v1/issuing/rules` say of a business outside every country layer, and of one in Israel. */
export const ISRAEL_CAPABILITIES: Jurisdiction['capabilities'] = [
  'STATUTORY_VAT', 'CLEARANCE', 'VAT_PERIODS', 'VAT_DETAILED_REPORT', 'STATUTORY_FILE', 'REGISTRATION_NUMBERS', 'WITHHOLDING', 'BANK_LIST', 'PAYROLL', 'ACCOUNTING_EXPORT', 'TAX_FORM_LINES', 'COLLECTIONS',
];
export const IN_ISRAEL: Jurisdiction = { country: 'IL', confirmed: true, confirmBy: null, capabilities: ISRAEL_CAPABILITIES };
/** Countries without a layer of their own (MUT-2754). */
export const IN_PALESTINE: Jurisdiction = { country: 'PS', confirmed: true, confirmBy: null, capabilities: [] };
export const IN_JORDAN: Jurisdiction = { country: 'JO', confirmed: true, confirmBy: null, capabilities: [] };
export const IN_UK: Jurisdiction = { country: 'GB', confirmed: true, confirmBy: null, capabilities: [] };
export const UNCONFIRMED: Jurisdiction = { country: null, confirmed: false, confirmBy: '2027-03-01', capabilities: ISRAEL_CAPABILITIES };
export const COUNTRY_LAYERS = [{ country: 'IL', currency: 'ILS', capabilities: ISRAEL_CAPABILITIES }];

const type = (name: string, over: object = {}) => ({ type: name, vatBearing: true, takesPayment: false, hasDueDate: false, hasValidUntil: false, needsCustomer: true, pricesOptional: false, hasUnit: false, hasExitTime: false, ...over });

export const coreRules = (base = 'EUR'): IssuingRules =>
  ({
    country: 'EE',
    live: true,
    rulesVersion: 'core-1.0.0',
    rules: {
      currency: { base, issuing: ['USD', 'ILS', 'EUR', 'JOD'], foreign: [], rateSource: null },
      languages: { available: ['en', 'ar', 'he'], default: 'en' },
      taxId: { scheme: 'FREE_TEXT', pattern: '^.+$', maxLength: 32 },
      vat: { perLineExemption: true, setByBusiness: true },
      documentTypes: [type('TAX_INVOICE', { hasDueDate: true }), type('RECEIPT', { vatBearing: false, takesPayment: true, needsCustomer: false }), type('CREDIT_NOTE')],
      dealerTypes: [{ value: 'COMPANY', labelKey: 'CORE.BUSINESS', issues: ['TAX_INVOICE', 'RECEIPT', 'CREDIT_NOTE'], exemptFromVat: false, defaultType: 'TAX_INVOICE', entryTypes: { owed: ['TAX_INVOICE'], received: ['RECEIPT'] }, quoteTargets: [] }],
      clearance: null,
      vatTreatments: [{ value: 'STANDARD', legendKey: null }],
    },
  }) as unknown as IssuingRules;
