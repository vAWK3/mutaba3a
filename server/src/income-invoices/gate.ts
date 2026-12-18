import type { Context, MiddlewareHandler } from 'hono';
import { sessionAuth, type AppEnv } from '../auth/middleware.js';
import { accountantReadOnly, writeRefusal } from '../auth/writability.js';
import { ApiError } from '../errors.js';
import { isMalafatFirm, malafatBlocksMoney, notOwner, ownsProfile, profileTypeOf } from '../personal-profile.js';
import { hasFeature } from '../features.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/** What kind of profile the inbox refused (PROFILE_KIND_NOT_ALLOWED's `details.profileKind`). */
export type RefusedProfileKind = 'PERSONAL' | 'FIRM' | 'MALAFAT_FIRM';

function refusedKindOf(organization: Organization): RefusedProfileKind | null {
  if (malafatBlocksMoney(organization)) return 'MALAFAT_FIRM';
  // MUT-1899 (ADR-649 d7): a Malafat-synced profile whose money MTB3A owns is an ordinary Business here, firm or not.
  if (isMalafatFirm(organization)) return null;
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
 * not one Malafat syncs unless the operator switched MTB3A to own its money, MUT-1899: 403 PROFILE_KIND_NOT_ALLOWED), the caller owns or co-owns it (403 READ_ONLY_PROFILE NOT_OWNER;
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

/**
 * MUT-1339 (override on ADR-448 decision 29): with the inbox open to everyone, a person the operator switched off
 * (`invoice_inbox_off`) gets 404, as if the routes were not mounted. Read on every request, never cached.
 */
export function invoiceInboxDenied(store: LedgerStore): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (await hasFeature(store, sessionAuth(c).user.id, 'invoice_inbox_off')) throw new ApiError('NOT_FOUND', 'Not found');
    await next();
  };
}

/**
 * MUT-1294 (ADR-448 decision 29), lifted by MUT-1297 so the inbox and its copies address share one rule: while the inbox
 * is not for everyone, a person without the operator's `invoice_inbox` grant gets 404, as if the routes were not
 * mounted. Read on every request, never cached, so a revoke closes it on the next one (MUT-433 D6).
 */
export function invoiceInboxGrantOnly(store: LedgerStore): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!(await hasFeature(store, sessionAuth(c).user.id, 'invoice_inbox'))) throw new ApiError('NOT_FOUND', 'Not found');
    await next();
  };
}
