import type { Context } from 'hono';
import { generateSetupToken, setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { sessionDigest } from '../auth/sessions.js';
import { normalizeEmail } from '../auth/users.js';
import { isListedDomain, loadDomainList } from '../email/domains/lists.js';
import { domainOf } from '../email/domains/screen.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import { invitedAgain, withAuditMetadata, type EarlierAccessChoice } from '../invited-again.js';
import type { Logger } from '../logger.js';
import type { RateLimiter } from '../rate-limit.js';
import type { AccountantGrantRecord, LedgerStore, Organization, UserRecord } from '../repositories/ports.js';
import { calendarDayOf } from '../routes/invite-shared.js';
import { ACCOUNTANT_INVITE_TTL_MS, accountantInviteUrl, grantAudit } from './grants.js';
import { businessName } from '../business-brand/names.js';

/** Decision A: an invite never goes to a disposable or relay address (the same lists signup refuses or reviews). */
let refusedInviteLists: ReadonlySet<string>[] | null = null;
export function isRefusedInviteDomain(domain: string): boolean {
  refusedInviteLists ??= (['disposable', 'relay'] as const).map((name) => loadDomainList(name));
  return refusedInviteLists.some((list) => isListedDomain(domain, list));
}

export interface InviteAccountantDeps {
  store: LedgerStore;
  settings: SessionSettings;
  /** Invites per owner (ACCOUNTANT_INVITE_POLICY). */
  inviteLimiter: RateLimiter;
  /** ACCOUNTANTS_PER_PROFILE_MAX. */
  maxPerProfile: number;
  mailer: Mailer;
  logger: Logger;
}

/**
 * MUT-559 (ADR-245): an owner's invite of an accountant, for MTB3A's own screens and the setup page (MUT-2506): the
 * hourly budget, the address rules, the grant and the mail. The caller has checked that `owner` owns the profile.
 */
export async function inviteAccountant(
  c: Context<AppEnv>,
  deps: InviteAccountantDeps,
  input: { owner: UserRecord; organization: Organization; email: string; locale?: UserRecord['locale'] | undefined; canWrite?: boolean | undefined; earlierAccess?: EarlierAccessChoice | undefined; now: Date },
): Promise<AccountantGrantRecord> {
  const { store, settings, inviteLimiter, maxPerProfile, mailer, logger } = deps;
  const { owner, organization, now } = input;
  const budget = await inviteLimiter.check(`accountant-invite:${owner.id}`, now);
  if (!budget.allowed) {
    c.header('Retry-After', String(budget.retryAfterSeconds));
    throw new ApiError('RATE_LIMITED', 'Too many invites; try again later', { retryAfterSeconds: budget.retryAfterSeconds });
  }
  const email = normalizeEmail(input.email);
  if (email === normalizeEmail(owner.email)) throw new ApiError('VALIDATION_FAILED', 'You already have this profile; invite your accountant’s address', { reason: 'SELF_INVITE' });
  // Decision A: no invite to a throwaway or forwarding address (webmail is fine: only its exact address can accept).
  if (isRefusedInviteDomain(domainOf(email))) throw new ApiError('VALIDATION_FAILED', 'Invite your accountant’s own address, not a throwaway or forwarding one', { reason: 'INVITE_ADDRESS_REFUSED' });
  const token = generateSetupToken();
  const requestId = c.get('requestId');
  const again = await invitedAgain(store, { organizationId: organization.id, email, choice: input.earlierAccess, actorId: owner.id, requestId, at: now });
  const result = await store.accountantGrants.invite({
    organizationId: organization.id,
    inviteEmail: email,
    locale: input.locale ?? owner.locale,
    invitedByUserId: owner.id,
    tokenDigest: sessionDigest(settings.pepper, token),
    at: now,
    expiresAt: new Date(now.getTime() + ACCOUNTANT_INVITE_TTL_MS),
    max: maxPerProfile,
    // MUT-1725 (ADR-512 d5): the owner's write switch on the invite, on unless they turn it off.
    canWrite: input.canWrite ?? true,
    auditFor: (grant) => [withAuditMetadata(grantAudit(grant, 'accountant.invited', owner.id, requestId), again)],
  });
  if (result.kind === 'already_invited') throw new ApiError('CONFLICT', 'This address is already invited to this profile', { reason: 'ALREADY_INVITED' });
  if (result.kind === 'limit') throw new ApiError('CONFLICT', `This profile already has ${result.count} accountants or invites, the most it can`, { reason: 'ACCOUNTANT_LIMIT', limit: maxPerProfile });
  // Never throws and never changes the answer, like the passkey notice: a failed send leaves the grant PENDING.
  try {
    const sent = await mailer.send({
      to: result.grant.inviteEmail,
      template: 'accountant-invite',
      locale: result.grant.locale,
      vars: {
        ownerName: owner.displayName,
        profileName: await businessName(store, organization, result.grant.locale),
        link: accountantInviteUrl(setupLinkOrigin(settings.portalOrigin, c.req.url), token),
        expiresOn: calendarDayOf(result.grant.inviteExpiresAt, organization.timezone),
      },
      idempotencyKey: `accountant-invite:${result.grant.id}`,
    });
    if (sent.status !== 'sent') logger.info({ template: 'accountant-invite', outcome: sent.status }, 'accountant invite not sent');
  } catch (err) {
    logger.error({ err, template: 'accountant-invite' }, 'accountant invite failed');
  }
  return result.grant;
}
