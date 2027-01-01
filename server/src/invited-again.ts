import { ApiError } from './errors.js';
import { MEMBER_REMOVED_ACTION } from './firm.js';
import type { LedgerStore, MembershipRole } from './repositories/ports.js';
import type { EarlierAccessChoice } from './schemas.js';

export type { EarlierAccessChoice };

/**
 * MUT-2781 (ADR-835): someone invited again gets the role in the new invitation and nothing else. The three invite routes
 * (staff, co-owner, accountant) ask here. `earlierAccess` mirrors the Team service (contract 0.30.0): ASK refuses with
 * what the person had, so the inviter reads it first; left out means NEW_ONLY, so an older app is never stopped.
 * Only a route that has already authorized the inviter may call this, and it answers from this business's own records
 * alone: an address with no account and one that was never here answer the same.
 */
export interface EarlierAccess {
  role: MembershipRole | 'ACCOUNTANT';
  from: Date | null;
  until: Date | null;
  /** Whose access it was; an accountant may have accepted with another account than the address invited. */
  userId: string | null;
}

/** The invite's audit row, with what was chosen when the person had been here before. */
export function withAuditMetadata<T extends { metadata?: Record<string, unknown> | null }>(event: T, extra: Record<string, unknown>): T {
  return { ...event, metadata: { ...(event.metadata ?? {}), ...extra } };
}

interface Asked {
  organizationId: string;
  email: string;
}

/** What the address had here and no longer has; null for someone who has access now, or never did. */
async function earlierAccessOf(store: LedgerStore, { organizationId, email }: Asked): Promise<EarlierAccess | null> {
  const user = await store.users.findByEmail(email);
  let left: EarlierAccess | null = null;
  if (user) {
    const membership = await store.memberships.find(user.id, organizationId);
    if (membership) return null;
    // A row the Team gate hides (team-access.ts): removed in the team, still here.
    const kept = (await store.memberships.listByOrganization(organizationId)).find((m) => m.userId === user.id);
    if (kept) return { role: kept.role, from: kept.createdAt, until: null, userId: user.id };
    left = await removedMember(store, organizationId, user.id);
  }
  if ((await store.accountantGrants.listByOrganization(organizationId)).some((g) => g.inviteEmail === email)) return null;
  const grant = await store.accountantGrants.lastEnded(organizationId, email);
  const accountant: EarlierAccess | null = grant ? { role: 'ACCOUNTANT', from: grant.acceptedAt, until: grant.revokedAt, userId: grant.accountantUserId } : null;
  if (!left || !accountant) return left ?? accountant;
  return (accountant.until?.getTime() ?? 0) > (left.until?.getTime() ?? 0) ? accountant : left;
}

async function removedMember(store: LedgerStore, organizationId: string, userId: string): Promise<EarlierAccess | null> {
  const page = { limit: 100, cursor: null };
  const own = (await store.audit.list(organizationId, { entityType: 'user', entityId: userId }, page)).items;
  const removal = own.filter((e) => e.action === MEMBER_REMOVED_ACTION || e.action === 'membership.revoked').at(-1);
  const role = removal?.metadata?.role;
  if (!removal || (role !== 'OWNER' && role !== 'BOOKKEEPER' && role !== 'SUBMITTER')) return null;
  const accepted = (await store.audit.list(organizationId, { action: 'invitation.accepted' }, page)).items.filter((e) => e.actorId === userId);
  const joined = [...accepted, ...own.filter((e) => e.action === 'membership.granted')].map((e) => e.createdAt.getTime());
  return { role, from: joined.length ? new Date(Math.min(...joined)) : null, until: removal.createdAt, userId };
}

/**
 * Before an invite is sent. Throws the ASK refusal; else returns what the invite's audit row records (who and when are the
 * row's own actor and time; `kept` is what came back: nothing), or {} for someone new. A membership the team already ended
 * is ended here too, so accepting makes a new one with the invited role instead of finding the old one.
 */
export async function invitedAgain(
  store: LedgerStore,
  input: Asked & { choice: EarlierAccessChoice | undefined; actorId: string; requestId: string | null; at: Date },
): Promise<Record<string, unknown>> {
  const earlier = await earlierAccessOf(store, input);
  if (!earlier) return {};
  const dates = { from: earlier.from?.toISOString() ?? null, until: earlier.until?.toISOString() ?? null };
  if (input.choice === 'ASK') {
    throw new ApiError('CONFLICT', 'This person had access to this business before', { reason: 'EARLIER_ACCESS', role: earlier.role, ...dates });
  }
  const user = await store.users.findByEmail(input.email);
  if (user && earlier.until === null && (await store.memberships.listByOrganization(input.organizationId)).some((m) => m.userId === user.id)) {
    await store.memberships.removeMember({
      organizationId: input.organizationId,
      userId: user.id,
      at: input.at,
      byTeam: true,
      audit: { organizationId: input.organizationId, actorType: 'USER', actorId: input.actorId, action: MEMBER_REMOVED_ACTION, entityType: 'user', entityId: user.id, metadata: { reason: 'team_removed' }, requestId: input.requestId },
    });
  }
  // A receipts address paused when the access ended stays paused: a removal marks it, an accountant's ended grant does not.
  if (earlier.userId) await store.receiptEmailSenders.pauseRemoved({ organizationId: input.organizationId, userId: earlier.userId, at: input.at });
  return { earlierAccess: input.choice ?? 'NEW_ONLY', earlierRole: earlier.role, earlierFrom: dates.from, earlierUntil: dates.until, kept: [] };
}
