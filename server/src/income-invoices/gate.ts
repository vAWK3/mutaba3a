import type { Context } from 'hono';
import { sessionAuth, type AppEnv } from '../auth/middleware.js';
import { accountantReadOnly, writeRefusal } from '../auth/writability.js';
import { ApiError } from '../errors.js';
import { isMalafatFirm, notOwner, ownsProfile, profileTypeOf } from '../personal-profile.js';
import type { Organization } from '../repositories/ports.js';

/** What kind of profile the inbox refused (PROFILE_KIND_NOT_ALLOWED's `details.profileKind`). */
export type RefusedProfileKind = 'PERSONAL' | 'FIRM' | 'MALAFAT_FIRM';

function refusedKindOf(organization: Organization): RefusedProfileKind | null {
  if (isMalafatFirm(organization)) return 'MALAFAT_FIRM';
  const type = profileTypeOf(organization);
  if (type === 'BUSINESS') return null;
  return type === 'PERSONAL' ? 'PERSONAL' : 'FIRM';
}

/** MUT-509: whether the inbox opens on this kind of profile (a Business profile, not a firm, not one Malafat syncs). */
export function invoiceInboxKindAllowed(organization: Organization): boolean {
  return refusedKindOf(organization) === null;
}

/**
 * MUT-507 (ADR-448 decision 2): the invoice inbox's gate, not the invoicing one (a business that issues elsewhere has
 * no reason to turn MTB3A invoicing on). The selected profile is a Business profile (not a Personal one, not a firm,
 * not one Malafat syncs: 403 PROFILE_KIND_NOT_ALLOWED), the caller owns or co-owns it (403 READ_ONLY_PROFILE NOT_OWNER;
 * an accountant's grant is read-only), and a write also needs `payments:write` on it (`writeRefusal`). Returns the
 * profile. The routes' own `requireScope` and the accountant exclusions refuse first; this is the rule they all share.
 */
export function invoiceInboxProfileOf(c: Context<AppEnv>, write: boolean): Organization {
  const { organization, user, membershipRole, writerOfRecord, access, scopes } = sessionAuth(c);
  if (access === 'accountant') throw accountantReadOnly();
  const refused = refusedKindOf(organization);
  if (refused) throw new ApiError('PROFILE_KIND_NOT_ALLOWED', 'The invoice inbox is for Business profiles', { profileKind: refused });
  if (!ownsProfile(organization, user.id, membershipRole)) throw notOwner();
  if (write && !scopes.includes('payments:write')) throw writeRefusal('payments', writerOfRecord, membershipRole);
  return organization;
}
