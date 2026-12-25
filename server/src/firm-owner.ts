import type { AuditEventInput, MembershipRole, Organization, UserStatus } from './repositories/ports.js';

/**
 * MUT-2651 (ADR-791, Basel 2026-12-26): a firm nobody created in MTB3A (operator-made, partner-made, Malafat) has one
 * named owner, `Organization.firmOwnerUserId`. It only says who the owner is (`/v1/me` `owners[].creator`): what a
 * person may do stays with their membership role, and `ownerUserId` (a standalone business a person created, which
 * billing, caps and account deletion read) is never written for a firm.
 *
 * The rule, in one place for the memory store and the one-time script; the Postgres constraint trigger of migration
 * `mut2651_firm_owner` (`settle_firm_owner`) says the same in SQL:
 *   - the named owner stays while they are a member, and is a partner (OWNER member) whenever the firm has one;
 *   - otherwise: partners before other members, active and not closing before the rest, the earliest-created account.
 */

export interface FirmOwnerCandidate {
  userId: string;
  role: MembershipRole;
  status: UserStatus;
  /** Their account is waiting to be deleted (MUT-333). */
  closing: boolean;
  userCreatedAt: Date;
}

type FirmShape = Pick<Organization, 'ownerUserId' | 'personalOwnerUserId'>;

/** Whether the organization takes a named owner: nobody created it. */
export function isUncreatedFirm(organization: FirmShape): boolean {
  return organization.ownerUserId === null && organization.personalOwnerUserId === null;
}

const usable = (c: FirmOwnerCandidate) => c.status === 'ACTIVE' && !c.closing;

/** Partners first (when `partnersFirst`), usable accounts first, then the earliest-created account. */
export function rankFirmOwners(candidates: readonly FirmOwnerCandidate[]): FirmOwnerCandidate[] {
  return [...candidates].sort(
    (a, b) =>
      Number(a.role !== 'OWNER') - Number(b.role !== 'OWNER') ||
      Number(!usable(a)) - Number(!usable(b)) ||
      a.userCreatedAt.getTime() - b.userCreatedAt.getTime() ||
      a.userId.localeCompare(b.userId),
  );
}

/** Who the named owner is after a change to the members: the current one while the rule keeps them, else the first ranked; null = nobody is left. */
export function settledFirmOwner(current: string | null, members: readonly FirmOwnerCandidate[]): string | null {
  const held = members.find((m) => m.userId === current);
  if (held && (held.role === 'OWNER' || !members.some((m) => m.role === 'OWNER'))) return held.userId;
  return rankFirmOwners(members)[0]?.userId ?? null;
}

export const FIRM_OWNER_ASSIGNED_ACTION = 'organization.owner_assigned';

export type FirmOwnerReason = 'had_none' | 'owner_left' | 'one_time_script';

/** The one audit row an assignment or a move writes. `fromUserId` is left out when that account no longer exists. */
export function firmOwnerAudit(organizationId: string, toUserId: string, reason: FirmOwnerReason, fromUserId: string | null = null): AuditEventInput {
  return {
    organizationId,
    actorType: 'SYSTEM',
    actorId: null,
    action: reason === 'owner_left' ? 'organization.owner_transferred' : FIRM_OWNER_ASSIGNED_ACTION,
    entityType: 'organization',
    entityId: organizationId,
    metadata: { toUserId, reason, ...(fromUserId ? { fromUserId } : {}) },
    requestId: null,
  };
}
