import type { ReceiptDocumentKind } from '../../repositories/ports.js';
import type { HomeContext } from '../context.js';

/** The business Home's Received section shows the newest five filed receipts. */
export const HOME_RECEIVED = 5;

export interface HomeReceived {
  id: string;
  kind: ReceiptDocumentKind | null;
  /** The vendor on the receipt (what the person approved, else what the reader suggested). */
  party: string | null;
  receivedOn: string;
}

/** MUT-2163: the newest filed receipts, newest upload first. Never an amount. */
export async function homeReceived(ctx: HomeContext): Promise<HomeReceived[]> {
  const { store, organization } = ctx;
  const page = await store.expenseReceipts.list(organization.id, { filingStatus: 'FILED' }, { limit: HOME_RECEIVED, cursor: null });
  return page.items.map((r) => ({
    id: r.id,
    kind: r.documentKind ?? null,
    party: r.approved?.vendor?.trim() || r.suggested?.vendorName?.value.trim() || null,
    receivedOn: r.receivedOn,
  }));
}
