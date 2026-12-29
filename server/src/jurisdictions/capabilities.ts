import type { CountryRules } from './core.js';

/**
 * MUT-2420 (ADR-785): what a client may show for a business, as its rules say it. A client shows a feature only when it
 * is in the list and never compares a country code itself. Read from the pack, so no country is named here.
 */
export const JURISDICTION_CAPABILITIES = [
  'STATUTORY_VAT',
  'CLEARANCE',
  'VAT_PERIODS',
  'VAT_DETAILED_REPORT',
  'STATUTORY_FILE',
  'REGISTRATION_NUMBERS',
  'WITHHOLDING',
  'BANK_LIST',
  'PAYROLL',
  'ACCOUNTING_EXPORT',
  'TAX_FORM_LINES',
  'COLLECTIONS',
] as const;
export type JurisdictionCapability = (typeof JURISDICTION_CAPABILITIES)[number];

/** The countries with rules of their own, so a form can say what one brings before a business exists. Any other has none of these. */
export interface CountryLayer {
  country: string;
  currency: string;
  capabilities: JurisdictionCapability[];
}

export function capabilitiesOf(rules: CountryRules): JurisdictionCapability[] {
  const has: Record<JurisdictionCapability, boolean> = {
    STATUTORY_VAT: rules.vat.statutory,
    CLEARANCE: rules.clearance !== undefined,
    VAT_PERIODS: rules.vat.periods.filed,
    VAT_DETAILED_REPORT: rules.vatDetailedReport !== undefined,
    STATUTORY_FILE: rules.statutoryFile !== undefined,
    REGISTRATION_NUMBERS: rules.taxIdentity.registrationNumbers,
    WITHHOLDING: rules.offers.withholding,
    BANK_LIST: rules.offers.bankList,
    PAYROLL: rules.offers.payroll,
    ACCOUNTING_EXPORT: rules.offers.accountingExport,
    TAX_FORM_LINES: rules.offers.taxFormLines,
    COLLECTIONS: rules.collections !== undefined,
  };
  return JURISDICTION_CAPABILITIES.filter((c) => has[c]);
}
