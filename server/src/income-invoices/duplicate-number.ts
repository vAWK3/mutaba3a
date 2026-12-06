import type { IncomeInvoiceRecord, LedgerStore } from '../repositories/ports.js';
import { INCOME_INVOICE_CLOSED_DUPLICATE } from './audit.js';
import { effectiveFieldsOf } from './fields.js';

/**
 * MUT-1297 (ADR-458 decision 6, third layer): the same document number arriving twice by email keeps one item. Run when
 * an emailed item's read ends (OCR, then again after the AI read filled a number). Another live item of the profile with
 * the same document type and normalised number (`readNumber`), or a live external invoice with that number (MUT-647),
 * that is older closes this one: Discarded, `discardReason DUPLICATE`, `duplicateOf` the item (null for an external
 * invoice). A newer emailed item no person has touched is closed instead, so two reads that end in either order keep the
 * older. An upload is never closed here (MUT-509 flags it); approval's DOCUMENT_NUMBER_EXISTS still guards everything.
 * Returns whether this item was closed. Each close is audited (SYSTEM, ids only).
 */

/** A closed duplicate's file is kept as long as any discarded item's. */
export const DUPLICATE_FILE_RETENTION_MS = 30 * 24 * 60 * 60_000;

const olderThan = (a: Pick<IncomeInvoiceRecord, 'createdAt' | 'id'>, b: Pick<IncomeInvoiceRecord, 'createdAt' | 'id'>): boolean =>
  a.createdAt.getTime() < b.createdAt.getTime() || (a.createdAt.getTime() === b.createdAt.getTime() && a.id < b.id);

export async function closeDuplicateNumber(store: LedgerStore, record: IncomeInvoiceRecord, at: Date): Promise<boolean> {
  if (record.source !== 'EMAIL' || record.status !== 'TO_REVIEW' || !record.readNumber || !record.docType) return false;
  const purgeAfter = new Date(at.getTime() + DUPLICATE_FILE_RETENTION_MS);
  const close = async (id: string, duplicateOf: string | null): Promise<boolean> => {
    if (!(await store.incomeInvoices.closeAsDuplicate(id, duplicateOf, at, purgeAfter))) return false;
    await store.audit.append({ organizationId: record.organizationId, actorType: 'SYSTEM', actorId: null, action: INCOME_INVOICE_CLOSED_DUPLICATE, entityType: 'income_invoice', entityId: id, metadata: { duplicateOf }, requestId: null });
    return true;
  };

  const others = await store.incomeInvoices.sameNumber(record.organizationId, { docType: record.docType, readNumber: record.readNumber, excludeId: record.id });
  const older = others.find((o) => olderThan(o, record));
  if (older) return close(record.id, older.id);
  const number = effectiveFieldsOf(record).number;
  if (number) {
    const facts = await store.incomeInvoices.matchFacts(record.organizationId, { number, receivableIds: [], paymentIds: [], customerIds: [] });
    if (facts.sameNumber) return close(record.id, null);
  }
  for (const newer of others) if (newer.source === 'EMAIL') await close(newer.id, record.id);
  return false;
}
