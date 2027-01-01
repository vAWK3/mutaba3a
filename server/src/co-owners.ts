import { canCoOwn, ownsProfile, profileOwnerOf, profileTypeOf } from './personal-profile.js';
import type { AuditEventInput, GrantOwnerResult, MembershipRole, Organization, ProfileOwnerEntry, RemoveOwnerInput, RemoveOwnerResult } from './repositories/ports.js';
import { isReviewers } from './reviewers.js';

/**
 * MUT-373 (ADR-163): the co-owner rules both stores share, so the memory store and Postgres refuse, decide and
 * audit identically (the firm.ts pattern). A co-owner is an OWNER member of an owned BUSINESS profile; its creator
 * stays `ownerUserId`.
 */

/** How many people may own one profile, its creator included (design review DR11). A product limit, not configuration. */
export const MAX_PROFILE_OWNERS = 3;

/**
 * MUT-2634: a paid plan has no number of owners. This only stops a runaway: it is what a paid business's invites are
 * checked against, and every accept and operator grant (an invite's seat was checked when it was sent).
 */
export const OWNERS_CEILING = 50;

type CoOwnable = Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'memberSyncAt'>;

/** The ids that own the profile: its creator, then — where it can be co-owned — its other OWNER members. */
export function ownerIdsOf(organization: CoOwnable, members: readonly { userId: string; role: MembershipRole }[]): string[] {
  const creator = profileOwnerOf(organization);
  if (!creator) return [];
  const coOwners = canCoOwn(organization) ? members.filter((m) => m.role === 'OWNER').map((m) => m.userId) : [];
  return [...new Set([creator, ...coOwners])];
}

/** Why a co-owner grant is refused, checked under the row lock before any write, or null. */
export function grantOwnerRefusal(
  organization: CoOwnable,
  existingRole: MembershipRole | null,
  ownerCount: number,
  maxOwners: number,
): Exclude<GrantOwnerResult, { kind: 'granted' } | { kind: 'not_found' }> | null {
  if (organization.personalOwnerUserId) return { kind: 'personal_profile' };
  if (!profileOwnerOf(organization)) return { kind: 'not_co_ownable' };
  if (profileTypeOf(organization) !== 'BUSINESS') return { kind: 'not_business' };
  if (existingRole === 'OWNER') return null;
  if (existingRole) return { kind: 'role_conflict', role: existingRole };
  return ownerCount >= maxOwners ? { kind: 'limit', count: ownerCount } : null;
}

/** What a leave or a removal does, decided from the rows read under the row lock. */
export function removeOwnerDecision(
  organization: CoOwnable,
  input: Pick<RemoveOwnerInput, 'userId' | 'actorId'>,
  actorRole: MembershipRole | null,
  targetRole: MembershipRole | null,
): RemoveOwnerResult {
  if (!actorRole) return { kind: 'not_found' };
  if (!ownsProfile(organization, input.actorId, actorRole)) return { kind: 'not_owner' };
  const creator = profileOwnerOf(organization);
  const leaving = input.userId === input.actorId;
  if (input.userId === creator) return leaving ? { kind: 'creator_cannot_leave' } : { kind: 'not_creator' };
  if (!targetRole || !ownsProfile(organization, input.userId, targetRole)) return { kind: 'not_found' };
  if (!leaving && input.actorId !== creator) return { kind: 'not_creator' };
  return { kind: 'removed', reason: leaving ? 'left' : 'removed' };
}

/** The one audit row a leave or removal commits with (eng review A6: the existing `membership.revoked`, actor USER). */
export function ownerRemovedAudit(input: RemoveOwnerInput, reason: 'left' | 'removed'): AuditEventInput {
  return {
    organizationId: input.organizationId,
    actorType: 'USER',
    actorId: input.actorId,
    action: 'membership.revoked',
    entityType: 'user',
    entityId: input.userId,
    metadata: { reason, role: 'OWNER' },
    requestId: input.requestId,
  };
}

/** Who stands first among a profile's owners: the creator; on a firm nobody created, the named owner (MUT-2651, ADR-792). */
export function mainOwnerOf(organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'firmOwnerUserId'>): string | null {
  return profileOwnerOf(organization) ?? organization.firmOwnerUserId ?? null;
}

/**
 * One profile's owners as the profile responses publish them: the creator first, then co-owners in the order they joined.
 * MUT-2651 (ADR-792): on a firm nobody created, the named owner takes the creator's place. That owner reads the other
 * partners too (closing their account passes the firm on to one); everyone else reads only the named owner, so a
 * partner gains no co-owner row, and with it no Leave the apps offer co-owners.
 */
export function profileOwnersOf(organization: CoOwnable & Pick<Organization, 'firmOwnerUserId'>, entries: readonly ProfileOwnerEntry[], viewerId: string) {
  const creator = profileOwnerOf(organization);
  const main = mainOwnerOf(organization);
  const named = creator ? null : main;
  const all = named !== null && viewerId === named;
  const owners = entries.filter((e) => e.userId === main || all || canCoOwn(organization));
  const ordered = [...owners].sort((a, b) => Number(b.userId === main) - Number(a.userId === main) || a.createdAt.getTime() - b.createdAt.getTime());
  // Design review DR10: a person with no display name is shown by their email, so the name is null rather than blank.
  return ordered.map((e) => ({ userId: e.userId, name: e.displayName.trim() || null, email: e.email, creator: e.userId === main }));
}

// ---- MUT-834 (ADR-387 amendment, epic MUT-1097): the main owner hands the profile over to a co-owner ------------------

/** Why a handover (immediate, or the accept of a requested one) is refused, read under the row lock, or null. */
export type HandoverRefusal =
  /** MUT-2860: the store reviewers' business keeps its owner. */
  | { kind: 'reviewers_business' }
  | { kind: 'managed_in_malafat' }
  | { kind: 'not_co_ownable' }
  /** `fromUserId` is no longer the main owner (a handover elsewhere came first). */
  | { kind: 'not_creator' }
  /** The receiver is not a current co-owner of the profile. */
  | { kind: 'not_co_owner' }
  /** The receiver already owns as many profiles as one person may (MAX_OWNED_PROFILES), where no plan caps them (BAR-76). */
  | { kind: 'profile_limit'; count: number; limit: number }
  /** The receiver's plan has no room for another business (MUT-731 / MUT-734 business caps). */
  | { kind: 'plan_limit'; used: number; cap: number };

export interface HandoverFacts {
  organization: CoOwnable & Pick<Organization, 'id'>;
  /** The main owner handing over; null = the operator, for whoever is the main owner now. */
  fromUserId: string | null;
  toUserId: string;
  /** The receiver's membership role on the profile, or null. */
  toRole: MembershipRole | null;
  /** How many profiles the receiver owns now, their personal one included (`countOwnedBy`). */
  toOwnedCount: number;
  maxOwnedProfiles: number;
  /** The receiver's plan's business cap where one is enforced, else null (`businessCapFor`). */
  businessCap: number | null;
}

/**
 * AC1–AC2: only the main owner hands over, only to a current co-owner, and only where the receiver's caps have room
 * when the handover takes effect, so the shared books never lapse to read-only. Businesses are counted as owned
 * profiles minus the personal one, as POST /v1/profiles counts them.
 */
export function handoverRefusal(facts: HandoverFacts): HandoverRefusal | null {
  const { organization } = facts;
  if (isReviewers(organization.id)) return { kind: 'reviewers_business' };
  if (organization.memberSyncAt !== null) return { kind: 'managed_in_malafat' };
  const creator = profileOwnerOf(organization);
  if (!creator || !canCoOwn(organization)) return { kind: 'not_co_ownable' };
  if (facts.fromUserId !== null && facts.fromUserId !== creator) return { kind: 'not_creator' };
  if (facts.toUserId === creator || facts.toRole !== 'OWNER') return { kind: 'not_co_owner' };
  // BAR-76: a receiver their plan caps is held to the plan's count only; the flat ceiling is for one no plan caps.
  if (facts.businessCap === null) {
    return facts.toOwnedCount >= facts.maxOwnedProfiles ? { kind: 'profile_limit', count: facts.toOwnedCount, limit: facts.maxOwnedProfiles } : null;
  }
  const businesses = Math.max(0, facts.toOwnedCount - 1);
  return businesses >= facts.businessCap ? { kind: 'plan_limit', used: businesses, cap: facts.businessCap } : null;
}

/** Why a handover request (Q2 = B) is refused before any write, or null. Caps are checked at accept, not here (ux D9). */
export function handoverRequestRefusal(facts: {
  organization: CoOwnable & Pick<Organization, 'id'>;
  actorId: string;
  toUserId: string;
  toRole: MembershipRole | null;
  /** A live (PENDING, unexpired) handover request on the profile. */
  pending: boolean;
}): Extract<HandoverRefusal, { kind: 'reviewers_business' | 'managed_in_malafat' | 'not_co_ownable' | 'not_creator' | 'not_co_owner' }> | { kind: 'handover_pending' } | null {
  const { organization } = facts;
  if (isReviewers(organization.id)) return { kind: 'reviewers_business' };
  if (organization.memberSyncAt !== null) return { kind: 'managed_in_malafat' };
  const creator = profileOwnerOf(organization);
  if (!creator || !canCoOwn(organization)) return { kind: 'not_co_ownable' };
  if (creator !== facts.actorId) return { kind: 'not_creator' };
  if (facts.toUserId === creator || facts.toRole !== 'OWNER') return { kind: 'not_co_owner' };
  return facts.pending ? { kind: 'handover_pending' } : null;
}

export type HandoverReason = 'handover' | 'operator' | 'account_deleted';

/** AC6: the one audit row a handover commits with (the purge's transfer writes the same action, reason account_deleted). */
export function ownerTransferredAudit(
  organizationId: string,
  fromUserId: string | null,
  toUserId: string,
  reason: HandoverReason,
  actor: { actorType: AuditEventInput['actorType']; actorId: string | null; requestId: string | null },
): AuditEventInput {
  return {
    organizationId,
    actorType: actor.actorType,
    actorId: actor.actorId,
    action: 'organization.owner_transferred',
    entityType: 'organization',
    entityId: organizationId,
    metadata: { ...(fromUserId ? { fromUserId } : {}), toUserId, reason },
    requestId: actor.requestId,
  };
}
