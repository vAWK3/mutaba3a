import { effectiveFieldsOf, WALK_IN_TYPES, type EffectiveFields } from '../income-invoices/fields.js';
import type { ExpenseReceiptRecord, IncomeInvoiceRecord, InboxEntryRecord } from '../repositories/ports.js';
import type { ReviewMissing } from './types.js';

/** The documents that state their VAT (approve.ts `TAX_DOCUMENTS`) . */
const TAX_DOCUMENTS: ReadonlySet<string> = new Set(['TAX_INVOICE', 'INVOICE_RECEIPT']);

/**
 * MUT-1489 (plan review note 1): what each source's own approval refuses, as the To review row's `missing`. The rows ask
 * the same questions the approval does, so a row with `missing = []` approves and a code is a refusal's reason; the
 * table test in `__tests__/review-gaps.test.ts` holds both sides to this.
 *
 * Receipts: an approval records an expense, which needs a date, an amount and its currency (`CreateExpenseRequest`);
 * the reader's vendor is the one soft gap (an approval records none), kept as PARTY so the row names it, and a bulk
 * confirm still refuses it.
 */
export function receiptGaps(receipt: Pick<ExpenseReceiptRecord, 'suggested'>): ReviewMissing[] {
  const read = receipt.suggested;
  const missing: ReviewMissing[] = [];
  if (!read?.totalMinor?.value || !read.currency?.value) missing.push('AMOUNT');
  if (!read?.date?.value) missing.push('DATE');
  if (!read?.vendorName?.value) missing.push('PARTY');
  return missing;
}

/** An invoice copy's approval (`income-invoices/approve.ts` `prepareItem`) needs its number, date, currency, gross, and for a tax document its VAT; the direction is its document type. */
export function invoiceGaps(record: Pick<IncomeInvoiceRecord, 'read' | 'docType' | 'edited'>, fields: EffectiveFields = effectiveFieldsOf(record)): ReviewMissing[] {
  const missing: ReviewMissing[] = [];
  if (!fields.docType) missing.push('DIRECTION');
  if (!fields.grossMinor || !fields.currency || (fields.docType !== null && TAX_DOCUMENTS.has(fields.docType) && !fields.vatMinor)) missing.push('AMOUNT');
  if (!fields.documentDate) missing.push('DATE');
  if (!fields.number) missing.push('NUMBER');
  // An Owed needs a client (`find_or_create`: a name or a registration number); a walk-in sale needs none.
  if (fields.docType !== null && !WALK_IN_TYPES.has(fields.docType) && !fields.billedToName && !fields.billedToRegistrationNo) missing.push('PARTY');
  return missing;
}

/** An unsorted entry already says its kind, amount and day; it lacks only the profile it belongs to. */
export function inboxEntryGaps(entry: Pick<InboxEntryRecord, 'id'>): ReviewMissing[] {
  void entry;
  return ['PROFILE'];
}
