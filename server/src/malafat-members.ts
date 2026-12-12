import { ROLE_CHANGED_ACTION, roleChangedAudit } from './firm.js';
import type { AuditEventInput, MalafatRole, MembershipRole } from './repositories/ports.js';

/**
 * MUT-594 (ADR-254 D3): a Malafat role's MTB3A membership role. Partners own the firm (OWNER, which `ownsProfile`
 * reads on a Malafat firm); a Bookkeeper (the money-only Malafat role, MUT-713) keeps the books; the office admin, associates and interns submit (MUT-712: the office admin was a BOOKKEEPER before). Both stores use it.
 */
export function membershipRoleOf(role: MalafatRole): MembershipRole {
  switch (role) {
    case 'PARTNER':
      return 'OWNER';
    case 'BOOKKEEPER':
      return 'BOOKKEEPER';
    case 'OFFICE_ADMIN':
    case 'ASSOCIATE':
    case 'INTERN':
      return 'SUBMITTER';
  }
}

export const MALAFAT_ROLES = ['PARTNER', 'BOOKKEEPER', 'OFFICE_ADMIN', 'ASSOCIATE', 'INTERN'] as const satisfies readonly MalafatRole[];

/** The largest list one sync carries; a firm larger than this is not a Malafat customer today. */
export const MEMBER_SYNC_MAX = 500;

/** MUT-724: the audit row for a person whose membership role a member sync changed; the same shape as an operator's re-role, plus its source. */
export function memberSyncRoleChangeAudit(
  organizationId: string,
  userId: string,
  from: MembershipRole,
  to: MembershipRole,
  by: Pick<AuditEventInput, 'actorType' | 'actorId' | 'requestId'>,
): AuditEventInput {
  return roleChangedAudit({ ...by, organizationId, action: ROLE_CHANGED_ACTION, entityType: 'user', entityId: userId, metadata: { source: 'malafat_sync' } }, from, to);
}

/** The actor of a sync that names none. */
export const SYSTEM_ACTOR = { actorType: 'SYSTEM', actorId: null, requestId: null } as const satisfies Pick<AuditEventInput, 'actorType' | 'actorId' | 'requestId'>;
