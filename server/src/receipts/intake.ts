import { randomUUID } from 'node:crypto';
import { receiptStorageKey } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { ExpenseReceiptRecord, FileInboundEmailResult, InboundEmailMode, LedgerStore, Organization, ReceiptReadRequest, ReceiptSuggestion, UsageStamp } from '../repositories/ports.js';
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
 * MUT-1136 (AC19): the upload `/complete` path shares the parts of this that are the same for every channel: the read
 * decision made before the receipt is saved READY (`decideRead`) and what follows it (`afterReceiptReady`: the audit
 * and the read ask). What stays per channel is what differs by nature: an upload verifies the client's PUT and flips
 * its PENDING_UPLOAD row under the SCAN meter (expenses/receipts-compose.ts); an email inserts READY rows under the
 * EMAIL_RECEIPT meter in one transaction (`intakeDocuments`). MUT-1084 (WhatsApp) calls `intakeDocuments`.
 */

/** Whether the server reads this receipt, decided before it is saved READY and stored in the same write (MUT-441 R10 #5). */
export async function decideRead(reading: ReceiptReadTrigger | null | undefined, receipt: ExpenseReceiptRecord): Promise<ReceiptReadRequest | null> {
  return reading ? reading.decide(receipt) : null;
}

/**
 * After a receipt is READY, whatever the channel: its audit line, then the ask for its read (a job named after the
 * receipt, so a repeat is deduped). With `reportError` neither step can throw (a job's: the receipt is filed whatever
 * happens here); without it a failure surfaces to the person's request, as an upload's complete always has.
 */
export async function afterReceiptReady(
  deps: { reading?: ReceiptReadTrigger | null | undefined; reportError?: ((err: unknown) => void) | undefined },
  receipt: ExpenseReceiptRecord,
  at: Date,
  audit: () => Promise<unknown>,
): Promise<void> {
  const run = (work: () => Promise<unknown>): Promise<unknown> => (deps.reportError ? work().catch(deps.reportError) : work());
  await run(audit);
  await run(async () => deps.reading?.requested(receipt, at));
}

export interface IntakeDocument {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  /** MUT-1092's contentSha256, set at once (no hash job needed): SHA-256 hex of `bytes`, or of the attached HTML page they were drawn from (ADR-783, MUT-2593). */
  sha256: string;
  /** MUT-1074: fields read from an email body (source `rules`), stored on the receipt before its read; the reader only fills what is still empty. */
  suggested?: ReceiptSuggestion | null;
  /** MUT-1078: the layout hash of an email body's HTML; a file's is read from its text. */
  layoutHash?: string | null;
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
  /** MUT-1078: the original sender's domain (the fingerprint's first part); null when it didn't parse. */
  senderDomain?: string | null;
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
    const read = await decideRead(deps.reading, provisional);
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
  for (const [i, filed] of result.receipts.entries()) {
    let receipt = filed;
    const suggested = input.documents[i]?.suggested;
    if (suggested) {
      const set = await deps.store.expenseReceipts.setSuggested(organization.id, receipt.id, receipt.version, suggested).catch((err: unknown) => (deps.reportError(err), null));
      if (set && set.kind === 'updated') receipt = set.record;
    }
    await deps.store.expenseReceipts.setFingerprint(receipt.id, { domain: input.senderDomain ?? 'email', layoutHash: input.documents[i]?.layoutHash ?? null }).catch(deps.reportError);
    await afterReceiptReady(deps, receipt, at, () =>
      deps.store.audit.append({
        organizationId: organization.id,
        actorType: 'SYSTEM',
        actorId: null,
        action: 'expense_receipt.added',
        entityType: 'expense_receipt',
        entityId: receipt.id,
        metadata: { source: 'email', mode: input.mode.toLowerCase(), sizeBytes: receipt.sizeBytes, inboundEmailId: input.inboundEmailId },
        requestId: input.requestId,
      }),
    );
  }
  return result;
}
