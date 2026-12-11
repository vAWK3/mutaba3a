import { ApiError } from '../../errors.js';
import { ROLE_CHANGED_ACTION } from '../../firm.js';
import type { LedgerStore, MembershipRecord, MembershipRole, Organization, SetRoleResult, SetTeamInput, SetTeamResult } from '../../repositories/ports.js';
import { auditActorIdOf, type ActionContext } from '../actor.js';

/**
 * MUT-300, MUT-305, MUT-960 (ADR-512): the admin team switch and a member's role, as the operator acts on them
 * (/admin/v1/organizations/{id} and …/members/{userId}/role). The firm request and its operator screen are retired.
 * The store audits each write inside its own transaction; the actor goes in with it, so the row carries the
 * operator's id (the token's stays null).
 */
export interface FirmActionOptions {
  store: LedgerStore;
}

/** The organization a team-switch write left, or the refusal as the operator should read it. */
export function teamUpdated(result: SetTeamResult): Organization {
  switch (result.kind) {
    case 'updated':
      return result.organization;
    case 'not_found':
      throw new ApiError('NOT_FOUND', 'Organization not found');
    case 'personal_profile':
      throw new ApiError('CONFLICT', 'A built-in personal profile never takes a team', { reason: 'PERSONAL_PROFILE' });
    case 'not_business':
      throw new ApiError('CONFLICT', 'Teams are for Business profiles; this one is typed Personal', { reason: 'NOT_BUSINESS' });
    case 'owners_required':
      throw new ApiError('VALIDATION_FAILED', 'Name at least one owner (ownerUserIds) when turning on an operator firm\'s team', { field: 'ownerUserIds' });
    case 'not_a_member':
      throw new ApiError('CONFLICT', 'Every owner must already be a member of the organization', { reason: 'NOT_A_MEMBER', userIds: result.userIds });
  }
}
/** MUT-305 (§2.9): the membership a role change left, or the refusal as the operator should read it. */
export function roleSet(result: SetRoleResult): MembershipRecord {
  switch (result.kind) {
    case 'updated':
    case 'unchanged':
      return result.membership;
    case 'not_found':
      throw new ApiError('NOT_FOUND', 'No such member of this organization');
    case 'not_firm':
      throw new ApiError('CONFLICT', 'Roles apply only where the profile has a team', { reason: 'NOT_FIRM' });
    case 'managed_in_malafat':
      throw new ApiError('CONFLICT', 'Malafat sets the roles of this firm\'s members', { reason: 'MANAGED_IN_MALAFAT' });
    case 'creator':
      throw new ApiError('CONFLICT', 'The person who created this profile stays its OWNER', { reason: 'PROFILE_CREATOR' });
    case 'last_owner':
      throw new ApiError('CONFLICT', 'A firm keeps at least one OWNER', { reason: 'LAST_OWNER' });
  }
}

export function firmActions({ store }: FirmActionOptions) {
  const auditOf = (ctx: ActionContext) => ({ actorId: auditActorIdOf(ctx.actor), requestId: ctx.requestId });

  /** The team switch, on or off, as /admin/v1/organizations/{id} has it. The same state again changes nothing. */
  async function setTeam(organizationId: string, input: SetTeamInput, ctx: ActionContext): Promise<Organization> {
    return teamUpdated(await store.organizations.setTeam(organizationId, input, ctx.at, auditOf(ctx)));
  }

  /** MUT-305 (§2.9): a member's role, under the organization's lock; audited membership.role_changed { from, to } when it changes. */
  async function setRole(organizationId: string, userId: string, role: MembershipRole, ctx: ActionContext): Promise<MembershipRecord> {
    const audit = { organizationId, actorType: 'ADMIN' as const, actorId: auditActorIdOf(ctx.actor), action: ROLE_CHANGED_ACTION, entityType: 'user', entityId: userId, requestId: ctx.requestId };
    return roleSet(await store.memberships.setRole({ organizationId, userId, role, at: ctx.at, audit }));
  }

  return { setTeam, setRole };
}
