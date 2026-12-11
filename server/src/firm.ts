import { canCoOwn, profileOwnerOf, profileTypeOf } from './personal-profile.js';
import type { AuditEventInput, LedgerStore, FirmAudit, FirmInvitationDeadState, FirmInvitationRecord, MembershipRole, Organization, RemoveMemberResult, SetFirmInput, SetFirmResult, SetRoleResult } from './repositories/ports.js';

/**
 * MUT-300 (ADR-099, amended by the eng review D3/D4/D6): the firm switch rules
 * both stores share, so the memory store and Postgres refuse, assign roles and
 * audit identically.
 */

/** A new member of an organization with firm features on is a BOOKKEEPER (D3); elsewhere OWNER, which nothing reads. */
export function roleForNewMembership(organization: Pick<Organization, 'firmEnabledAt'>): MembershipRole {
  return organization.firmEnabledAt ? 'BOOKKEEPER' : 'OWNER';
}

type FirmOrganization = Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'firmEnabledAt'>;

/**
 * Why an enable is refused, checked before any write, or null. An owned
 * profile's own owner is its OWNER, so `ownerUserIds` is ignored there; an
 * operator firm needs at least one, each already a member.
 */
export function firmEnableRefusal(organization: FirmOrganization, ownerUserIds: string[], memberIds: ReadonlySet<string>): Exclude<SetFirmResult, { kind: 'updated' } | { kind: 'not_found' }> | null {
  if (organization.personalOwnerUserId) return { kind: 'personal_profile' };
  if (profileOwnerOf(organization)) return profileTypeOf(organization) === 'BUSINESS' ? null : { kind: 'not_business' };
  if (ownerUserIds.length === 0) return { kind: 'owners_required' };
  const outsiders = [...new Set(ownerUserIds)].filter((id) => !memberIds.has(id));
  return outsiders.length > 0 ? { kind: 'not_a_member', userIds: outsiders } : null;
}

/**
 * The users who become OWNER on enable: an owned profile's owner and its co-owners (MUT-373: `coOwnerIds`, its
 * current OWNER members, so enabling never demotes one), or an operator firm's named owners — deduplicated, in order.
 */
export function firmOwnersOf(organization: FirmOrganization, ownerUserIds: string[], coOwnerIds: readonly string[] = []): string[] {
  const owner = profileOwnerOf(organization);
  if (!owner) return [...new Set(ownerUserIds)];
  return [...new Set([owner, ...(canCoOwn(organization) ? coOwnerIds : [])])];
}

/** True when the organization is already in the state the input asks for (a no-op: nothing written, no audit). */
export function firmUnchanged(organization: Pick<Organization, 'firmEnabledAt'>, input: SetFirmInput): boolean {
  return (organization.firmEnabledAt !== null) === input.enabled;
}

export type FirmAuditAction = 'firm.requested' | 'firm.enabled' | 'firm.disabled' | 'firm.request_declined' | 'firm.approval_changed';

/** The one audit row each firm-switch write commits with: the owner's request is USER, every operator change ADMIN. */
export function firmAuditRow(organizationId: string, action: FirmAuditAction, audit: FirmAudit, metadata?: AuditEventInput['metadata']): AuditEventInput {
  return {
    organizationId,
    // MUT-307: the owner's own approval switch is USER too.
    actorType: action === 'firm.requested' || action === 'firm.approval_changed' ? 'USER' : 'ADMIN',
    actorId: audit.actorId,
    action,
    entityType: 'organization',
    entityId: organizationId,
    ...(metadata ? { metadata } : {}),
    requestId: audit.requestId,
  };
}

/** MUT-305: the audit action a role change writes (`metadata: { from, to }`). */
export const ROLE_CHANGED_ACTION = 'membership.role_changed';

type RoleChangeOrganization = Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'firmEnabledAt' | 'memberSyncAt'>;

/**
 * MUT-305 (§2.9): why a role change is refused, checked under the organization's lock before any write, or null.
 * `current` is the member's role (null: not a member); `ownerCount` the OWNER members the organization holds now.
 * The same role again is not a refusal: the store answers `unchanged` and writes nothing.
 */
export function setRoleRefusal(
  organization: RoleChangeOrganization,
  userId: string,
  current: MembershipRole | null,
  next: MembershipRole,
  ownerCount: number,
): Extract<SetRoleResult, { kind: 'not_found' | 'not_firm' | 'managed_in_malafat' | 'creator' | 'last_owner' }> | null {
  if (!current) return { kind: 'not_found' };
  const team = teamRefusal(organization);
  if (team) return team;
  if (current === next) return null;
  if (next !== 'OWNER' && profileOwnerOf(organization) === userId) return { kind: 'creator' };
  if (current === 'OWNER' && next !== 'OWNER' && ownerCount <= 1) return { kind: 'last_owner' };
  return null;
}

/**
 * The audit row a role change commits with: the caller's row, carrying what changed. The caller names the action: the
 * operator's `membership.role_changed` (ROLE_CHANGED_ACTION), an owner's `member.role_changed` (MUT-306).
 */
export function roleChangedAudit(audit: AuditEventInput, from: MembershipRole, to: MembershipRole): AuditEventInput {
  return { ...audit, metadata: { ...(audit.metadata ?? {}), from, to } };
}

// ---- MUT-306: invitations, members and the staff seats (ADR-099 amendment "invites") ----------------------------

/**
 * MUT-959 (ADR-512, unify business and firm): `ownerTeamAccess` is the profile owner's `team_access` feature, read once
 * where the gate is asked (the auth middleware, the stores' locked re-checks, GET /v1/me) and carried on the record.
 * Absent reads false, so a record loaded without it never opens a team.
 */
type TeamOrganization = Pick<Organization, 'firmEnabledAt' | 'memberSyncAt'> & Partial<Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType'>> & { ownerTeamAccess?: boolean };

/** A personal profile (the built-in one, or one typed PERSONAL) never takes members, whatever its owner's flags say. */
function personalProfile(organization: TeamOrganization): boolean {
  return Boolean(organization.personalOwnerUserId) || (Boolean(organization.ownerUserId) && organization.profileType === 'PERSONAL');
}

/**
 * MUT-306, MUT-959: the one test of whether a profile has team features (roles, invitations, members): a Business
 * profile whose owner holds `team_access`, or whose members Malafat syncs. Never a personal profile. Until MUT-960
 * retires it, a profile with `firmEnabledAt` keeps its team too (its owners were granted `team_access` by migration).
 */
export function teamFeaturesOn(organization: TeamOrganization): boolean {
  if (organization.memberSyncAt !== null) return true;
  if (personalProfile(organization)) return false;
  return organization.firmEnabledAt !== null || organization.ownerTeamAccess === true;
}

/**
 * MUT-306: why an owner can't manage this profile's members here, or null. Malafat's roster wins over everything
 * (MANAGED_IN_MALAFAT, MUT-594); a profile without team features has no members to manage (NOT_FIRM). The stores'
 * locked re-checks use this shape; routes answer with `teamGateError`, which says why.
 */
export function teamRefusal(organization: TeamOrganization): { kind: 'managed_in_malafat' } | { kind: 'not_firm' } | null {
  if (organization.memberSyncAt !== null) return { kind: 'managed_in_malafat' };
  if (!teamFeaturesOn(organization)) return { kind: 'not_firm' };
  return null;
}

/** Whether the owner's flag can change `teamFeaturesOn`'s answer: an owned, non-personal profile not already open. */
function ownerFlagMatters(organization: TeamOrganization): boolean {
  return Boolean(organization.ownerUserId) && !personalProfile(organization) && organization.memberSyncAt === null && organization.firmEnabledAt === null;
}

/**
 * MUT-959: the records with `ownerTeamAccess` read from their owners' feature grants, one read per distinct owner whose
 * flag matters (none for a personal profile, a Malafat roster or a firm). The records themselves are not changed.
 */
export async function withOwnerTeamAccess<T extends TeamOrganization>(store: Pick<LedgerStore, 'features'>, organizations: readonly T[]): Promise<Array<T & { ownerTeamAccess: boolean }>> {
  const owners = [...new Set(organizations.filter(ownerFlagMatters).map((o) => o.ownerUserId!))];
  const holders = new Set<string>();
  await Promise.all(owners.map(async (owner) => {
    if ((await store.features.activeFor(owner)).includes('team_access')) holders.add(owner);
  }));
  return organizations.map((o) => ({ ...o, ownerTeamAccess: ownerFlagMatters(o) ? holders.has(o.ownerUserId!) : o.ownerTeamAccess === true }));
}

/** One record's `withOwnerTeamAccess`. */
export async function withOwnerTeamAccessOne<T extends TeamOrganization>(store: Pick<LedgerStore, 'features'>, organization: T): Promise<T & { ownerTeamAccess: boolean }> {
  return (await withOwnerTeamAccess(store, [organization]))[0]!;
}

export type TeamGateReason = 'MANAGED_IN_MALAFAT' | 'PERSONAL_PROFILE' | 'NOT_BUSINESS' | 'TEAM_ACCESS_REQUIRED' | 'NOT_FIRM';

/**
 * MUT-959: why members can't be managed here, as the API says it, or null. A personal profile is 409 PERSONAL_PROFILE
 * (the built-in one) or NOT_BUSINESS (an owned one typed Personal); an owned Business profile whose owner lacks
 * `team_access` is TEAM_ACCESS_REQUIRED (403); an operator firm without firm features stays NOT_FIRM.
 */
export function teamGateReason(organization: TeamOrganization): TeamGateReason | null {
  if (organization.memberSyncAt !== null) return 'MANAGED_IN_MALAFAT';
  if (organization.personalOwnerUserId) return 'PERSONAL_PROFILE';
  if (personalProfile(organization)) return 'NOT_BUSINESS';
  if (teamFeaturesOn(organization)) return null;
  return organization.ownerUserId ? 'TEAM_ACCESS_REQUIRED' : 'NOT_FIRM';
}

/** MUT-306: an invitation's link works for 7 days from its sending (or its last resend). */
export const FIRM_INVITATION_TTL_MS = 7 * 86_400_000;

/** Invitations one owner may send per hour, and one firm per day (sent and resent alike; a refused one counts too). */
export const FIRM_INVITE_POLICY = { perOwnerPerHour: 10, perFirmPerDay: 20 } as const;

/** Basel, 2026-11-22: owners and co-owners never take a staff seat; bookkeepers and submitters do. */
export function takesStaffSeat(role: MembershipRole): boolean {
  return role !== 'OWNER';
}

/** A PENDING invitation still open at `at`: it holds a seat and its link works. */
export function isLiveInvitation(invitation: Pick<FirmInvitationRecord, 'status' | 'expiresAt'>, at: Date): boolean {
  return invitation.status === 'PENDING' && invitation.expiresAt.getTime() > at.getTime();
}

/**
 * MUT-306 (Basel, 2026-11-22: owner + 5 staff on the Firm plan): the staff seats in use, counted under the firm's row
 * lock: BOOKKEEPER and SUBMITTER members, plus live PENDING invitations for those roles. `exceptInvitationId`: the
 * invitation being renewed or resent, whose own seat is the one it asks for.
 */
export function staffSeatsUsed(
  memberRoles: readonly MembershipRole[],
  invitations: ReadonlyArray<Pick<FirmInvitationRecord, 'id' | 'role' | 'status' | 'expiresAt'>>,
  at: Date,
  exceptInvitationId: string | null = null,
): number {
  const members = memberRoles.filter(takesStaffSeat).length;
  const pending = invitations.filter((i) => i.id !== exceptInvitationId && isLiveInvitation(i, at) && takesStaffSeat(i.role)).length;
  return members + pending;
}

/** A refusal at the seat limit, or null: one more staff seat for `role` would pass `maxStaff` (null = no limit). */
export function seatRefusal(role: MembershipRole, used: number, maxStaff: number | null): { kind: 'seat_limit'; used: number; cap: number } | null {
  if (maxStaff === null || !takesStaffSeat(role)) return null;
  return used >= maxStaff ? { kind: 'seat_limit', used, cap: maxStaff } : null;
}

/** Why an invitation's link no longer works at `at`, or null while it does. Used and revoked win over expired. */
export function invitationDeadState(invitation: Pick<FirmInvitationRecord, 'status' | 'expiresAt'>, at: Date): FirmInvitationDeadState | null {
  switch (invitation.status) {
    case 'ACCEPTED':
    case 'DECLINED':
      return 'used';
    case 'REVOKED':
      return 'revoked';
    case 'EXPIRED':
      return 'expired';
    case 'PENDING':
      return isLiveInvitation(invitation, at) ? null : 'expired';
  }
}

type RemoveOrganization = Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'firmEnabledAt' | 'memberSyncAt'>;

/** MUT-306: why removing a member is refused, under the firm's lock, or null. The same rules as a role change away from OWNER. */
export function removeMemberRefusal(organization: RemoveOrganization, userId: string, current: MembershipRole | null, ownerCount: number): Exclude<RemoveMemberResult, { kind: 'removed' }> | null {
  if (!current) return { kind: 'not_found' };
  const team = teamRefusal(organization);
  if (team) return team;
  if (profileOwnerOf(organization) === userId) return { kind: 'creator' };
  if (current === 'OWNER' && ownerCount <= 1) return { kind: 'last_owner' };
  return null;
}

/** MUT-306: the audit actions of the owner's member management (AC8). */
export const MEMBER_ROLE_CHANGED_ACTION = 'member.role_changed';
export const MEMBER_REMOVED_ACTION = 'member.removed';

export type InvitationAuditAction = 'invitation.sent' | 'invitation.resent' | 'invitation.revoked' | 'invitation.accepted' | 'invitation.declined';

/** MUT-306: an invitation's audit row, by the person who acted (the owner, or the invitee deciding). Never the address. */
export function invitationAudit(
  invitation: Pick<FirmInvitationRecord, 'id' | 'organizationId' | 'role'>,
  action: InvitationAuditAction,
  actorId: string,
  requestId: string | null,
): AuditEventInput {
  return { organizationId: invitation.organizationId, actorType: 'USER', actorId, action, entityType: 'firm_invitation', entityId: invitation.id, metadata: { role: invitation.role }, requestId };
}
