import { randomUUID } from 'node:crypto';
import { checkFile, storageKey } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { ApiError } from '../errors.js';
import { effectiveFieldsOf } from '../income-invoices/fields.js';
import { DISCARDED_FILE_RETENTION_MS } from '../routes/income-invoices.js';
import type { ExpenseReceiptRecord, IncomeInvoiceDocType, IncomeInvoiceRecord, JsonObject, LedgerStore, Organization, SuggestedField } from '../repositories/ports.js';

/**
 * MUT-1490 (MUT-1444 plan decision 5): re-routing between the receipts library and the invoice inbox, and an invoice
 * copy to another profile, without uploading again. The file is copied once inside the bucket, what was read and what the
 * person corrected travel, and the old record leaves in the same breath. The scan is metered once (never again on a route:
 * `usage` is null), and the copy is checked for malware again as a new object.
 */
export interface RerouteDeps {
  store: LedgerStore;
  storage: AttachmentStorage;
  /** Whether files are scanned here; an infected one is never copied. */
  scanning: boolean;
}

export interface RerouteActor {
  organization: Organization;
  userId: string;
  now: Date;
}

const field = <T>(value: T | null | undefined, source: SuggestedField<T>['source'] = 'ocr'): SuggestedField<T> | null => (value === null || value === undefined ? null : { value, source, confidence: 1 });

/** What a receipt read, as an invoice copy's reading: the person's own totals; the printed vendor is the other party. */
function invoiceReadOf(receipt: ExpenseReceiptRecord, docType: IncomeInvoiceDocType): JsonObject {
  const s = receipt.suggested;
  const asField = <T>(f: SuggestedField<T> | undefined): SuggestedField<T> | null => (f ? { value: f.value, source: f.source, confidence: f.confidence } : null);
  return {
    readerVersion: s?.readerVersion ?? 'receipt-reroute',
    number: asField(s?.documentNumber),
    documentDate: asField(s?.date) ?? field(receipt.receivedOn, 'rules'),
    dueDate: null,
    currency: asField(s?.currency),
    netMinor: null,
    vatMinor: asField(s?.vatMinor),
    grossMinor: asField(s?.totalMinor),
    vatRateBasisPoints: asField(s?.vatRateBasisPoints),
    docType: field(docType, 'rules'),
    billedTo: { name: asField(s?.vendorName), registrationNo: asField(s?.registrationNo) },
    issuer: { name: null, registrationNo: null },
    billToYou: false,
    rateUnusual: false,
    draft: false,
    copy: false,
  } as unknown as JsonObject;
}

async function copyOf(deps: RerouteDeps, from: { storageKey: string; sizeBytes: number; mimeType: string; scanInfected: boolean }, to: string): Promise<void> {
  if (deps.scanning && from.scanInfected) throw new ApiError('CONFLICT', 'This file did not pass the malware check', { reason: 'FILE_INFECTED' });
  if (!(await deps.storage.head(from.storageKey))) throw new ApiError('CONFLICT', 'The file is missing', { reason: 'FILE_MISSING' });
  await deps.storage.copy(from.storageKey, to);
}

/**
 * A To-review receipt becomes a To-review invoice copy on the same profile (money in). The copy is read already (the
 * receipt's reading), not read again; the receipt is deleted, its file removed. A failure before the receipt is gone leaves
 * it where it was and takes the copy back.
 */
export async function receiptToInvoiceCopy(deps: RerouteDeps, actor: RerouteActor, receipt: ExpenseReceiptRecord, docType: IncomeInvoiceDocType = 'RECEIPT'): Promise<IncomeInvoiceRecord> {
  const { store, storage } = deps;
  const orgId = actor.organization.id;
  if (!checkFile({ filename: receipt.filename, mimeType: receipt.mimeType, sizeBytes: receipt.sizeBytes }).ok) throw new ApiError('VALIDATION_FAILED', 'The file cannot be an invoice copy', { reason: 'FILE_NOT_ACCEPTED' });
  const id = randomUUID();
  const attachmentId = randomUUID();
  const key = storageKey(orgId, attachmentId);
  await copyOf(deps, { storageKey: receipt.storageKey, sizeBytes: receipt.sizeBytes, mimeType: receipt.mimeType, scanInfected: receipt.scanStatus === 'INFECTED' }, key);
  const undo = async () => {
    await storage.remove(key).catch(() => undefined);
  };
  try {
    const { generation } = await verifyUploadedObject(storage, { storageKey: key, sizeBytes: receipt.sizeBytes, mimeType: receipt.mimeType });
    // No hash of the bytes here (they never pass through this process): the receipt's own when it has one, else a stable stand-in of its id.
    const contentSha256 = receipt.contentSha256 ?? `${receipt.id.replace(/-/g, '')}${attachmentId.replace(/-/g, '')}`;
    await store.incomeInvoices.startUploads({ organizationId: orgId, uploadedByUserId: actor.userId, uploadBatchId: null, files: [{ id, attachmentId, storageKey: key, filename: receipt.filename, mimeType: receipt.mimeType, sizeBytes: receipt.sizeBytes, contentSha256 }], at: actor.now });
    const completed = await store.incomeInvoices.complete({ organizationId: orgId, id, at: actor.now, generation, usage: null });
    if (completed.kind !== 'ready') throw new ApiError('CONFLICT', 'The copy could not be completed', { reason: 'REROUTE_FAILED' });
    await store.incomeInvoices.finishRead(id, { status: 'DONE', read: invoiceReadOf(receipt, docType), docType, billToYou: false, readerVersion: 'receipt-reroute' }, actor.now);
    const gone = await store.expenseReceipts.softDelete(orgId, receipt.id, actor.now);
    if (!gone) throw new ApiError('CONFLICT', 'This item changed', { reason: 'REVIEW_ITEM_CHANGED' });
  } catch (err) {
    await store.incomeInvoices.discard(orgId, id, actor.now, new Date(actor.now.getTime() + DISCARDED_FILE_RETENTION_MS)).catch(() => undefined);
    await undo();
    throw err;
  }
  await storage.remove(receipt.storageKey).catch(() => undefined);
  const made = await store.incomeInvoices.getById(orgId, id);
  if (!made) throw new ApiError('CONFLICT', 'The copy could not be completed', { reason: 'REROUTE_FAILED' });
  return made;
}

/**
 * A To-review invoice copy moves to another profile of the person's (the caller has checked the target takes invoice
 * copies and that they own it): the file is copied under the target, the reading and the person's corrections travel, and the
 * old copy is discarded (its file goes after the retention, as any discard). Metered once: the original scan stays counted.
 */
export async function invoiceCopyToProfile(deps: RerouteDeps, actor: RerouteActor, record: IncomeInvoiceRecord, target: Organization): Promise<IncomeInvoiceRecord> {
  const { store, storage } = deps;
  const id = randomUUID();
  const attachmentId = randomUUID();
  const key = storageKey(target.id, attachmentId);
  await copyOf(deps, { storageKey: record.storageKey, sizeBytes: record.sizeBytes, mimeType: record.mimeType, scanInfected: record.scanStatus === 'INFECTED' }, key);
  try {
    const { generation } = await verifyUploadedObject(storage, { storageKey: key, sizeBytes: record.sizeBytes, mimeType: record.mimeType });
    await store.incomeInvoices.startUploads({ organizationId: target.id, uploadedByUserId: actor.userId, uploadBatchId: null, files: [{ id, attachmentId, storageKey: key, filename: record.filename, mimeType: record.mimeType, sizeBytes: record.sizeBytes, contentSha256: record.contentSha256 }], at: actor.now });
    const completed = await store.incomeInvoices.complete({ organizationId: target.id, id, at: actor.now, generation, usage: null });
    if (completed.kind !== 'ready') throw new ApiError('CONFLICT', 'The copy could not be completed', { reason: 'REROUTE_FAILED' });
    const docType = effectiveFieldsOf(record).docType ?? (record.docType && record.docType !== 'UNKNOWN' ? record.docType : null);
    await store.incomeInvoices.finishRead(id, { status: 'DONE', read: (record.read ?? {}) as JsonObject, docType: (record.docType ?? docType ?? 'UNKNOWN') as IncomeInvoiceDocType, billToYou: record.billToYou, readerVersion: record.readerVersion ?? 'reroute' }, actor.now);
    if (record.edited) await store.incomeInvoices.saveEdited(target.id, id, 1, record.edited, actor.now);
    const gone = await store.incomeInvoices.discard(record.organizationId, record.id, actor.now, new Date(actor.now.getTime() + DISCARDED_FILE_RETENTION_MS));
    if (gone.kind !== 'updated') throw new ApiError('CONFLICT', 'This item changed', { reason: 'REVIEW_ITEM_CHANGED' });
  } catch (err) {
    await store.incomeInvoices.discard(target.id, id, actor.now, new Date(actor.now.getTime() + DISCARDED_FILE_RETENTION_MS)).catch(() => undefined);
    await storage.remove(key).catch(() => undefined);
    throw err;
  }
  const made = await store.incomeInvoices.getById(target.id, id);
  if (!made) throw new ApiError('CONFLICT', 'The copy could not be completed', { reason: 'REROUTE_FAILED' });
  return made;
}
