import { heldMoneyRight } from '../auth/money-rights.js';
import { firmRoleOf, roleCell } from '../auth/firm-roles.js';
import type { LedgerStore, Organization, ReceiptEmailSenderRecord } from '../repositories/ports.js';
import { reconcileOf, type TargetAccess } from './senders.js';

/**
 * MUT-1072 (epic MUT-1067): who may point a sender at a profile, and what losing that access does to the senders.
 *
 *   write       a member whose firm role (if roles apply there) may add receipts: OWNER, BOOKKEEPER, SUBMITTER (own)
 *   accountant  no membership, but an ACTIVE accountant grant (MUT-559) while ACCOUNTANT_ACCESS is on. A narrow write
 *               exception to the grant's read-only rule (plan AC12, ADR note): it creates sender rows for that profile
 *               and nothing else, and what they file lands in the owner's To review.
 *   read_only   a member whose role reads receipts only (none today; kept so the copy deck's "read-only" pause has a cause)
 *   none        anything else, a missing profile included
 *
 * Losing access is applied when the senders are next read (GET /v1/receipt-email) and, by MUT-1073, before every
 * filing (`liveSenderAccess`), not by hooks in every membership, grant and profile path: an operator revoke, a co-owner
 * leaving, a role change or a grant ending all take effect at the same point, and a lost write can't slip through a
 * path nobody hooked. A deleted profile takes its senders with it (ON DELETE CASCADE).
 */

export interface AccessOptions {
  accountantAccess: boolean;
  /** MUT-2856 (MALAFAT_MONEY_RIGHTS): somebody who only sees the business's money files nothing into it. */
  moneyRights?: boolean;
}

export type AccessStore = Pick<LedgerStore, 'organizations' | 'memberships' | 'accountantGrants'>;

export async function targetAccessOf(store: AccessStore, userId: string, organizationId: string, options: AccessOptions): Promise<{ access: TargetAccess; organization: Organization | null }> {
  const organization = await store.organizations.getById(organizationId);
  if (!organization) return { access: 'none', organization: null };
  const membership = await store.memberships.find(userId, organizationId);
  if (membership) {
    if (options.moneyRights && heldMoneyRight(membership) === 'SEE') return { access: 'read_only', organization };
    const role = firmRoleOf(organization, membership.role);
    const cell = role ? roleCell('receipts', role) : null;
    return { access: cell === 'none' || cell === 'read' ? 'read_only' : 'write', organization };
  }
  if (options.accountantAccess && (await store.accountantGrants.findActive(userId, organizationId))) return { access: 'accountant', organization };
  return { access: 'none', organization };
}

export type ReconcileStore = AccessStore & Pick<LedgerStore, 'receiptEmailSenders'>;

/**
 * Re-checks one sender's access and pauses or restores it to match. Returns the sender as it now stands. The intake
 * (MUT-1073) files only when this returns a VERIFIED sender.
 */
export async function reconcileSender(store: ReconcileStore, sender: ReceiptEmailSenderRecord, at: Date, options: AccessOptions): Promise<ReceiptEmailSenderRecord> {
  const { access } = await targetAccessOf(store, sender.userId, sender.organizationId, options);
  const decision = reconcileOf(sender, access);
  if (decision.kind === 'pause') return (await store.receiptEmailSenders.disable({ id: sender.id, reason: decision.reason, at })) ?? sender;
  if (decision.kind === 'restore') {
    const restored = await store.receiptEmailSenders.restore({ id: sender.id, at });
    return restored && restored !== 'taken' ? restored : sender;
  }
  return sender;
}

/** The sender for a forward's address, if it may file now: VERIFIED, and its owner can still write to its profile. */
export async function liveSenderFor(store: ReconcileStore, emailKey: string, at: Date, options: AccessOptions): Promise<ReceiptEmailSenderRecord | null> {
  const sender = await store.receiptEmailSenders.findVerifiedByKey(emailKey);
  if (!sender) return null;
  const now = await reconcileSender(store, sender, at, options);
  return now.status === 'VERIFIED' ? now : null;
}
