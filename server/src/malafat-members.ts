import type { MalafatRole, MembershipRole } from './repositories/ports.js';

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
