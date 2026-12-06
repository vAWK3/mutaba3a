import { randomUUID } from 'node:crypto';
import { storageKey } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { FileInvoiceCopyResult, IncomeInvoiceRecord, InvoiceCopyEmailOutcome, InvoiceCopyFile, LedgerStore, UsageStamp } from '../repositories/ports.js';
import { INCOME_INVOICE_EMAILED } from './audit.js';

/**
 * MUT-1297 (ADR-458 decisions 10, 13): an emailed invoice copy's files into To-review items of the invoice inbox, the
 * way an upload's are. Each file is written under the profile's prefix first (`storageKey(org, attachmentId)`, its
 * generation read back), then `invoiceCopies.file` inserts the items, counts one scan each under the cap and moves the
 * row in one transaction. Nothing filed (the cap, or the row moved on): the written files are removed. Filed: one SYSTEM
 * audit per item (ids and size only) and the read is asked for, best effort (the invoice sweep asks again).
 */

export interface CopyDocument {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  sha256: string;
}

export interface EmailIntakeDeps {
  store: LedgerStore;
  storage: AttachmentStorage;
  /** The invoice reader's ask; null (no reader yet) leaves the read to the sweep. */
  requestRead: ((record: IncomeInvoiceRecord) => Promise<void>) | null;
  reportError: (err: unknown) => void;
}

export interface EmailIntakeInput {
  emailId: string;
  organizationId: string;
  uploadedByUserId: string | null;
  documents: readonly CopyDocument[];
  usage: UsageStamp | null;
  from: readonly InvoiceCopyEmailOutcome[];
  at: Date;
}

/** Writes the documents under the profile and returns them as the files a row files. */
export async function writeCopyFiles(storage: AttachmentStorage, organizationId: string, documents: readonly CopyDocument[]): Promise<InvoiceCopyFile[]> {
  const files: InvoiceCopyFile[] = [];
  try {
    for (const doc of documents) {
      const attachmentId = randomUUID();
      const key = storageKey(organizationId, attachmentId);
      await storage.write(key, doc.bytes, doc.mimeType);
      files.push({ id: randomUUID(), attachmentId, storageKey: key, filename: doc.filename, mimeType: doc.mimeType, sizeBytes: doc.bytes.byteLength, contentSha256: doc.sha256, generation: (await storage.head(key))?.generation ?? null });
    }
  } catch (err) {
    await removeCopyFiles(storage, files, () => undefined);
    throw err;
  }
  return files;
}

export async function removeCopyFiles(storage: AttachmentStorage, files: readonly InvoiceCopyFile[], reportError: (err: unknown) => void): Promise<void> {
  for (const f of files) await storage.remove(f.storageKey).catch(reportError);
}

/** After the commit: the audit and the read ask, never a throw. */
export async function afterCopyFiled(deps: EmailIntakeDeps, items: readonly IncomeInvoiceRecord[], emailId: string): Promise<void> {
  for (const item of items) {
    await deps.store.audit
      .append({ organizationId: item.organizationId, actorType: 'SYSTEM', actorId: null, action: INCOME_INVOICE_EMAILED, entityType: 'income_invoice', entityId: item.id, metadata: { copyEmailId: emailId, sizeBytes: item.sizeBytes }, requestId: null })
      .catch(deps.reportError);
    if (deps.requestRead) await deps.requestRead(item).catch(deps.reportError);
  }
}

/** The filing of an email's attachments (metered). */
export async function fileCopyDocuments(deps: EmailIntakeDeps, input: EmailIntakeInput): Promise<FileInvoiceCopyResult> {
  const files = await writeCopyFiles(deps.storage, input.organizationId, input.documents);
  let result: FileInvoiceCopyResult;
  try {
    result = await deps.store.invoiceCopies.file({ emailId: input.emailId, organizationId: input.organizationId, uploadedByUserId: input.uploadedByUserId, files, usage: input.usage, from: input.from }, input.at);
  } catch (err) {
    await removeCopyFiles(deps.storage, files, deps.reportError);
    throw err;
  }
  if (result.kind !== 'filed') {
    await removeCopyFiles(deps.storage, files, deps.reportError);
    return result;
  }
  await afterCopyFiled(deps, result.items, input.emailId);
  return result;
}

/** The no-attachment email's body as one unread item (unmetered; its read FAILED `no_attachment`, never sent to OCR). */
export async function fileCopyBody(deps: EmailIntakeDeps, input: Omit<EmailIntakeInput, 'documents' | 'usage'> & { document: CopyDocument }): Promise<FileInvoiceCopyResult> {
  const [file] = await writeCopyFiles(deps.storage, input.organizationId, [input.document]);
  let result: FileInvoiceCopyResult;
  try {
    result = await deps.store.invoiceCopies.fileUnread({ emailId: input.emailId, organizationId: input.organizationId, uploadedByUserId: input.uploadedByUserId, file: file!, from: input.from }, input.at);
  } catch (err) {
    await removeCopyFiles(deps.storage, [file!], deps.reportError);
    throw err;
  }
  if (result.kind !== 'filed') {
    await removeCopyFiles(deps.storage, [file!], deps.reportError);
    return result;
  }
  // Audited like any emailed item; no read to ask for.
  await afterCopyFiled({ ...deps, requestRead: null }, result.items, input.emailId);
  return result;
}
