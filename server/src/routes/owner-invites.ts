import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { invitedAgain, withAuditMetadata } from '../invited-again.js';
import type { Context } from 'hono';
import { randomUUID } from 'node:crypto';
import { maskEmail } from '../accountants/grants.js';
import { generateSetupToken, setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { defaultDisplayName } from '../auth/self-service.js';
import { requestClientIp, sessionDigest } from '../auth/sessions.js';
import type { TurnstileVerifier } from '../auth/turnstile.js';
import { normalizeEmail, type PasswordHasher } from '../auth/users.js';
import { OWNERS_CEILING } from '../co-owners.js';
import { businessCapFor, profileOwnerCap, storeBusinessCapOf } from '../billing/owner-cap.js';
import { nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import type { HandoverRefusal } from '../co-owners.js';
import { ReviewersBusinessError } from '../reviewers.js';
import { ownedProfileCap } from './profiles.js';
import {
  OWNER_INVITE_SIGNUP_TRIAL,
  OWNER_INVITE_TTL_MS,
  ownerInviteAudit,
  ownerInviteUrl,
  ownerInviteView,
  unusableReasonOf,
  type OwnerInviteRefusal,
  type UnusableReason,
} from '../co-owner-invites.js';
import { tellInviterOfJoin } from '../notifications/member-joined.js';
import { NO_EVENT_PUSH, type EventPush } from '../push/event-push.js';
import { domainOf } from '../email/domains/screen.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import { newCredential, OWN_PASSWORDS, type NewAccountRules } from '../identity/new-account.js';
import { identityIdempotent } from '../idempotency.js';
import type { CurrentTerms } from '../legal.js';
import type { Logger } from '../logger.js';
import { isMalafatFirm, ownedProfileOf, personalProfileFor, profileOwnerOf } from '../personal-profile.js';
import type { RateLimiter } from '../rate-limit.js';
import type { AnswerHandoverResult, LedgerStore, Organization, OwnerInviteAcceptRefusal, OwnerInviteRecord, UserRecord } from '../repositories/ports.js';
import {
  CancelHandoverResponseSchema,
  EndOwnerInviteResponseSchema,
  ErrorEnvelopeSchema,
  HandoverAnswerResponseSchema,
  HandoverInviteParamSchema,
  HandoverRequestSchema,
  InviteOwnerRequestSchema,
  OwnerInviteAcceptResponseSchema,
  OwnerInviteCheckResponseSchema,
  OwnerInviteParamSchema,
  OwnerInviteSchema,
  OwnerInviteSignupRequestSchema,
  OwnerInviteSignupResponseSchema,
  OwnerInviteTokenRequestSchema,
  ProfileIdParamSchema,
} from '../schemas.js';
import { staleTerms, termsAcceptanceOf } from '../terms-acceptance.js';
import { isRefusedInviteDomain } from './accountants.js';
import { calendarDayOf, publicInviteGuard } from './invite-shared.js';
import { PERSON } from './security.js';
import { IdempotencyHeaderSchema } from './shared.js';
import { businessTrialStarted, type TrialEvents } from '../billing/trial-events.js';
import { businessName, profileNamesOf } from '../business-brand/names.js';

/**
 * MUT-1098 (ADR-387, epic MUT-1097): a Business profile's main owner invites a partner to own it with them.
 *
 *   Main owner (session; owns the profile, else 404/403 NOT_OWNER; a co-owner gets 403 NOT_CREATOR):
 *     POST   /v1/profiles/{profileId}/owner-invites             invite (mails the invitee, only them)
 *     DELETE /v1/profiles/{profileId}/owner-invites/{inviteId}  cancel a pending invite, or dismiss a declined/ended one
 *   Invitee:
 *     POST   /v1/owner-invites/check     public: what the invite is for (the token is the secret)
 *     POST   /v1/owner-invites/accept    session: only the exact invited address
 *     POST   /v1/owner-invites/decline   public: the token proves the mail arrived; no sign-in needed
 *     POST   /v1/owner-invites/signup    public, portal only: a new account from the link, accepted at once
 *   Handover (MUT-834, Q2 = B: the co-owner accepts within 14 days):
 *     POST   /v1/profiles/{profileId}/handover                 main owner: ask a co-owner to take the profile over
 *     DELETE /v1/profiles/{profileId}/handover                 main owner: cancel the pending request
 *     POST   /v1/owner-invites/{inviteId}/accept-handover     the co-owner asked, in the app (no token)
 *     POST   /v1/owner-invites/{inviteId}/decline-handover    the co-owner asked, in the app (no token)
 *     (the mailed link's token works with accept and decline above, like an invite's)
 *
 * Every route answers 404 while OWNER_INVITES is off (app.ts's dark-launch table). Owners see the invites on /v1/me and
 * the profile responses (`ownerInvites`), so there is no list route. Never callable by Malafat's delegated token.
 */

/** These act on the person (the profile, where there is one, is in the path), like GET /v1/me: no X-Mutaba3a-Profile. */
export const OWNER_INVITE_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'POST /v1/profiles/:profileId/owner-invites',
  'DELETE /v1/profiles/:profileId/owner-invites/:inviteId',
  'POST /v1/owner-invites/accept',
  // MUT-834: the handover request, its cancel, and the receiver's in-app answer.
  'POST /v1/profiles/:profileId/handover',
  'DELETE /v1/profiles/:profileId/handover',
  'POST /v1/owner-invites/:inviteId/accept-handover',
  'POST /v1/owner-invites/:inviteId/decline-handover',
]);

/** Every endpoint this file adds: the dark-launch switch (OWNER_INVITES off) answers 404 for each. */
export const OWNER_INVITE_ENDPOINTS: ReadonlySet<string> = new Set([
  ...OWNER_INVITE_ORGANIZATION_INDEPENDENT_ROUTES,
  'POST /v1/owner-invites/check',
  'POST /v1/owner-invites/decline',
  'POST /v1/owner-invites/signup',
]);

export interface OwnerInviteRouteOptions {
  store: LedgerStore;
  /** MUT-2598: whether a new password account may be made. Absent = yes. */
  newAccounts?: NewAccountRules;
  settings: SessionSettings;
  passwordHasher: PasswordHasher;
  /** The sign-in IP limiter, shared under its own key by the public routes. */
  ipLimiter: RateLimiter;
  /** Invites per main owner (OWNER_INVITE_POLICY). */
  inviteLimiter: RateLimiter;
  terms: CurrentTerms;
  mailer: Mailer;
  /** MUT-2528: the inviter hears of an accept. Absent = nothing. */
  eventPush?: EventPush;
  logger: Logger;
  /** The signup bot check (the self-service verifier), action "signup". */
  turnstile: TurnstileVerifier;
  /** MUT-1721: told when a co-owner invite's sign-up starts its trial. Absent = nothing. */
  trialEvents?: TrialEvents;
}

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

/** AC6: the 404 a token that can't be used answers, with what became of its invite. */
const UNUSABLE_REASON: Record<UnusableReason, string> = {
  not_found: 'INVITE_NOT_FOUND',
  used: 'INVITE_USED',
  cancelled: 'INVITE_CANCELLED',
  declined: 'INVITE_DECLINED',
  expired: 'INVITE_EXPIRED',
};

function inviteUnusable(reason: UnusableReason): ApiError {
  return new ApiError('NOT_FOUND', 'This invite can’t be used; ask for a new one', { reason: UNUSABLE_REASON[reason] });
}

function notCreator(): ApiError {
  return new ApiError('READ_ONLY_PROFILE', 'Only the profile’s main owner can invite or cancel', { reason: 'NOT_CREATOR' });
}

function managedInMalafat(): ApiError {
  return new ApiError('READ_ONLY_PROFILE', 'This firm’s settings and members are managed in Malafat', { reason: 'MANAGED_IN_MALAFAT' });
}

/** One answer per refusal (AC1–AC3). */
export function ownerInviteRefusalError(refusal: OwnerInviteRefusal | OwnerInviteAcceptRefusal, offer: { plan: string; nextPlan: string | null } | null = null): ApiError {
  switch (refusal.kind) {
    case 'managed_in_malafat':
      return managedInMalafat();
    case 'not_creator':
      return notCreator();
    case 'not_co_ownable':
      return new ApiError('CONFLICT', 'This profile can’t have co-owners', { reason: 'NOT_CO_OWNABLE' });
    case 'personal_profile':
      return new ApiError('CONFLICT', 'Your personal profile is yours alone; invite partners to a Business profile', { reason: 'PERSONAL_PROFILE' });
    case 'not_business':
      return new ApiError('CONFLICT', 'Only a Business profile can have co-owners', { reason: 'NOT_BUSINESS' });
    case 'self_invite':
      return new ApiError('VALIDATION_FAILED', 'You already own this profile; invite your partner’s address', { reason: 'SELF_INVITE' });
    case 'already_owner':
      return new ApiError('CONFLICT', 'This person already owns this profile', { reason: 'ALREADY_OWNER' });
    case 'role_conflict':
      return new ApiError('CONFLICT', 'This person is already on this profile with another role', { reason: 'ROLE_CHANGE_NOT_SUPPORTED', role: refusal.role });
    case 'user_disabled':
      return new ApiError('CONFLICT', 'This account is disabled', { reason: 'USER_DISABLED' });
    case 'already_invited':
      return new ApiError('CONFLICT', 'This address is already invited to this profile', { reason: 'ALREADY_INVITED' });
    case 'limit':
      return new ApiError('CONFLICT', 'This profile has all the owners it can', { reason: 'OWNER_LIMIT', limit: 'limit' in refusal ? refusal.limit : OWNERS_CEILING, ...(offer ? { plan: offer.plan, nextPlan: offer.nextPlan } : {}) });
    case 'email_mismatch':
      return new ApiError('INVITE_EMAIL_MISMATCH', 'This invite is for another address; sign in with it to accept', { maskedEmail: maskEmail(refusal.inviteEmail) });
  }
}

/** MUT-834: one answer per handover refusal (AC1–AC2). A plan refusal names the receiver's plan (the receiver acts on it). */
export function handoverRefusalError(refusal: HandoverRefusal | { kind: 'handover_pending' }, plan: { plan: Parameters<typeof planLimitError>[0]['plan']; canUpgrade: boolean } | null = null): ApiError {
  switch (refusal.kind) {
    case 'reviewers_business':
      return new ApiError('CONFLICT', new ReviewersBusinessError().message, { reason: 'REVIEWERS_BUSINESS' });
    case 'managed_in_malafat':
      return managedInMalafat();
    case 'not_co_ownable':
      return new ApiError('CONFLICT', 'This profile can’t be handed over', { reason: 'NOT_CO_OWNABLE' });
    case 'not_creator':
      return new ApiError('READ_ONLY_PROFILE', 'Only the profile’s main owner can hand it over', { reason: 'NOT_CREATOR' });
    case 'not_co_owner':
      return new ApiError('NOT_FOUND', 'Hand over to a co-owner of this profile', { reason: 'NOT_CO_OWNER' });
    case 'handover_pending':
      return new ApiError('CONFLICT', 'A handover of this profile is already waiting', { reason: 'HANDOVER_PENDING' });
    case 'profile_limit':
      return new ApiError('CONFLICT', 'The new main owner already has as many profiles as one person can own', { reason: 'PROFILE_LIMIT', limit: refusal.limit });
    case 'plan_limit':
      return planLimitError({ limit: 'businesses', plan: plan?.plan ?? 'none', nextPlan: plan ? nextPlanFor(plan.plan) : null, canUpgrade: plan?.canUpgrade ?? false, used: refusal.used, cap: refusal.cap });
  }
}

export function ownerInviteRoutes(options: OwnerInviteRouteOptions): OpenAPIHono<AppEnv> {
  const newAccounts = options.newAccounts ?? OWN_PASSWORDS;
  const { store, settings, passwordHasher, ipLimiter, inviteLimiter, terms, mailer, logger, turnstile, eventPush = NO_EVENT_PUSH } = options;
  const app = new OpenAPIHono<AppEnv>();

  const publicGuard = (c: Context<AppEnv>, nativeToo = false): Promise<Date> => publicInviteGuard(c, { settings, ipLimiter, keyPrefix: 'owner-invite', nativeToo });
  const portalOrigin = (c: Context<AppEnv>) => setupLinkOrigin(settings.portalOrigin, c.req.url);

  /** The profile at `profileId` if the caller is its main owner: 404 when they can't see it, 403 NOT_OWNER / NOT_CREATOR. */
  async function mainOwnerOf(user: UserRecord, profileId: string): Promise<Organization> {
    const organization = await ownedProfileOf(store, user.id, profileId);
    if (isMalafatFirm(organization)) throw managedInMalafat();
    if (profileOwnerOf(organization) !== user.id) throw notCreator();
    return organization;
  }

  /** Never throws and never changes the answer: a failed send leaves the invite PENDING (the row shows; cancel and invite again). */
  async function sendInvite(c: Context<AppEnv>, invite: OwnerInviteRecord, token: string, inviter: UserRecord, organization: Organization): Promise<void> {
    try {
      const result = await mailer.send({
        to: invite.inviteEmail,
        template: 'owner-invite',
        locale: invite.locale,
        vars: {
          inviterName: inviter.displayName.trim() || inviter.email,
          profileName: await businessName(store, organization, invite.locale),
          link: ownerInviteUrl(portalOrigin(c), token),
          expiresOn: calendarDayOf(invite.expiresAt, organization.timezone),
        },
        idempotencyKey: `owner-invite:${invite.id}`,
      });
      if (result.status !== 'sent') logger.info({ template: 'owner-invite', outcome: result.status }, 'owner invite not sent');
    } catch (err) {
      logger.error({ err, template: 'owner-invite' }, 'owner invite failed');
    }
  }

  /** MUT-1098, MUT-2528: the main owner hears the invite was taken. Never throws. */
  async function sendAccepted(c: Context<AppEnv>, invite: OwnerInviteRecord, accepter: Pick<UserRecord, 'displayName' | 'email'>): Promise<void> {
    await tellInviterOfJoin({ store, mailer, eventPush, logger }, { invitedByUserId: invite.invitedByUserId, organizationId: invite.organizationId, accepter, locale: invite.locale, origin: portalOrigin(c), mailKey: `owner-invite-accepted:${invite.id}` }, c.get('now')());
  }

  /** MUT-834: the request mail to the co-owner asked, in their app language. Never throws (the row shows; cancel and ask again). */
  async function sendHandoverRequest(c: Context<AppEnv>, invite: OwnerInviteRecord, token: string, from: UserRecord, organization: Organization): Promise<void> {
    try {
      const result = await mailer.send({
        to: invite.inviteEmail,
        template: 'owner-handover',
        locale: invite.locale,
        vars: { name: from.displayName.trim() || from.email, profileName: await businessName(store, organization, invite.locale), link: ownerInviteUrl(portalOrigin(c), token), expiresOn: calendarDayOf(invite.expiresAt, organization.timezone) },
        idempotencyKey: `owner-handover:${invite.id}`,
      });
      if (result.status !== 'sent') logger.info({ template: 'owner-handover', outcome: result.status }, 'handover request not sent');
    } catch (err) {
      logger.error({ err, template: 'owner-handover' }, 'handover request failed');
    }
  }

  /** MUT-834: once a handover takes effect, the old main owner hears who owns it now, in their app language. Never throws. */
  async function sendHandedOver(c: Context<AppEnv>, inviteId: string, organization: Organization, fromUserId: string, receiver: Pick<UserRecord, 'displayName' | 'email'>): Promise<void> {
    try {
      const from = await store.users.getById(fromUserId);
      if (!from) return;
      const result = await mailer.send({
        to: from.email,
        template: 'owner-handed-over',
        locale: from.locale,
        vars: { name: receiver.displayName.trim() || receiver.email, profileName: await businessName(store, organization, from.locale), link: `${portalOrigin(c).replace(/\/+$/, '')}/p/${organization.id}` },
        idempotencyKey: `owner-handed-over:${inviteId}`,
      });
      if (result.status !== 'sent') logger.info({ template: 'owner-handed-over', outcome: result.status }, 'handed-over note not sent');
    } catch (err) {
      logger.error({ err, template: 'owner-handed-over' }, 'handed-over note failed');
    }
  }

  /** MUT-834: the receiver's answer, by the in-app id or the mailed token; the caps are the receiver's, read now. */
  async function answerHandover(c: Context<AppEnv>, user: UserRecord, by: { inviteId: string } | { tokenDigest: string }, answer: 'accept' | 'decline'): Promise<Extract<AnswerHandoverResult, { kind: 'accepted' | 'already_accepted' | 'declined' }>> {
    const now = c.get('now')();
    const cap = answer === 'accept' ? await businessCapFor(store, user.id, now) : null;
    const result = await store.ownerInvites.answerHandover({ by, userId: user.id, answer, at: now, maxOwnedProfiles: ownedProfileCap(c), businessCap: storeBusinessCapOf(cap), requestId: c.get('requestId') });
    switch (result.kind) {
      case 'accepted':
        await sendHandedOver(c, result.invite.id, result.organization, result.fromUserId, user);
        return result;
      case 'already_accepted':
      case 'declined':
        return result;
      case 'unusable':
        throw inviteUnusable(result.reason);
      case 'not_target':
        // In the app, a request to someone else is not theirs to see; from the link, the page says which address it is for.
        if ('inviteId' in by) throw new ApiError('NOT_FOUND', 'Handover not found');
        throw ownerInviteRefusalError({ kind: 'email_mismatch', inviteEmail: result.inviteEmail });
      default:
        throw handoverRefusalError(result, cap ? { plan: cap.plan, canUpgrade: c.get('planCheckout') } : null);
    }
  }

  // ---- The main owner -------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/profiles/{profileId}/owner-invites',
      tags: ['Profiles'],
      summary: 'Invite a partner to own this Business profile with you',
      description:
        'MUT-1098 (ADR-387). The main owner only (403 READ_ONLY_PROFILE, details.reason NOT_CREATOR; MANAGED_IN_MALAFAT on a Malafat-synced firm). Mails the address alone a link that works for 14 days (`/owner-invite#token`); the link is never returned. A pending invite holds an owner seat: owners plus pending invites never pass `ownerLimit` (409 CONFLICT OWNER_LIMIT {limit}), checked under the profile’s row lock. MUT-704: with PAID_BUSINESS_CAPS on, `limit` is the creator’s plan: Starter and Solo 1 (no partners), Business and Firm 3, and the refusal adds `plan` and `nextPlan` so a client can offer a move up; owners a profile already has are never removed. ' +
        'Refused: your own address (422 SELF_INVITE), a disposable or relay address (422 INVITE_ADDRESS_REFUSED), an owner (409 ALREADY_OWNER), an address already invited here (409 ALREADY_INVITED), a member with another role (409 ROLE_CHANGE_NOT_SUPPORTED), a disabled account (409 USER_DISABLED), your personal profile (409 PERSONAL_PROFILE), a Personal-type profile (409 NOT_BUSINESS). 20 invites an hour (429). Since 1.253.0-mut1098.',
      security: PERSON,
      middleware: [identityIdempotent(store, 'ownerInvites.invite')] as const,
      request: { params: ProfileIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(InviteOwnerRequestSchema) },
      responses: {
        201: { description: 'Invited (pending)', content: { 'application/json': { schema: OwnerInviteSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER, NOT_CREATOR or MANAGED_IN_MALAFAT'),
        404: errorResponse('No such profile for you, or owner invites are off on this server'),
        409: errorResponse('CONFLICT: details.reason EARLIER_ACCESS { role, from, until } (earlierAccess ASK), OWNER_LIMIT, ALREADY_OWNER, ALREADY_INVITED, ROLE_CHANGE_NOT_SUPPORTED, USER_DISABLED, PERSONAL_PROFILE, NOT_BUSINESS or NOT_CO_OWNABLE'),
        422: errorResponse('VALIDATION_FAILED: not an address, or details.reason SELF_INVITE or INVITE_ADDRESS_REFUSED'),
        429: errorResponse('RATE_LIMITED: too many invites this hour'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId } = c.req.valid('param');
      const body = c.req.valid('json');
      const organization = await mainOwnerOf(user, profileId);
      const now = c.get('now')();
      const budget = await inviteLimiter.check(`owner-invite:${user.id}`, now);
      if (!budget.allowed) {
        c.header('Retry-After', String(budget.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many invites; try again later', { retryAfterSeconds: budget.retryAfterSeconds });
      }
      const email = normalizeEmail(body.email);
      if (isRefusedInviteDomain(domainOf(email))) throw new ApiError('VALIDATION_FAILED', 'Invite your partner’s own address, not a throwaway or forwarding one', { reason: 'INVITE_ADDRESS_REFUSED' });
      const token = generateSetupToken();
      const requestId = c.get('requestId');
      const again = await invitedAgain(store, { organizationId: organization.id, email, choice: body.earlierAccess, actorId: user.id, requestId, at: now });
      // MUT-704: the seats follow the creator's plan (the main owner is the creator): Starter none, a paid plan has no number (MUT-2634).
      // MUT-1722: a Malafat-covered profile takes Firm's.
      const { cap: planCap, plan } = await profileOwnerCap(store, organization, user.id, now);
      const result = await store.ownerInvites.invite({
        organizationId: organization.id,
        actorId: user.id,
        actorEmail: user.email,
        inviteEmail: email,
        locale: body.locale ?? user.locale,
        tokenDigest: sessionDigest(settings.pepper, token),
        at: now,
        expiresAt: new Date(now.getTime() + OWNER_INVITE_TTL_MS),
        planCap,
        auditFor: (invite) => [withAuditMetadata(ownerInviteAudit(invite, 'owner_invite.invited', user.id, requestId), again)],
      });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Profile not found');
      if (result.kind !== 'created') throw ownerInviteRefusalError(result, planCap !== null ? { plan, nextPlan: nextPlanFor(plan) } : null);
      await sendInvite(c, result.invite, token, user, organization);
      return c.json(ownerInviteView(result.invite, now)!, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/profiles/{profileId}/owner-invites/{inviteId}',
      tags: ['Profiles'],
      summary: 'Cancel a pending owner invite, or dismiss a declined or ended one',
      description:
        'MUT-1098 (ADR-387). The main owner only (403 READ_ONLY_PROFILE NOT_CREATOR). Answers `result: cancelled` or `dismissed`. A pending invite is cancelled (its seat frees and its link stops working); a declined or ended one leaves the Owners section. 404 for an invite that is neither (accepted, cancelled, dismissed, or on another profile).',
      security: PERSON,
      middleware: [identityIdempotent(store, 'ownerInvites.end')] as const,
      request: { params: OwnerInviteParamSchema, headers: IdempotencyHeaderSchema },
      responses: {
        200: { description: 'Cancelled, or dismissed', content: { 'application/json': { schema: EndOwnerInviteResponseSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER, NOT_CREATOR or MANAGED_IN_MALAFAT'),
        404: errorResponse('No such profile or invite, or owner invites are off on this server'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, inviteId } = c.req.valid('param');
      const organization = await mainOwnerOf(user, profileId);
      const result = await store.ownerInvites.end({ organizationId: organization.id, inviteId, actorId: user.id, at: c.get('now')(), requestId: c.get('requestId') });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Invite not found');
      // 200 with a body, not 204: the Idempotency-Key replay answers with the stored JSON.
      return c.json({ result: result.kind }, 200);
    },
  );

  // ---- The invitee ------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/owner-invites/check',
      tags: ['Sessions'],
      summary: 'What an owner invite is for, before signing in or up',
      description:
        'MUT-1098 (ADR-387): the token from the link’s fragment, in the body. An expired invite answers 200 with `state: expired`; one that can’t be used answers 404 with details.reason INVITE_NOT_FOUND, INVITE_USED, INVITE_CANCELLED or INVITE_DECLINED (the token is the secret, so naming its state tells nothing new). The phone app may call it without a browser origin.',
      security: [],
      request: { body: jsonBody(OwnerInviteTokenRequestSchema) },
      responses: {
        200: { description: 'The invite', content: { 'application/json': { schema: OwnerInviteCheckResponseSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND, details.reason INVITE_NOT_FOUND, INVITE_USED, INVITE_CANCELLED or INVITE_DECLINED (or owner invites are off)'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c, true);
      const invite = await store.ownerInvites.findByDigest(sessionDigest(settings.pepper, c.req.valid('json').token));
      const reason = unusableReasonOf(invite, now);
      if (!invite || (reason && reason !== 'expired')) throw inviteUnusable(reason ?? 'not_found');
      const [organization, inviter] = await Promise.all([store.organizations.getById(invite.organizationId), invite.invitedByUserId ? store.users.getById(invite.invitedByUserId) : null]);
      if (!organization) throw inviteUnusable('not_found');
      return c.json(
        {
          kind: invite.kind,
          profileName: organization.name,
          ...(await profileNamesOf(store, organization.id)),
          inviterName: inviter ? inviter.displayName.trim() || inviter.email : null,
          maskedEmail: maskEmail(invite.inviteEmail),
          state: reason === 'expired' ? ('expired' as const) : ('open' as const),
          expiresAt: invite.expiresAt.toISOString(),
          termsVersion: terms.version,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/owner-invites/accept',
      tags: ['Sessions'],
      summary: 'Accept an owner invite as the signed-in person',
      description:
        'MUT-1098 (ADR-387). Only the exact invited address (403 INVITE_EMAIL_MISMATCH with details.maskedEmail; no colleague-domain rule). MUT-834: a handover request’s token (check says kind HANDOVER) makes the signed-in co-owner asked the main owner, as POST /v1/owner-invites/{inviteId}/accept-handover does (same refusals: 409 PROFILE_LIMIT, 409 PLAN_LIMIT, 403 INVITE_EMAIL_MISMATCH for anyone else). Makes you an owner of the profile under its row lock; no plan of yours is needed. An accountant grant you held on it ends. 409 CONFLICT ALREADY_OWNER, ROLE_CHANGE_NOT_SUPPORTED or OWNER_LIMIT. A retry after your own accept answers 200 again; a used, cancelled, declined or expired link answers 404 with its details.reason. The main owner gets one mail, and since 1.606.0-mut2528 a `member_joined` push and bell row.',
      security: PERSON,
      middleware: [identityIdempotent(store, 'ownerInvites.accept')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(OwnerInviteTokenRequestSchema) },
      responses: {
        200: { description: 'Accepted: the profile is now among your own on /v1/me', content: { 'application/json': { schema: OwnerInviteAcceptResponseSchema } } },
        403: errorResponse('INVITE_EMAIL_MISMATCH'),
        404: errorResponse('NOT_FOUND, details.reason INVITE_NOT_FOUND, INVITE_USED, INVITE_CANCELLED, INVITE_DECLINED or INVITE_EXPIRED'),
        409: errorResponse('CONFLICT, details.reason ALREADY_OWNER, ROLE_CHANGE_NOT_SUPPORTED, OWNER_LIMIT, PERSONAL_PROFILE, NOT_BUSINESS or NOT_CO_OWNABLE'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const tokenDigest = sessionDigest(settings.pepper, c.req.valid('json').token);
      // MUT-834: a handover request's link accepts through the same route (signed in as the co-owner asked).
      if ((await store.ownerInvites.findByDigest(tokenDigest))?.kind === 'HANDOVER') {
        const answered = await answerHandover(c, user, { tokenDigest }, 'accept');
        const handedOver = await store.organizations.getById(answered.invite.organizationId);
        return c.json({ profileId: answered.invite.organizationId, profileName: handedOver?.name ?? '' }, 200);
      }
      const result = await store.ownerInvites.accept({
        tokenDigest,
        userId: user.id,
        userEmail: user.email,
        at: c.get('now')(),
        requestId: c.get('requestId'),
      });
      if (result.kind === 'unusable') throw inviteUnusable(result.reason);
      if (result.kind !== 'accepted' && result.kind !== 'already_accepted') throw ownerInviteRefusalError(result);
      if (result.kind === 'accepted') await sendAccepted(c, result.invite, user);
      const organization = await store.organizations.getById(result.invite.organizationId);
      return c.json({ profileId: result.invite.organizationId, profileName: organization?.name ?? '' }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/owner-invites/decline',
      tags: ['Sessions'],
      summary: 'Decline an owner invite, signed in or not',
      description:
        'MUT-1098 (ADR-387). The token proves the mail arrived, so no sign-in is needed. The main owner sees the invite as declined until they dismiss it; its seat frees. A link that can’t be used answers 404 with its details.reason. The phone app may call it without a browser origin.',
      security: [],
      request: { body: jsonBody(OwnerInviteTokenRequestSchema) },
      responses: {
        204: { description: 'Declined' },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND, details.reason INVITE_NOT_FOUND, INVITE_USED, INVITE_CANCELLED, INVITE_DECLINED or INVITE_EXPIRED'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c, true);
      const result = await store.ownerInvites.decline({ tokenDigest: sessionDigest(settings.pepper, c.req.valid('json').token), at: now, requestId: c.get('requestId') });
      if (result.kind === 'unusable') throw inviteUnusable(result.reason);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/owner-invites/signup',
      tags: ['Sessions'],
      summary: 'Create an account from an owner invite, and accept it',
      description:
        'MUT-1098 (ADR-387). The account takes the invited address, which the link proves: ACTIVE at once (no signup review), with its own personal profile (the shared profile’s currency and timezone unless given), the same free trial as any new account (none while Starter is on), and an owner of the shared profile, which needs no plan of theirs. Issues no session: sign in through POST /v1/sessions with the email and password. 409 CONFLICT ACCOUNT_EXISTS when the address already has an account (sign in and accept instead). The Turnstile check is the signup one (403 CHECK_FAILED). The phone signs up with its own emailed code and then calls accept.',
      security: [],
      request: { body: jsonBody(OwnerInviteSignupRequestSchema) },
      responses: {
        201: { description: 'Created and accepted', content: { 'application/json': { schema: OwnerInviteSignupResponseSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST or CHECK_FAILED'),
        404: errorResponse('NOT_FOUND, details.reason INVITE_NOT_FOUND, INVITE_USED, INVITE_CANCELLED, INVITE_DECLINED or INVITE_EXPIRED'),
        409: errorResponse('CONFLICT (ACCOUNT_EXISTS or OWNER_LIMIT), or TERMS_VERSION_STALE'),
        422: errorResponse('Validation failed (the password is 12 to 128 characters)'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c);
      const body = c.req.valid('json');
      const ip = requestClientIp((name) => c.req.header(name), settings);
      // Our own idempotency key, never the client's (self-service review #1).
      if (!(await turnstile.verify(body.turnstileToken, { ip: ip === 'unknown' ? null : ip, action: 'signup', idempotencyKey: randomUUID() }))) {
        throw new ApiError('CHECK_FAILED', 'The check didn’t pass; try again');
      }
      const tokenDigest = sessionDigest(settings.pepper, body.token);
      const invite = await store.ownerInvites.findByDigest(tokenDigest);
      const reason = unusableReasonOf(invite, now);
      if (!invite || reason) throw inviteUnusable(reason ?? 'not_found');
      if (body.acceptedTermsVersion !== terms.version) throw staleTerms(terms);
      if (await store.users.findByEmail(invite.inviteEmail)) throw accountExists();
      const organization = await store.organizations.getById(invite.organizationId);
      if (!organization) throw inviteUnusable('not_found');
      const credential = await newCredential({ rules: newAccounts, store, passwordHasher }, { password: body.password, idToken: body.idToken, email: invite.inviteEmail, now: c.get('now')() });
      // A fresh instant after the slow hash, as the setup redeem takes.
      const at = c.get('now')();
      const displayName = body.displayName ?? defaultDisplayName(invite.inviteEmail);
      const signupTrial = OWNER_INVITE_SIGNUP_TRIAL && !store.billing.starterPlan;
      const result = await store.ownerInvites.signupAndAccept({
        tokenDigest,
        at,
        ...credential,
        displayName,
        personal: personalProfileFor(invite.locale, { defaultCurrency: body.defaultCurrency ?? organization.defaultCurrency, timezone: body.timezone ?? organization.timezone }),
        terms: termsAcceptanceOf(terms, body.termsLocale ?? invite.locale, 'cookie', body.clientRelease),
        // MUT-2630 (Basel: no trial): the self-service trial only where there is no free plan to start on.
        trialStartsAt: signupTrial ? at : null,
        requestId: c.get('requestId'),
      });
      if (result.kind === 'account_exists') throw accountExists();
      if (result.kind === 'unusable') throw inviteUnusable(result.reason);
      if (result.kind !== 'created') throw ownerInviteRefusalError(result);
      await sendAccepted(c, result.invite, result.user);
      if (signupTrial) options.trialEvents?.trialStarted(businessTrialStarted());
      return c.json({ email: result.user.email, status: 'ACTIVE' as const, profileId: organization.id, profileName: organization.name }, 201);
    },
  );

  // ---- MUT-834: handover (Q2 = B) ------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/profiles/{profileId}/handover',
      tags: ['Profiles'],
      summary: 'Ask a co-owner to take this profile over as its main owner',
      description:
        'MUT-834 (ADR-387 amendment). The main owner only (403 READ_ONLY_PROFILE, details.reason NOT_CREATOR), to a current co-owner (404 NOT_FOUND, details.reason NOT_CO_OWNER). Writes a pending request (`ownerInvites` row, kind HANDOVER, `targetUserId`) that the co-owner accepts within 14 days, and mails them a link (`/owner-invite#token`). The main owner keeps every right until then. One at a time (409 CONFLICT HANDOVER_PENDING). The receiver’s caps are checked when they accept: 409 PROFILE_LIMIT, or 409 PLAN_LIMIT (limit businesses). On accept, the receiver becomes the main owner and billing follows them; the old main owner stays a co-owner and may leave. Since 1.284.0-mut834.',
      security: PERSON,
      middleware: [identityIdempotent(store, 'ownerInvites.handover')] as const,
      request: { params: ProfileIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(HandoverRequestSchema) },
      responses: {
        201: { description: 'Requested (pending)', content: { 'application/json': { schema: OwnerInviteSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER, NOT_CREATOR or MANAGED_IN_MALAFAT'),
        404: errorResponse('No such profile for you, the person is not one of its co-owners (details.reason NOT_CO_OWNER), or owner invites are off'),
        409: errorResponse('CONFLICT: details.reason HANDOVER_PENDING or NOT_CO_OWNABLE'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId } = c.req.valid('param');
      const { toUserId } = c.req.valid('json');
      const organization = await mainOwnerOf(user, profileId);
      const receiver = await store.users.getById(toUserId);
      if (!receiver) throw handoverRefusalError({ kind: 'not_co_owner' });
      const now = c.get('now')();
      const token = generateSetupToken();
      const result = await store.ownerInvites.requestHandover({
        organizationId: organization.id,
        actorId: user.id,
        toUserId,
        // The mail goes to a person with an account: their own app language.
        locale: receiver.locale,
        tokenDigest: sessionDigest(settings.pepper, token),
        at: now,
        expiresAt: new Date(now.getTime() + OWNER_INVITE_TTL_MS),
        requestId: c.get('requestId'),
      });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Profile not found');
      if (result.kind !== 'created') throw handoverRefusalError(result);
      await sendHandoverRequest(c, result.invite, token, user, organization);
      return c.json(ownerInviteView(result.invite, now)!, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/profiles/{profileId}/handover',
      tags: ['Profiles'],
      summary: 'Cancel the pending handover request',
      description: 'MUT-834. The main owner only (403 READ_ONLY_PROFILE NOT_CREATOR). The request’s link stops working and it leaves the Owners section. 404 when no request is pending (an ended or declined one is dismissed with DELETE /v1/profiles/{profileId}/owner-invites/{inviteId}).',
      security: PERSON,
      middleware: [identityIdempotent(store, 'ownerInvites.cancelHandover')] as const,
      request: { params: ProfileIdParamSchema, headers: IdempotencyHeaderSchema },
      responses: {
        200: { description: 'Cancelled', content: { 'application/json': { schema: CancelHandoverResponseSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER, NOT_CREATOR or MANAGED_IN_MALAFAT'),
        404: errorResponse('No such profile, no pending handover, or owner invites are off'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const organization = await mainOwnerOf(user, c.req.valid('param').profileId);
      const now = c.get('now')();
      const pending = (await store.ownerInvites.listFor([organization.id])).find((i) => i.kind === 'HANDOVER' && ownerInviteView(i, now)?.state === 'pending');
      if (!pending) throw new ApiError('NOT_FOUND', 'No handover is waiting');
      const result = await store.ownerInvites.end({ organizationId: organization.id, inviteId: pending.id, actorId: user.id, at: now, requestId: c.get('requestId') });
      if (result.kind !== 'cancelled') throw new ApiError('NOT_FOUND', 'No handover is waiting');
      return c.json({ result: 'cancelled' as const }, 200);
    },
  );

  for (const answer of ['accept', 'decline'] as const) {
    app.openapi(
      createRoute({
        method: 'post',
        path: `/v1/owner-invites/{inviteId}/${answer}-handover`,
        tags: ['Profiles'],
        summary: answer === 'accept' ? 'Take a profile over as its main owner (the co-owner asked)' : 'Decline taking a profile over (the co-owner asked)',
        description:
          answer === 'accept'
            ? 'MUT-834. Signed in as the co-owner the request names (`handoverOffers` on /v1/me); anyone else gets 404. Under the profile’s row lock: you become the main owner (billing follows you), the old main owner stays a co-owner. Refused while your caps have no room: 409 CONFLICT PROFILE_LIMIT {limit}, or 409 PLAN_LIMIT (limit businesses, plan, nextPlan, cap); the request stays open. A used, cancelled, declined or expired request answers 404 with its details.reason. A retry after your own accept answers 200 again. The old main owner gets one mail.'
            : 'MUT-834. Signed in as the co-owner the request names; anyone else gets 404. The main owner sees it as declined and may ask again. A request that can’t be used answers 404 with its details.reason.',
        security: PERSON,
        middleware: [identityIdempotent(store, `ownerInvites.${answer}Handover`)] as const,
        request: { params: HandoverInviteParamSchema, headers: IdempotencyHeaderSchema },
        responses: {
          200: { description: answer === 'accept' ? 'You are the main owner' : 'Declined', content: { 'application/json': { schema: HandoverAnswerResponseSchema } } },
          404: errorResponse('NOT_FOUND: not your request, or details.reason INVITE_NOT_FOUND, INVITE_USED, INVITE_CANCELLED, INVITE_DECLINED or INVITE_EXPIRED (or owner invites are off)'),
          ...(answer === 'accept' ? { 409: errorResponse('CONFLICT, details.reason PROFILE_LIMIT, NOT_CO_OWNER or NOT_CO_OWNABLE; or PLAN_LIMIT') } : {}),
        },
      }),
      async (c) => {
        const { user } = c.get('identity');
        const result = await answerHandover(c, user, { inviteId: c.req.valid('param').inviteId }, answer);
        const organization = await store.organizations.getById(result.invite.organizationId);
        return c.json({ result: answer === 'accept' ? ('accepted' as const) : ('declined' as const), profileId: result.invite.organizationId, profileName: organization?.name ?? '' }, 200);
      },
    );
  }

  return app;
}

function accountExists(): ApiError {
  return new ApiError('CONFLICT', 'This address already has an MTB3A account; sign in and accept the invite', { reason: 'ACCOUNT_EXISTS' });
}
