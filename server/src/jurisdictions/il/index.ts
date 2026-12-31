import type { JurisdictionPack } from '../pack.js';
import { IL_AFTER_ISSUE } from './after-issue.js';
import { IL_COLLECTIONS } from './collections.js';
import { IL_CHEQUE_RETURN_REASONS } from './cheque-return-reasons.js';
import { IL_DEALER } from './dealers.js';
import { aboveAllocationThreshold, ALLOCATION_THRESHOLDS, allocationNumberRequired, normalizeAllocationNumber } from './allocation-number.js';
import { IL_DOCUMENT_TYPES } from './documents.js';
import { allocationAmountsQualify, allocationInvoiceId, allocator, approvalRequest, DEFAULT_MANUAL_ALLOCATION_URL, manualAllocator, needsAllocation, statusOf } from './tax-authority/service.js';
import { IL_STATUTORY_FILE } from './uniform-file/statutory-file.js';
import { buildPcn874, vatDetailedAvailability } from './pcn874/index.js';
import { normalizeTaxId } from './tax-id.js';
import { representativeRateOn } from './representative-rate.js';
import { ISRAEL_STANDARD_VAT_RATES, standardVatRateOn } from './vat.js';
import { defaultVatPeriodKind, latestEndedVatPeriod, vatFilingDueDate, vatPeriodFromKey } from './vat-periods.js';

/** The seven years the Tax Authority's rules keep a document (ADR-277, amended 2026-11-25). */
const IL_RETENTION_YEARS = 7;

/**
 * MUT-1481 (L5): the Law for Reducing the Use of Cash (חוק לצמצום השימוש במזומן, התשע״ח–2018, §2, as amended in 2022): a
 * business may not take more than 6,000 ₪ in cash in one transaction, whoever pays. [verify on official source]: the
 * figures and the per-payer split stay unconfirmed (and the "10% of the price" rule unmodelled) until Basel or the pilot
 * accountant confirms them (question ב12). A warning only.
 */
const IL_CASH_LIMITS = {
  currency: 'ILS',
  businessMinor: 600_000n,
  privatePersonMinor: 600_000n,
  source: 'חוק לצמצום השימוש במזומן, התשע״ח–2018, §2 (as amended 2022) [verify on official source]',
  verified: false,
} as const;

/** MUT-741 (ADR-287): the Israel pack, the only one. Version 1.0.0 is the rules as they were when they moved out of the core; 1.1.0 (MUT-667) adds foreign currencies; 1.2.0 (MUT-1866) zero-rated export; 1.3.0 (MUT-2037) the Tax Authority's own document names on the printed titles; 1.4.0 (MUT-1975) the quote and its conversion targets; 1.5.0 (MUT-2152) the flow map (each document's next steps); 1.6.0 (MUT-2167) a receipt's tax invoice; 1.7.0 (MUT-2143) the delivery note (200); 1.8.0 (MUT-2168) a transaction invoice's tax invoice for its open amount. */
export const IL_PACK: JurisdictionPack = {
  country: 'IL',
  version: '1.8.0',
  timezone: 'Asia/Jerusalem',
  // MUT-667 (ADR-544, 1.1.0): USD, EUR and JOD too (the supported currencies the Bank of Israel publishes a representative
  // rate for), behind `issuing_foreign_currency`. The Gulf five are not recordable (ADR-166) and have no such rate.
  currency: { base: 'ILS', issuing: ['ILS'], issuingLabel: 'shekels (ILS)', foreign: { currencies: ['USD', 'EUR', 'JOD'], rateSource: 'BOI', rateOn: representativeRateOn } },
  languages: { available: ['he', 'ar', 'en'], default: 'he' },
  taxId: { normalize: normalizeTaxId, scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
  documentTypes: IL_DOCUMENT_TYPES,
  dealer: IL_DEALER,
  // MUT-1853 (ADR-541, Basel Q2): a business customer's number is required on the tax documents only; receipts and
  // payment requests print it when saved and never ask.
  issuing: { customerTaxIdRequiredFor: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE'], notForInvoiceAllowed: true },
  // MUT-1853 (ADR-541, Basel Q3): the type, the legal name and the type's number; never the income-tax track.
  taxIdentity: {
    registrationNumbers: true,
    requiredForIssuing: {
      fields: ['businessType', 'legalName'],
      numberByType: { COMPANY: 'companyNumber', NONPROFIT: 'companyNumber', PARTNERSHIP: 'companyNumber', LICENSED: 'idNumber', EXEMPT: 'idNumber' },
    },
  },
  vat: {
    statutory: true,
    rateOn: standardVatRateOn,
    perLineExemption: true,
    // MUT-1866: export of services at 0% (VAT Law section 30(a)(5)); the legend's copy lives in the clients and the PDF labels.
    treatments: [
      { value: 'STANDARD', legendKey: null },
      { value: 'ZERO_RATED_EXPORT', legendKey: 'IL.ZERO_RATED_EXPORT' },
    ],
    periods: { filed: true, defaultKind: defaultVatPeriodKind, latestEnded: latestEndedVatPeriod, fromKey: vatPeriodFromKey, dueDate: vatFilingDueDate },
  },
  offers: { payroll: true, accountingExport: true, withholding: true, bankList: true, taxFormLines: true },
  retention: { years: IL_RETENTION_YEARS },
  datedTables: [
    { name: 'vat.standardRate', starts: ISRAEL_STANDARD_VAT_RATES.map((step) => step.from) },
    { name: 'expense.allocationThreshold', starts: ALLOCATION_THRESHOLDS.map((step) => step.from) },
    // MUT-2323: the small-claims ceiling a collection file shows.
    { name: 'collections.smallClaimsCeiling', starts: IL_COLLECTIONS.case!.smallClaimsCeiling.map((step) => step.from) },
  ],
  expense: { allocationNumberRequired, aboveAllocationThreshold, normalizeAllocationNumber },
  cashLimits: IL_CASH_LIMITS,
  afterIssue: IL_AFTER_ISSUE,
  chequeReturnReasons: IL_CHEQUE_RETURN_REASONS,
  clearance: { kind: 'IL_ALLOCATION', needsAllocation, allocationAmountsQualify, allocationInvoiceId, approvalRequest, allocator, manualAllocator, DEFAULT_MANUAL_ALLOCATION_URL, statusOf },
  statutoryFile: IL_STATUTORY_FILE,
  vatDetailedReport: { availability: vatDetailedAvailability, build: buildPcn874 },
  // MUT-2322: collection defaults (data; approval record MUT-2326).
  collections: IL_COLLECTIONS,
};
