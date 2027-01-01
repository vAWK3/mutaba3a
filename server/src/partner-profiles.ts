import type { AddTeamBusinessInput, AssignProfileOwnerRefusal, AuditEventInput, IntegrationProvider, MembershipRole, Organization, UserStatus } from './repositories/ports.js';
import { ownedProfileCreatedAudit } from './personal-profile.js';

/**
 * MUT-2554 (ADR-799): the rules of a business an app makes or connects for its person, in one place for both stores.
 * The owner is `ownerUserId` (the person created it), so billing, caps, account deletion and the Team mirror all see it.
 */
export const PROVISIONED_FOR_PARTNER_ACTION = 'organization.provisioned_for_partner';

/** A person who may be given a business: not disabled, not closing. One waiting for review may (they still can't sign in). */
export function mayOwn(person: { status: UserStatus; closing: boolean } | null | undefined): boolean {
  return Boolean(person) && person!.status !== 'DISABLED' && !person!.closing;
}

export function provisionedAudit(organization: Organization, integrationId: string, input: { ownerUserId: string; provider: IntegrationProvider; requestId: string | null }): AuditEventInput[] {
  return [
    { organizationId: organization.id, actorType: 'SYSTEM', actorId: null, action: PROVISIONED_FOR_PARTNER_ACTION, entityType: 'integration', entityId: integrationId, metadata: { provider: input.provider }, requestId: input.requestId },
    ...ownedProfileCreatedAudit(organization, { actorId: input.ownerUserId, requestId: input.requestId }),
  ];
}

/** BAR-131 (ADR-832): a business that started in another app gets its MTB3A record under the organization's id. `home` is the app it started in. */
export const ADDED_FROM_TEAM_ACTION = 'organization.added_from_team';
export function addedFromTeamAudit(organization: Organization, integrationId: string | null, input: Pick<AddTeamBusinessInput, 'ownerUserId' | 'home' | 'connection' | 'requestId'>): AuditEventInput[] {
  const by = { organizationId: organization.id, actorType: 'SYSTEM' as const, actorId: null, requestId: input.requestId };
  return [
    { ...by, action: ADDED_FROM_TEAM_ACTION, entityType: 'organization', entityId: organization.id, metadata: { home: input.home, askedBy: input.connection?.provider ?? 'MTB3A' } },
    ...(integrationId && input.connection ? [{ ...by, action: PROVISIONED_FOR_PARTNER_ACTION, entityType: 'integration', entityId: integrationId, metadata: { provider: input.connection.provider } }] : []),
    ...ownedProfileCreatedAudit(organization, { actorId: input.ownerUserId, requestId: input.requestId }),
  ];
}

/** The person connected a business of theirs; the same action the operator's connect writes, with the person as its actor. */
export function connectedAudit(organizationId: string, integrationId: string, input: { ownerUserId: string; provider: IntegrationProvider; requestId: string | null }): AuditEventInput {
  return { organizationId, actorType: 'USER', actorId: input.ownerUserId, action: 'organization.partner_connected', entityType: 'integration', entityId: integrationId, metadata: { provider: input.provider }, requestId: input.requestId };
}

/** One row on each business kept open (`keepOpenChoice`), as the person's own choice is audited, made by the system. */
export function keptOpenAudit(active: readonly string[], requestId: string | null): AuditEventInput[] {
  return active.map((organizationId) => ({ organizationId, actorType: 'SYSTEM' as const, actorId: null, action: 'billing.active_businesses_chosen', entityType: 'organization', entityId: organizationId, metadata: { active: [...active], reason: 'app_business_added' }, requestId }));
}

export function ownerAssignedAudit(organizationId: string, ownerUserId: string): AuditEventInput[] {
  return [
    { organizationId, actorType: 'ADMIN', actorId: null, action: 'organization.owner_assigned', entityType: 'organization', entityId: organizationId, metadata: { toUserId: ownerUserId, reason: 'partner_owners_script' }, requestId: null },
  ];
}

/**
 * MUT-2723 (ADR-799 d6): whether a person may connect this business to an app: the Business profile they created, or a
 * firm nobody created (Malafat, an operator, an app) that names them as its owner (ADR-792) while they are a partner in
 * it. Both stores read this rule; Postgres spells it in `connectableBy`.
 */
export function mayConnect(organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType'> & { firmOwnerUserId?: string | null }, userId: string, role: MembershipRole | null): boolean {
  if (organization.personalOwnerUserId !== null) return false;
  if (organization.ownerUserId !== null) return organization.ownerUserId === userId && organization.profileType === 'BUSINESS';
  return organization.firmOwnerUserId === userId && role === 'OWNER';
}

/** Why the operator's script may not give this business to this person; null = it may. */
export function assignRefusal(input: {
  organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'memberSyncAt'> & { firmOwnerUserId?: string | null };
  connected: boolean;
  hasLiveKey: boolean;
  ownerUserId: string;
  ownerUsable: boolean;
}): AssignProfileOwnerRefusal | null {
  const { organization: o } = input;
  if (o.ownerUserId !== null || o.personalOwnerUserId !== null) return 'HAS_OWNER';
  if (o.memberSyncAt !== null) return 'MALAFAT_MEMBERS';
  if (!input.connected) return 'NOT_AN_APP_BUSINESS';
  // ADR-792: a named owner is the owner; the script never takes a business from them.
  if (o.firmOwnerUserId && o.firmOwnerUserId !== input.ownerUserId) return 'HAS_OWNER';
  if (input.hasLiveKey) return 'HAS_API_KEY';
  return input.ownerUsable ? null : 'OWNER_UNAVAILABLE';
}
