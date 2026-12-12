import { randomUUID } from 'node:crypto';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { IsoDate } from '../dates.js';
import type { OcrLine } from '../receipts/extract/types.js';
import type { ChequeIntakeClass, ChequeIntakeFields, ExpenseReceiptRecord, LedgerStore } from '../repositories/ports.js';
import { classifyDirection, DIRECTION_THRESHOLDS, type DirectionThresholds, type ReadDirection } from './read/direction.js';
import { extractCheque, isCheque, type ChequeFields } from './read/extract.js';
import { ownIdentity, saveChequeFile } from './read/reader.js';
import { NO_MATCH, suggestMatch } from './read/suggest.js';

/**
 * MUT-1483 (epic MUT-1401, cheques.md C10): a document that arrived by email and reads as a cheque is filed by its
 * direction instead of as an expense receipt. The receipts' reader hands its OCR lines here (CHEQUES on, source EMAIL);
 * a cheque is kept as a `ChequeIntake` (RECEIVED waits in To confirm, ISSUED for the Out side, UNSORTED for the person
 * to sort) and its receipt row is removed from To review. Nothing creates money here: the person's confirm does
 * (`POST /v1/cheques/to-confirm/{id}/confirm`, MUT-1443's write path). Never logs a field.
 */

export interface ChequeIntakeDeps {
  /** The unguarded store: the intake is a job, not a person's request. */
  store: LedgerStore;
  storage: AttachmentStorage;
  /** Config (data): the bench run sets the defaults (ADR-526). */
  thresholds?: DirectionThresholds;
  now: () => Date;
  /** `cheque_filed` (docs/analytics/events.json `serverEvents`): once per cheque filed, never a value. */
  onFiled?: (event: { direction: Lowercase<ReadDirection> }) => void;
}

const CLASS_OF: Record<ReadDirection, ChequeIntakeClass> = { RECEIVED: 'CHEQUE_RECEIVED', ISSUED: 'CHEQUE_ISSUED', UNSORTED: 'UNSORTED' };

/** The wire-free copy of what was read: only the fields it found. */
export function intakeFieldsOf(fields: ChequeFields): ChequeIntakeFields {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as ChequeIntakeFields;
}

/**
 * Files the emailed cheque. True when the document was a cheque and is now an intake (its receipt row removed); false
 * when it is not one (the caller reads it as a receipt, unchanged). A repeat for the same receipt files nothing twice.
 */
export async function fileEmailedCheque(deps: ChequeIntakeDeps, receipt: ExpenseReceiptRecord, lines: readonly OcrLine[], bytes: Uint8Array): Promise<boolean> {
  if (!isCheque(lines)) return false;
  const { store, now } = deps;
  const organization = await store.organizations.getById(receipt.organizationId);
  if (!organization) return false;

  const fields = extractCheque({ lines });
  const verdict = classifyDirection(fields, await ownIdentity(store, organization), deps.thresholds ?? DIRECTION_THRESHOLDS);
  // A cheque of the profile's own is paid out, not owed in: no customer to suggest for it.
  const match = verdict.direction === 'ISSUED' ? NO_MATCH : await suggestMatch(store, organization.id, fields);
  const imageFileId = await saveChequeFile(
    { attachments: store.attachments, storage: deps.storage, now },
    { organizationId: organization.id, bytes, mimeType: receipt.mimeType, filename: receipt.filename, requestId: receipt.requestId ?? null },
  );
  const at = now();
  const { record, created } = await store.chequeIntakes.create(
    {
      organizationId: organization.id,
      receiptId: receipt.id,
      inboundEmailId: receipt.inboundEmailId ?? null,
      classifiedAs: CLASS_OF[verdict.direction],
      fields: intakeFieldsOf(fields),
      directionScore: Math.round(verdict.score * 100) / 100,
      paymentAccountId: verdict.paymentAccountId,
      customerId: match.customerId,
      receivableId: match.receivableId,
      imageFileId,
      readId: randomUUID(),
      receivedOn: receipt.receivedOn as IsoDate,
    },
    at,
  );
  // The receipt row leaves To review: this document is a cheque now. Its file stays with the receipt row until purge.
  await store.expenseReceipts.softDelete(organization.id, receipt.id, at);
  if (created) {
    deps.onFiled?.({ direction: verdict.direction.toLowerCase() as Lowercase<ReadDirection> });
    await store.audit.append({
      organizationId: organization.id,
      actorType: 'SYSTEM',
      actorId: null,
      action: 'cheque_intake.filed',
      entityType: 'cheque_intake',
      entityId: record.id,
      metadata: { classifiedAs: record.classifiedAs, receiptId: receipt.id, ...(receipt.inboundEmailId ? { inboundEmailId: receipt.inboundEmailId } : {}) },
      requestId: receipt.requestId ?? null,
    });
  }
  return true;
}
