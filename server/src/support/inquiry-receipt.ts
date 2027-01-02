import type { Context } from 'hono';
import type { AttachmentStorage } from '../attachments/storage.js';
import { readOnlyAmong } from '../auth/billing-gate.js';
import { firmRoleOf } from '../auth/firm-roles.js';
import type { AppEnv } from '../auth/middleware.js';
import { profileWriterOf } from '../auth/writability.js';
import { ApiError } from '../errors.js';
import { assertExpenseHoldsReceipts } from '../expenses/receipt-lock.js';
import { completeExpenseReceipt, receiptAudit, startExpenseReceipt, type ReceiptActor, type ReceiptDeps } from '../expenses/receipts-compose.js';
import type { ReceiptReadTrigger } from '../receipts/reading/reader.js';
import type { LedgerStore } from '../repositories/ports.js';
import { usageStampFor } from '../usage/plan-of.js';
import type { ThreadAccess } from './kinds/policy.js';
import type { ConversationThreadRecord } from './records.js';

/**
 * MUT-1563 (ADR-747 d7, Basel 2026-12-23): «إرفاق كإيصال»: the photo a client answers a missing-receipt question with also
 * becomes the expense's receipt, through the owner's own attach (the same start and complete as POST /v1/expenses/{id}/
 * receipts: its checks, its scan meter, its audit). The thread keeps its own file: the object is copied, so deleting the
 * receipt never empties the conversation. Null: it does not apply here, and the file stays in the thread only.
 */
export interface AnswerReceiptOptions {
  reading?: ReceiptReadTrigger | null;
  billingGate: boolean;
}

export async function fileAnswerAsReceipt(
  options: AnswerReceiptOptions & { store: LedgerStore; storage: AttachmentStorage | null; urlTtlSeconds: number },
  c: Context<AppEnv>,
  thread: ConversationThreadRecord,
  access: ThreadAccess,
  fileId: string,
): Promise<{ receiptId: string; undo: () => Promise<void> } | null> {
  const { store, storage } = options;
  if (thread.kind !== 'document_inquiry' || access.side !== 'client' || access.write !== 'open' || thread.closedAt || thread.subjectType !== 'expense' || !thread.reasons.includes('missing_receipt') || !storage) return null;
  const { user, session, via } = c.get('identity');
  const now = c.get('now')();
  const file = await store.support.getThreadFile(fileId);
  // The same refusal the message gives a file that is not this person's READY, unsent one here.
  if (!file || file.threadId !== thread.id || file.uploadedByUserId !== user.id || file.messageId !== null || file.status !== 'READY') throw new ApiError('NOT_FOUND', 'Not found');
  const [organization, expense, membership] = await Promise.all([store.organizations.getById(thread.organizationId), store.expenses.getById(thread.organizationId, thread.subjectId!), store.memberships.find(user.id, thread.organizationId)]);
  if (!organization || !expense || !membership) return null;
  // MUT-2869: the answer goes to the accountant; an unpaid business's expense takes no receipt.
  if ((await readOnlyAmong(store, [organization.id], { now, enforced: options.billingGate })).size > 0) return null;
  assertExpenseHoldsReceipts(expense, organization, firmRoleOf(organization, membership.role), 'attach');
  const writerOfRecord = await profileWriterOf(store, organization.id);
  const actor: ReceiptActor = {
    organization,
    userId: user.id,
    requestId: c.get('requestId'),
    now,
    audit: receiptAudit(store, { organizationId: organization.id, userId: user.id, requestId: c.get('requestId') }),
    usage: () => usageStampFor(store, { organization, principal: { kind: 'session', sessionKind: session?.kind ?? null, delegated: via != null }, actorUserId: user.id, writerOfRecord }, now),
    canUpgrade: c.get('planCheckout'),
    source: session?.kind === 'device' ? 'PHONE' : 'UPLOAD',
  };
  const deps: ReceiptDeps = { store, storage, urlTtlSeconds: options.urlTtlSeconds, reading: options.reading ?? null };
  const { receipt } = await startExpenseReceipt(deps, actor, expense.id, { filename: file.filename, mimeType: file.mimeType, sizeBytes: file.sizeBytes });
  const undo = async () => void (await store.expenseReceipts.softDelete(organization.id, receipt.id, now));
  try {
    await storage.copy(file.storageKey, receipt.storageKey);
    await completeExpenseReceipt(deps, actor, expense.id, receipt.id, { fromThreadId: thread.id });
  } catch (err) {
    await undo();
    throw err;
  }
  return { receiptId: receipt.id, undo };
}
