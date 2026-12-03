import { ApiError, apiErrorReason, type HandoverOffer, type HostedProfile, type Me, type OwnerInvite, type ProfileOwner } from '../api/client';
import { getLocale } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { createdBy } from './profileRules';

/**
 * MUT-1099 (MUT-1098, MUT-834; layout A "Owners, in place"): what the Owners section shows about invitations and the
 * handover, from `/v1/me` alone. Pure, so every role and state is a unit test. `ownerInvites` is null while the server
 * has OWNER_INVITES off: then none of this shows (AC10) and the section stays as MUT-373 shipped it.
 */

export interface OwnersView {
  /** OWNER_INVITES is on for this profile's server (the field is an array). */
  invitesOn: boolean;
  /** The viewer is the main owner: invites, cancels, removes, hands over. */
  mainOwner: boolean;
  /** Pending partner invitations: every owner sees them; only the main owner acts (ux D6). */
  pending: OwnerInvite[];
  /** Declined and ended partner invitations: the main owner's, muted, with Invite again and Dismiss (no seat). */
  closed: OwnerInvite[];
  /** Owners plus pending invitations, against `limit` (AC1). */
  seats: { used: number; limit: number };
  /** Invite a partner shows (AC1): the main owner, invites on, a seat free, no handover waiting. */
  canInvite: boolean;
  /** The pending handover request, if any (Q2 = B), and its receiver. */
  handover: { invite: OwnerInvite; receiver: ProfileOwner | null } | null;
  /** A declined or ended handover request, for the main owner to dismiss. */
  closedHandover: { invite: OwnerInvite; receiver: ProfileOwner | null } | null;
  /** Hand over shows (AC6, F8): the main owner, invites on, at least one co-owner, nothing waiting. */
  canHandOver: boolean;
  /** The co-owners the main owner can hand over to. */
  coOwners: ProfileOwner[];
}

export function ownersView(profile: HostedProfile, viewerId: string): OwnersView {
  const owners = profile.owners ?? [];
  const invites = profile.ownerInvites ?? [];
  const invitesOn = profile.ownerInvites != null;
  const mainOwner = createdBy(profile, viewerId);
  const partners = invites.filter((i) => i.kind === 'CO_OWNER');
  const pending = partners.filter((i) => i.state === 'pending');
  const closed = mainOwner ? partners.filter((i) => i.state !== 'pending') : [];
  const receiverOf = (invite: OwnerInvite) => owners.find((o) => o.userId === invite.targetUserId) ?? null;
  const handoverInvite = invites.find((i) => i.kind === 'HANDOVER' && i.state === 'pending') ?? null;
  const closedHandoverInvite = mainOwner ? (invites.find((i) => i.kind === 'HANDOVER' && i.state !== 'pending') ?? null) : null;
  const coOwners = owners.filter((o) => !o.creator);
  const limit = profile.ownerLimit ?? owners.length;
  const used = owners.length + pending.length;
  return {
    invitesOn,
    mainOwner,
    pending,
    closed,
    seats: { used, limit },
    canInvite: invitesOn && mainOwner && used < limit,
    handover: handoverInvite ? { invite: handoverInvite, receiver: receiverOf(handoverInvite) } : null,
    closedHandover: closedHandoverInvite ? { invite: closedHandoverInvite, receiver: receiverOf(closedHandoverInvite) } : null,
    canHandOver: invitesOn && mainOwner && coOwners.length > 0 && !handoverInvite,
    coOwners,
  };
}

/** The handover asked of the viewer on this profile (Q2 = B), from `/v1/me` `handoverOffers`. */
export function handoverOfferFor(me: Pick<Me, 'handoverOffers'>, profileId: string): HandoverOffer | null {
  return me.handoverOffers?.find((o) => o.profileId === profileId) ?? null;
}

/** "17 كانون الأول" / "17 December": an invitation's last day, Levantine months in Arabic (getLocale). */
export function inviteDay(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long' }).format(new Date(iso));
}

/** A refused invite, as the field shows it (ux F-1). `seatsFull`: the list re-reads and the seats line replaces Invite. */
export interface InviteRefusal {
  key: string;
  seatsFull?: boolean;
  refetchMe?: boolean;
}

export function inviteRefusal(error: unknown): InviteRefusal {
  if (!(error instanceof ApiError) || error.code === 'NETWORK') return { key: 'hosted.profiles.owners.errors.generic' };
  const reason = apiErrorReason(error);
  if (error.status === 429) return { key: 'hosted.profiles.owners.errors.rateLimited' };
  switch (reason) {
    case 'SELF_INVITE':
      return { key: 'hosted.profiles.owners.errors.self' };
    case 'INVITE_ADDRESS_REFUSED':
      return { key: 'hosted.profiles.owners.errors.addressRefused' };
    case 'ALREADY_OWNER':
      return { key: 'hosted.profiles.owners.errors.alreadyOwner' };
    case 'ALREADY_INVITED':
      return { key: 'hosted.profiles.owners.errors.alreadyInvited' };
    case 'ROLE_CHANGE_NOT_SUPPORTED':
      return { key: 'hosted.profiles.owners.errors.otherRole' };
    case 'USER_DISABLED':
      return { key: 'hosted.profiles.owners.errors.disabled' };
    case 'OWNER_LIMIT':
      return { key: 'hosted.profiles.owners.errors.seatTaken', seatsFull: true, refetchMe: true };
    case 'NOT_CREATOR':
      return { key: 'hosted.profiles.owners.errors.notMainOwner', refetchMe: true };
  }
  if (error.status === 422) return { key: 'hosted.profiles.owners.errors.email' };
  return { key: 'hosted.profiles.owners.errors.generic' };
}

/** A refused Take over (Q2 = B): the plan's room for businesses stays on the card with a Plans link (ux F-5). */
export type TakeOverRefusal = { kind: 'planLimit'; cap: number } | { kind: 'profileLimit'; limit: number | null } | { kind: 'gone' } | { kind: 'generic' };

export function takeOverRefusal(error: unknown): TakeOverRefusal {
  if (!(error instanceof ApiError)) return { kind: 'generic' };
  if (error.code === 'PLAN_LIMIT') {
    const cap = (error.details as { cap?: unknown } | null)?.cap;
    return { kind: 'planLimit', cap: typeof cap === 'number' ? cap : 0 };
  }
  if (apiErrorReason(error) === 'PROFILE_LIMIT') {
    const limit = (error.details as { limit?: unknown } | null)?.limit;
    return { kind: 'profileLimit', limit: typeof limit === 'number' ? limit : null };
  }
  if (error.status === 404) return { kind: 'gone' };
  return { kind: 'generic' };
}
