import type { IssuedDocType } from '../issuing/types.js';
import { SUPPORTED_CURRENCIES } from '../money.js';
import type { DealerRule, JurisdictionPack } from './pack.js';

/**
 * MUT-2639, MUT-911 (ADR-785): the core rules, for an organization whose confirmed billing country has no layer. No
 * statutory rate, threshold, cash limit, authority code, clearance, file, VAT period or tax-number check. The
 * organization brings what a layer would have fixed: its time zone, its currency and (MUT-2419) its own tax.
 */
export interface OrganizationFacts {
  timezone: string;
  defaultCurrency: string;
}

/** What a country decides without the organization in hand: everything but its clock and its money. */
export type CountryRules = Omit<JurisdictionPack, 'timezone' | 'currency'>;

/** Bump when a core rule changes; stamped on a document as a layer's version is. It names itself, so no layer's version reads as it. */
const CORE_PREFIX = 'core-';
export const CORE_RULES_VERSION = `${CORE_PREFIX}1.0.0`;

/** Whether a document was issued under the core rules, from the version frozen on it. */
export const issuedUnderCore = (rulesVersion: string | null | undefined): boolean => rulesVersion?.startsWith(CORE_PREFIX) ?? false;

/** The scheme of a tax number kept as typed. */
export const FREE_TAX_NUMBER_SCHEME = 'FREE_TEXT';
const TAX_NUMBER_MAX = 32;

/** The rules version to name documents by where only the business is in hand (a statement, a case file); null under a layer. */
export const coreVersionOf = (issuer: { vatIdScheme: string } | null): string | null => (issuer?.vatIdScheme === FREE_TAX_NUMBER_SCHEME ? CORE_RULES_VERSION : null);

/** Seven years (Basel, 2026-12-25): the core's own figure, not a country's. */
export const CORE_RETENTION_YEARS = 7;

const ISSUES: readonly IssuedDocType[] = ['TAX_INVOICE', 'RECEIPT', 'CREDIT_NOTE', 'QUOTE'];

const BUSINESS: DealerRule = {
  value: 'COMPANY',
  labelKey: 'CORE.BUSINESS',
  issues: ISSUES,
  exemptFromVat: false,
  defaultType: 'TAX_INVOICE',
  entryTypes: { owed: ['TAX_INVOICE'], received: ['RECEIPT'] },
  quoteTargets: ['TAX_INVOICE'],
  nextSteps: [
    { from: 'QUOTE', when: 'OPEN', action: 'ISSUE_FROM_QUOTE', to: 'TAX_INVOICE', main: 'BY_PREFERENCE' },
    { from: 'TAX_INVOICE', when: 'OPEN', action: 'RECORD_PAYMENT', to: 'RECEIPT', main: true },
    { from: 'TAX_INVOICE', when: 'OPEN', action: 'ISSUE', to: 'CREDIT_NOTE' },
  ],
};

const type = (facts: Partial<JurisdictionPack['documentTypes'][IssuedDocType]>): JurisdictionPack['documentTypes'][IssuedDocType] => ({
  code: null,
  vatBearing: true,
  taxDocument: false,
  takesPayment: false,
  hasDueDate: false,
  hasValidUntil: false,
  needsCustomer: true,
  pricesOptional: false,
  hasUnit: false,
  hasExitTime: false,
  ...facts,
});

export function coreRulesFor(country: string): CountryRules {
  return {
    country,
    version: CORE_RULES_VERSION,
    taxId: {
      normalize: (raw) => {
        const text = raw.trim();
        return text && text.length <= TAX_NUMBER_MAX ? text : null;
      },
      scheme: FREE_TAX_NUMBER_SCHEME,
      pattern: '^.+$',
      maxLength: TAX_NUMBER_MAX,
    },
    documentTypes: {
      TAX_INVOICE: type({ taxDocument: true, hasDueDate: true }),
      CREDIT_NOTE: type({ taxDocument: true }),
      RECEIPT: type({ vatBearing: false, takesPayment: true, needsCustomer: false }),
      QUOTE: type({ hasValidUntil: true }),
      // Not issued under the core rules (`dealer.refusal`); the record is total over the core's types.
      TAX_INVOICE_RECEIPT: type({ taxDocument: true, takesPayment: true }),
      PAYMENT_REQUEST: type({ hasDueDate: true }),
      DELIVERY_NOTE: type({ vatBearing: false, pricesOptional: true, hasUnit: true, hasExitTime: true }),
    },
    languages: { available: ['en', 'ar', 'he'], default: 'en' },
    dealer: {
      types: [BUSINESS],
      exemptFromVat: () => false,
      refusal: (_dealer, docType) => (ISSUES.includes(docType) ? null : { reason: 'DOCUMENT_TYPE_NOT_AVAILABLE', message: 'This business issues quotes, invoices, receipts and credit notes' }),
      vatTypeOf: () => 'COMPANY',
    },
    issuing: { customerTaxIdRequiredFor: [], notForInvoiceAllowed: true },
    taxIdentity: {
      registrationNumbers: false,
      requiredForIssuing: { fields: ['legalName'], numberByType: { COMPANY: null, NONPROFIT: null, PARTNERSHIP: null, LICENSED: null, EXEMPT: null } },
    },
    vat: {
      statutory: false,
      rateOn: () => 0,
      perLineExemption: true,
      treatments: [{ value: 'STANDARD', legendKey: null }],
      periods: { filed: false, defaultKind: () => 'NONE', latestEnded: () => null, fromKey: () => null, dueDate: () => null },
    },
    offers: { payroll: false, accountingExport: false, withholding: false, bankList: false, taxFormLines: false },
    retention: { years: CORE_RETENTION_YEARS },
    datedTables: [],
    expense: {
      allocationNumberRequired: () => false,
      aboveAllocationThreshold: () => false,
      // No such number under the core rules: one an older client sends is not kept.
      normalizeAllocationNumber: () => null,
    },
  };
}

/** The core rules with the organization's own clock and money. */
export function coreRules(country: string, organization: OrganizationFacts): JurisdictionPack {
  return {
    ...coreRulesFor(country),
    timezone: organization.timezone,
    currency: { base: organization.defaultCurrency, issuing: [...SUPPORTED_CURRENCIES], issuingLabel: SUPPORTED_CURRENCIES.join(', ') },
  };
}
