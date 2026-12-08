import type { JurisdictionPack } from '../pack.js';
import { IL_DEALER } from './dealers.js';
import { aboveAllocationThreshold, ALLOCATION_THRESHOLDS, allocationNumberRequired, normalizeAllocationNumber } from './allocation-number.js';
import { IL_DOCUMENT_TYPES } from './documents.js';
import { allocationInvoiceId, allocator, approvalRequest, DEFAULT_MANUAL_ALLOCATION_URL, manualAllocator, needsAllocation, statusOf } from './tax-authority/service.js';
import { IL_STATUTORY_FILE } from './uniform-file/statutory-file.js';
import { normalizeTaxId } from './tax-id.js';
import { SMALL_BUSINESS_STEPS, smallBusinessOn } from './income-tax.js';
import { ISRAEL_STANDARD_VAT_RATES, standardVatRateOn } from './vat.js';
import { defaultVatPeriodKind, latestEndedVatPeriod, vatFilingDueDate, vatPeriodFromKey } from './vat-periods.js';

/** The seven years the Tax Authority's rules keep a document (ADR-277, amended 2026-11-25). */
const IL_RETENTION_YEARS = 7;

/** MUT-741 (ADR-287): the Israel pack, the only one. Version 1.0.0 is the rules as they were when they moved out of the core. */
export const IL_PACK: JurisdictionPack = {
  country: 'IL',
  version: '1.0.0',
  timezone: 'Asia/Jerusalem',
  currency: { base: 'ILS', issuing: ['ILS'], issuingLabel: 'shekels (ILS)' },
  languages: { available: ['he', 'ar', 'en'], default: 'he' },
  taxId: { normalize: normalizeTaxId, scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
  documentTypes: IL_DOCUMENT_TYPES,
  dealer: IL_DEALER,
  vat: {
    rateOn: standardVatRateOn,
    perLineExemption: true,
    periods: { defaultKind: defaultVatPeriodKind, latestEnded: latestEndedVatPeriod, fromKey: vatPeriodFromKey, dueDate: vatFilingDueDate },
  },
  incomeTax: { smallBusinessOn },
  retention: { years: IL_RETENTION_YEARS },
  datedTables: [
    { name: 'vat.standardRate', starts: ISRAEL_STANDARD_VAT_RATES.map((step) => step.from) },
    { name: 'expense.allocationThreshold', starts: ALLOCATION_THRESHOLDS.map((step) => step.from) },
    { name: 'incomeTax.smallBusiness', starts: SMALL_BUSINESS_STEPS.map((step) => step.from) },
  ],
  expense: { allocationNumberRequired, aboveAllocationThreshold, normalizeAllocationNumber },
  clearance: { kind: 'IL_ALLOCATION', needsAllocation, allocationInvoiceId, approvalRequest, allocator, manualAllocator, DEFAULT_MANUAL_ALLOCATION_URL, statusOf },
  statutoryFile: IL_STATUTORY_FILE,
};
