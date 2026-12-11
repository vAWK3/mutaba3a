import type { ResolverDeps } from '../../accountant-messages/recipients.js';
import type { ConversationThreadRecord } from '../records.js';
import { accountantSideOf, routedSideOf } from './accountant-side.js';
import type { ThreadAccess, ThreadKindPolicy } from './policy.js';

/**
 * MUT-1711 (ADR-508 §4): an accountant and a client profile's conversation.
 *
 *   - Every owner of the profile (the owners the broadcast reaches: `memberships.listOwnersOf`) reads and writes it.
 *   - The accountant (`counterpartyUserId`) reads and writes while `accountantSideOf` names them (an ACTIVE grant, the
 *     book readable). Otherwise 404: a grant that ended takes the thread away from them.
 *   - When the accountant is no longer on the accountant side (grant ended, book not readable, account deleted), the
 *     owners keep the thread read-only: a write answers 409 THREAD_ENDED. Nothing is deleted.
 *   - Anyone else: 404.
 * A block (403 THREAD_BLOCKED) is a rule of writing, not of access: kinds/accountant-rules.ts.
 */
export const ACCOUNTANT_POLICY: ThreadKindPolicy<ConversationThreadRecord, ResolverDeps> = {
  kind: 'accountant',
  access: async (deps, thread, userId, now): Promise<ThreadAccess | null> => {
    if (thread.kind !== 'accountant') return null;
    if (thread.counterpartyUserId !== null && thread.counterpartyUserId === userId) {
      return (await accountantSideOf(deps, thread.organizationId, now)).includes(userId) ? { side: 'accountant', write: 'open' } : null;
    }
    // MUT-1550: the office's account manager (or an owner while none) opens and answers its client's conversation.
    if (thread.counterpartyUserId !== null && (await routedSideOf(deps, thread.organizationId, now)).some((r) => r.userId === userId && r.to !== 'holder')) {
      return { side: 'accountant', write: 'open' };
    }
    const owners = await deps.store.memberships.listOwnersOf([thread.organizationId]);
    if (!owners.some((o) => o.organizationId === thread.organizationId && o.userId === userId)) return null;
    const live = thread.counterpartyUserId !== null && (await accountantSideOf(deps, thread.organizationId, now)).includes(thread.counterpartyUserId);
    return { side: 'client', write: live ? 'open' : 'ended' };
  },
};

/** The owners of the thread's profile: the client side, every one of whom reads it. */
export async function clientSideOf(deps: Pick<ResolverDeps, 'store'>, organizationId: string): Promise<string[]> {
  const owners = await deps.store.memberships.listOwnersOf([organizationId]);
  return [...new Set(owners.filter((o) => o.organizationId === organizationId).map((o) => o.userId))];
}
