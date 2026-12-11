import { normalizeEmail } from './auth/users.js';
import { MAX_PROFILE_OWNERS } from './co-owners.js';
import { profileOwnerOf, profileTypeOf } from './personal-profile.js';
import type { AuditEventInput, MembershipRole, Organization, OwnerInviteRecord, UserStatus } from './repositories/ports.js';

/**
 * MUT-1098 (ADR-387, epic MUT-1097): the co-owner invite rules both stores share, so the memory store and Postgres
 * refuse, count seats and audit identically (the co-owners.ts / firm.ts pattern).
 *
 *   invite ──► PENDING ──accept──► ACCEPTED   (an OWNER membership, under the organization's row lock)
 *                │  └──decline──► DECLINED   (listed as `declined` until the main owner dismisses it)
 *                │  └──cancel───► CANCELLED  (not listed)
 *                └──14 days───► still PENDING, shown `ended` (computed, no sweep) until dismissed
 *
 * A PENDING, unexpired CO_OWNER invite holds an owner seat: owners + held seats never pass `ownerCapOf`.
 */

/** How long an invite link works. */
export const OWNER_INVITE_TTL_MS = 14 * 86_400_000;

/** Invites one main owner may send per hour, across their profiles (a refused one counts too). AC4. */
export const OWNER_INVITE_POLICY = { perUserPerHour: 20 } as const;

/**
 * MUT-1097 Q3, decided 2026-12-11 (MUT-1721): an account made from a co-owner invite gets the same 30-day Business
 * trial as any new self-service account, with Starter on too (Starter takes over when it ends). Flip to false for no
 * trial; nothing else changes.
 */
export const OWNER_INVITE_SIGNUP_TRIAL = true;

type InviteProfile = Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'memberSyncAt'>;

/**
 * The most owners one profile may have, its main owner included. MUT-704: a new invite is checked against the creator's
 * plan (`billing/owner-cap.ts`, passed in as `planCap`); with none (flag off, a creator with no plan row, an
 * operator's firm) and for an accept or an operator grant, it is the legacy cap.
 */
export function ownerCapOf(_organization: InviteProfile, planCap: number | null = null): number {
  return planCap ?? MAX_PROFILE_OWNERS;
}

/** A PENDING CO_OWNER invite holds its seat until it is accepted, declined, cancelled or expires. */
export function holdsSeat(invite: Pick<OwnerInviteRecord, 'kind' | 'status' | 'expiresAt'>, at: Date): boolean {
  return invite.kind === 'CO_OWNER' && invite.status === 'PENDING' && invite.expiresAt > at;
}

/**
 * Owners plus the seats live invites hold: what an invite and an operator grant are checked against. An accept is
 * checked against the owners alone, since its invite already holds its seat (plan T2).
 */
export function seatsUsed(ownerCount: number, invites: readonly Pick<OwnerInviteRecord, 'kind' | 'status' | 'expiresAt'>[], at: Date): number {
  return ownerCount + invites.filter((i) => holdsSeat(i, at)).length;
}

export type OwnerInviteState = 'pending' | 'declined' | 'ended';

/** How the Owners section shows an invite (ux A1), or null when it isn't listed (accepted, cancelled, dismissed). */
export function ownerInviteStateOf(invite: Pick<OwnerInviteRecord, 'status' | 'expiresAt' | 'dismissedAt'>, at: Date): OwnerInviteState | null {
  if (invite.dismissedAt) return null;
  if (invite.status === 'DECLINED') return 'declined';
  if (invite.status !== 'PENDING') return null;
  return invite.expiresAt > at ? 'pending' : 'ended';
}

/** One invite as `ownerInvites` on /v1/me and the profile responses publish it (every owner reads; the main owner acts). */
export function ownerInviteView(invite: OwnerInviteRecord, at: Date) {
  const state = ownerInviteStateOf(invite, at);
  if (!state) return null;
  return { id: invite.id, email: invite.inviteEmail, kind: invite.kind, state, invitedAt: invite.createdAt.toISOString(), expiresAt: invite.expiresAt.toISOString(), targetUserId: invite.targetUserId };
}

/** The listed invites of one profile, oldest first. */
export function ownerInvitesOf(organizationId: string, invites: readonly OwnerInviteRecord[], at: Date) {
  return invites
    .filter((i) => i.organizationId === organizationId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
    .flatMap((i) => {
      const view = ownerInviteView(i, at);
      return view ? [view] : [];
    });
}

export type OwnerInviteRefusal =
  | { kind: 'managed_in_malafat' }
  | { kind: 'not_co_ownable' }
  | { kind: 'not_creator' }
  | { kind: 'personal_profile' }
  | { kind: 'not_business' }
  | { kind: 'self_invite' }
  | { kind: 'already_owner' }
  | { kind: 'role_conflict'; role: MembershipRole }
  | { kind: 'user_disabled' }
  | { kind: 'already_invited' }
  | { kind: 'limit'; count: number; limit: number };

export interface OwnerInviteFacts {
  organization: InviteProfile;
  /** Who invites. */
  actorId: string;
  actorEmail: string;
  /** Normalised. */
  inviteEmail: string;
  /** The account the address belongs to, if any, and its role on this profile. */
  invitee: { id: string; status: UserStatus; role: MembershipRole | null } | null;
  /** How many own the profile now (`ownerIdsOf(...).length`). */
  ownerCount: number;
  /** The profile's invites (any state). */
  invites: readonly Pick<OwnerInviteRecord, 'id' | 'kind' | 'status' | 'expiresAt' | 'inviteEmail'>[];
  at: Date;
  /** MUT-704: the creator's plan cap (`ownerCapForPlan`); absent or null is the legacy cap. */
  planCap?: number | null | undefined;
}

/** Why an invite is refused (AC1–AC3), checked under the row lock before any write, or null. */
export function ownerInviteRefusal(facts: OwnerInviteFacts): OwnerInviteRefusal | null {
  const { organization, actorId, at } = facts;
  if (organization.memberSyncAt !== null) return { kind: 'managed_in_malafat' };
  const creator = profileOwnerOf(organization);
  if (!creator) return { kind: 'not_co_ownable' };
  if (creator !== actorId) return { kind: 'not_creator' };
  if (organization.personalOwnerUserId) return { kind: 'personal_profile' };
  if (profileTypeOf(organization) !== 'BUSINESS') return { kind: 'not_business' };
  const email = normalizeEmail(facts.inviteEmail);
  if (email === normalizeEmail(facts.actorEmail)) return { kind: 'self_invite' };
  const invitee = facts.invitee;
  if (invitee && (invitee.id === creator || invitee.role === 'OWNER')) return { kind: 'already_owner' };
  if (invitee?.role) return { kind: 'role_conflict', role: invitee.role };
  if (invitee?.status === 'DISABLED') return { kind: 'user_disabled' };
  if (facts.invites.some((i) => i.inviteEmail === email && holdsSeat(i, at))) return { kind: 'already_invited' };
  const limit = ownerCapOf(organization, facts.planCap ?? null);
  const used = seatsUsed(facts.ownerCount, facts.invites, at);
  return used >= limit ? { kind: 'limit', count: used, limit } : null;
}

/** AC5 (T3): only the exact invited address accepts; no colleague-domain rule (ownership is stronger than read access). */
export function isInvitedAddress(signedInEmail: string, inviteEmail: string): boolean {
  return normalizeEmail(signedInEmail) === normalizeEmail(inviteEmail);
}

/** Why a token can't be used, by what became of its invite (AC6: a distinct `details.reason` for each). */
export type UnusableReason = 'not_found' | 'used' | 'cancelled' | 'declined' | 'expired';

export function unusableReasonOf(invite: Pick<OwnerInviteRecord, 'status' | 'expiresAt'> | null, at: Date): UnusableReason | null {
  if (!invite) return 'not_found';
  if (invite.status === 'ACCEPTED') return 'used';
  if (invite.status === 'CANCELLED') return 'cancelled';
  if (invite.status === 'DECLINED') return 'declined';
  return invite.expiresAt > at ? null : 'expired';
}

/** The invite link: the token rides in the fragment, which browsers never send (ADR-245 D3). AASA path `/owner-invite*`. */
export function ownerInviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/owner-invite#${token}`;
}

export type OwnerInviteAuditAction = 'owner_invite.invited' | 'owner_invite.accepted' | 'owner_invite.declined' | 'owner_invite.cancelled';

/** One audit row about an invite (AC9). Never the address or the token: the invite id names it. */
export function ownerInviteAudit(
  invite: Pick<OwnerInviteRecord, 'id' | 'organizationId' | 'kind'>,
  action: OwnerInviteAuditAction,
  actorId: string | null,
  requestId: string | null,
  metadata: Record<string, string> = {},
): AuditEventInput {
  return {
    organizationId: invite.organizationId,
    actorType: actorId ? 'USER' : 'SYSTEM',
    actorId,
    action,
    entityType: 'owner_invite',
    entityId: invite.id,
    metadata: { kind: invite.kind, ...metadata },
    requestId,
  };
}

/** The membership row an accept commits with (AC9: the existing `membership.granted`, role OWNER, via invite). */
export function ownerGrantedViaInviteAudit(organizationId: string, userId: string, inviteId: string, requestId: string | null): AuditEventInput {
  return { organizationId, actorType: 'USER', actorId: userId, action: 'membership.granted', entityType: 'user', entityId: userId, metadata: { role: 'OWNER', via: 'invite', inviteId }, requestId };
}

/** AC5: an accountant who becomes an owner stops being the profile's accountant, in the same transaction. */
export function accountantLeftAsOwnerAudit(organizationId: string, grantId: string, userId: string, requestId: string | null): AuditEventInput {
  return { organizationId, actorType: 'USER', actorId: userId, action: 'accountant.left', entityType: 'accountant_grant', entityId: grantId, metadata: { reason: 'became_owner' }, requestId };
}
