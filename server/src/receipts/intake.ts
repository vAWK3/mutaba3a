import { randomUUID } from 'node:crypto';
import { receiptStorageKey } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { ExpenseReceiptRecord, FileInboundEmailResult, InboundEmailMode, LedgerStore, Organization, UsageStamp } from '../repositories/ports.js';
import { hardCapOf } from '../usage/caps.js';
import type { ReceiptReadTrigger } from './reading/reader.js';

/**
 * MUT-1073 (plan D6, ticket AC19): the shared intake entry point: documents (bytes the server holds) + their source +
 * a profile + the original they came from, into To-review receipts, metered, then read. The email pipeline calls it;
 * MUT-1084 (WhatsApp) calls the same function with its own original.
 *
 * Order (no network I/O under a database lock): every file is written to its own key first; then ONE transaction
 * (store.inboundEmails.file) inserts the READY receipts, records the usage under the cap, and closes the original; a
 * refusal (cap, or the original already filed) removes the files it wrote. After the commit, never a throw: the audit
 * and the read are best effort, as on the upload `/complete`.
 *
 * Deviation (on MUT-1073): the upload `/complete` path is NOT moved onto this function yet. It differs in what it must
 * do (verify a client's PUT, flip a PENDING_UPLOAD row, count a SCAN) and the move is to be made with its test suite
 * green, which this code-only build can't run. Tracked on the ticket.
 */

export interface IntakeDocument {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  /** SHA-256 hex of `bytes`: MUT-1092's contentSha256, set at once (no hash job needed). */
  sha256: string;
}

export interface IntakeDeps {
  /** The store beneath the guard: the intake is a job, not a person's request. */
  store: LedgerStore;
  storage: AttachmentStorage;
  reading?: ReceiptReadTrigger | null;
  reportError: (err: unknown) => void;
}

export interface IntakeInput {
  organization: Organization;
  /** The original's row (an inbound email today). */
  inboundEmailId: string;
  /** The person the documents are filed for (the sender's owner): the receipts' uploader. */
  uploadedByUserId: string;
  receivedOn: string;
  documents: readonly IntakeDocument[];
  usage: UsageStamp;
  mode: InboundEmailMode;
  from: readonly ('RECEIVED' | 'OVER_CAP')[];
  requestId: string | null;
  at: Date;
}

export async function intakeDocuments(deps: IntakeDeps, input: IntakeInput): Promise<FileInboundEmailResult> {
  const { organization, at } = input;
  const files = input.documents.map((doc) => {
    const id = randomUUID();
    return { id, doc, storageKey: receiptStorageKey(organization.id, id) };
  });
  const generations = new Map<string, string | null>();
  for (const f of files) {
    await deps.storage.write(f.storageKey, f.doc.bytes, f.doc.mimeType);
    // MUT-56 (ADR-381): pinned to the bytes written, as an upload's complete pins its object; the scan sweep then
    // scans exactly these (the receipt starts PENDING and is served only once CLEAN).
    generations.set(f.id, (await deps.storage.head(f.storageKey))?.generation ?? null);
  }
  const removeWritten = async () => {
    for (const f of files) await deps.storage.remove(f.storageKey).catch(deps.reportError);
  };

  let result: FileInboundEmailResult;
  try {
    // reader.decide only reads the uploader and the suggestion: an emailed receipt has an uploader and no suggestion.
    const provisional = { uploadedByUserId: input.uploadedByUserId, suggested: null } as ExpenseReceiptRecord;
    const read = deps.reading ? await deps.reading.decide(provisional) : null;
    result = await deps.store.inboundEmails.file(
      {
        inboundEmailId: input.inboundEmailId,
        organizationId: organization.id,
        uploadedByUserId: input.uploadedByUserId,
        receivedOn: input.receivedOn,
        receipts: files.map((f) => ({ id: f.id, filename: f.doc.filename, mimeType: f.doc.mimeType, sizeBytes: f.doc.bytes.byteLength, storageKey: f.storageKey, contentSha256: f.doc.sha256, objectGeneration: generations.get(f.id) ?? null })),
        read,
        usage: input.usage,
        usageDetail: input.mode,
        cap: hardCapOf(input.usage.plan, 'EMAIL_RECEIPTS', input.usage.caps, input.usage.limits),
        from: input.from,
        requestId: input.requestId,
      },
      at,
    );
  } catch (err) {
    await removeWritten();
    throw err;
  }
  if (result.kind !== 'filed') {
    await removeWritten();
    return result;
  }

  // After the commit: best effort, never a throw.
  for (const receipt of result.receipts) {
    await deps.store.audit
      .append({
        organizationId: organization.id,
        actorType: 'SYSTEM',
        actorId: null,
        action: 'expense_receipt.added',
        entityType: 'expense_receipt',
        entityId: receipt.id,
        metadata: { source: 'email', mode: input.mode.toLowerCase(), sizeBytes: receipt.sizeBytes, inboundEmailId: input.inboundEmailId },
        requestId: input.requestId,
      })
      .catch(deps.reportError);
    await deps.reading?.requested(receipt, at).catch(deps.reportError);
  }
  return result;
}
