import type { EventPush, EventPushResult } from '../push/event-push.js';
import type { LedgerStore } from '../repositories/ports.js';
import { receiptBellTarget } from './bell-target.js';

/** MUT-617, MUT-2606: the uploader hears a read finished. The push names the profile, and the receipt when it stands alone. */
export async function sendReceiptsReady(
  deps: { store: Pick<LedgerStore, 'expenseReceipts'>; eventPush: EventPush },
  read: { receiptId: string; organizationId: string; uploaderUserId: string },
  now: Date,
): Promise<EventPushResult> {
  const [receipt] = await deps.store.expenseReceipts.forBell([read.receiptId]);
  const { receiptId } = receipt ? receiptBellTarget(receipt) : { receiptId: undefined };
  return deps.eventPush.send(read.uploaderUserId, 'receipts_ready', { eventKey: read.receiptId, data: { screen: 'receipts', profileId: read.organizationId, ...(receiptId ? { receiptId } : {}) } }, now);
}
