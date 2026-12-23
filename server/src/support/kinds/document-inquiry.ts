import type { ResolverDeps } from '../../accountant-messages/recipients.js';
import type { ConversationThreadRecord, InquiryState, SupportMessageRecord } from '../records.js';
import { clientSideOf } from './accountant.js';
import { accountantSideOf, routedSideOf } from './accountant-side.js';
import type { ThreadAccess, ThreadKindPolicy } from './policy.js';

/**
 * MUT-1563 (ADR-747 d1, d3): a question about one record. The client side is every owner of the profile; the accountant
 * side is whoever is on the profile's accountant side now (the asker, another grant holder, the routed account manager or
 * office owner), since one open question per record is theirs together. Once nobody is on that side the owners keep it
 * read-only; the former accountant gets 404. Closed is a rule of writing (409 INQUIRY_CLOSED), not of access.
 */
export const DOCUMENT_INQUIRY_POLICY: ThreadKindPolicy<ConversationThreadRecord, ResolverDeps> = {
  kind: 'document_inquiry',
  access: async (deps, thread, userId, now): Promise<ThreadAccess | null> => {
    if (thread.kind !== 'document_inquiry') return null;
    const side = await inquirySideOf(deps, thread.organizationId, now);
    if (side.has(userId)) return { side: 'accountant', write: 'open' };
    if (!(await clientSideOf(deps, thread.organizationId)).includes(userId)) return null;
    return { side: 'client', write: side.size > 0 ? 'open' : 'ended' };
  },
};

/** Who may ask, answer and close for the accountant on this profile now. */
export async function inquirySideOf(deps: ResolverDeps, organizationId: string, now: Date): Promise<Set<string>> {
  const [holders, routed] = await Promise.all([accountantSideOf(deps, organizationId, now), routedSideOf(deps, organizationId, now)]);
  return new Set([...holders, ...routed.map((r) => r.userId)]);
}

/** ADR-747 d4: derived from the close and from who wrote last. */
export function inquiryStateOf(thread: Pick<ConversationThreadRecord, 'closedAt'>, messages: readonly Pick<SupportMessageRecord, 'authorKind'>[]): InquiryState {
  if (thread.closedAt) return 'closed';
  return messages.findLast((m) => m.authorKind !== 'system')?.authorKind === 'person' ? 'answered' : 'open';
}
