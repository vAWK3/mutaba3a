import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { invitedAgain, withAuditMetadata } from '../invited-again.js';
import { EarlierAccessSchema } from '../schemas.js';
import type { Context } from 'hono';
import { maskEmail } from '../accountants/grants.js';
import { generateSetupToken, setupLinkOrigin, SETUP_TOKEN_PATTERN } from '../auth/account-setup.js';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { sessionAuth, type AppEnv, type SessionAuth, type SessionSettings } from '../auth/middleware.js';
import { defaultDisplayName } from '../auth/self-service.js';
import { isSamePortalOrigin, requestClientIp, sessionDigest } from '../auth/sessions.js';
import { normalizeEmail, type PasswordHasher } from '../auth/users.js';
import { nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import type { LimitsTable } from '../billing/plan-limits.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import {
  FIRM_INVITATION_TTL_MS,
  invitationAudit,
  invitationDeadState,
  MEMBER_REMOVED_ACTION,
  MEMBER_ROLE_CHANGED_ACTION,
  teamGateReason,
  type TeamGateReason,
} from '../firm.js';
import { idempotent } from '../idempotency.js';
import { tellInviterOfJoin } from '../notifications/member-joined.js';
import { NO_EVENT_PUSH, type EventPush } from '../push/event-push.js';
import type { CurrentTerms } from '../legal.js';
import type { Logger } from '../logger.js';
import { personalProfileFor } from '../personal-profile.js';
import type { RateLimiter } from '../rate-limit.js';
import type { FirmInvitationDeadState, FirmInvitationRecord, FirmInvitationRefusal, LedgerStore, Organization, UserRecord } from '../repositories/ports.js';
import { newCredential, OWN_PASSWORDS, type NewAccountRules } from '../identity/new-account.js';
import { BarmajiyatIdTokenSchema, ClientReleaseSchema, CurrencySchema, ErrorEnvelopeSchema, NewPasswordSchema, onePasswordOrIdToken, TermsVersionSchema, UserLocaleSchema } from '../schemas.js';
import { staleTerms, termsAcceptanceOf } from '../terms-acceptance.js';
import { isValidTimezone } from '../dates.js';
import { ownLineMeterOf, payerPlanOf } from '../usage/plan-of.js';
import { stockLimitOf } from '../usage/caps.js';
import type { TeamRoster } from '../identity/team-roster.js';
import { PERSON } from './security.js';
import { businessName, firmNamesOf } from '../business-brand/names.js';
import { BusinessNamesSchema } from '../schemas.js';

/**
 * MUT-306 (firm-books D3, D10; ADR-099 amendment "invites"): a firm owner's staff, through the API.
 *
 *   Owner (session, the selected firm's OWNER; 403 ROLE_NOT_PERMITTED { domain: members } for any other role):
 *     POST   /v1/members/invitations                       invite {email, role}: always 202 {status: sent, expiresAt}
 *     POST   /v1/members/invitations/{invitationId}/resend a new link and 7 more days
 *     POST   /v1/members/invitations/{invitationId}/revoke the link stops working
 *     POST   /v1/members                                   give somebody on the business's Barmajiyat team a role (MUT-1893)
 *     PATCH  /v1/members/{userId}                          change a role (only an OWNER, so only an OWNER grants OWNER)
 *     DELETE /v1/members/{userId}                          remove a member: their records stay, their sessions lose the firm
 *   Invitee:
 *     POST   /v1/invitations/check                         public: what a link is for (410 when it is dead)
 *     POST   /v1/invitations/redeem                        public: a new address creates its account (never an existing one)
 *     POST   /v1/invitations/{invitationId}/accept|decline session: the invited address only
 *
 * The link goes only to the invited address (D10): the owner never sees it, and the invite answers the same whether
 * or not the address has an account, or is already a member (D3). No route here mints a setup or reset link. Every
 * team check goes through firm.ts `teamFeaturesOn` (via `teamRefusal`).
 */

/** The invitee's two session routes name no profile. */
export const FIRM_INVITATION_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['POST /v1/invitations/:invitationId/accept', 'POST /v1/invitations/:invitationId/decline']);

export interface FirmMemberRouteOptions {
  store: LedgerStore;
  /** MUT-2598: whether a new password account may be made. Absent = yes. */
  newAccounts?: NewAccountRules;
  settings: SessionSettings;
  passwordHasher: PasswordHasher;
  /** The sign-in IP limiter, shared under its own key by the two public routes. */
  ipLimiter: RateLimiter;
  /** FIRM_INVITE_POLICY: invites per owner per hour, and per firm per day. */
  ownerLimiter: RateLimiter;
  firmLimiter: RateLimiter;
  terms: CurrentTerms;
  mailer: Mailer;
  /** MUT-2528: the inviter hears of an accept. Absent = nothing. */
  eventPush?: EventPush;
  logger: Logger;
  /** MUT-1893: who is on a business's Barmajiyat team. Absent = nobody can be given a role without an invitation. */
  roster?: TeamRoster | null;
}

const ROLE = z.enum(['OWNER', 'BOOKKEEPER', 'SUBMITTER']);
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const TokenSchema = z.string().regex(SETUP_TOKEN_PATTERN, 'must be an invitation token');

const InviteRequestSchema = z
  .object({
    email: z.string().trim().max(254).email(),
    role: ROLE,
    /** The mail's language; the inviter's when omitted. */
    locale: UserLocaleSchema.optional(),
    earlierAccess: EarlierAccessSchema.optional(),
  })
  .openapi('FirmInviteRequest');

const InviteSentSchema = z
  .object({ status: z.literal('sent'), expiresAt: z.string().datetime() })
  .openapi('FirmInviteSent', { description: 'The same body whether or not the address has an account or is already a member (D3).' });

const InvitationParamSchema = z.object({ invitationId: z.string().uuid().openapi({ param: { name: 'invitationId', in: 'path' } }) });
const MemberParamSchema = z.object({ userId: z.string().uuid().openapi({ param: { name: 'userId', in: 'path' } }) });

const SetMemberRoleRequestSchema = z.object({ role: ROLE }).openapi('SetMemberRoleRequest');
const AddTeamMemberRequestSchema = z.object({ userId: z.string().uuid(), role: ROLE }).openapi('AddTeamMemberRequest');
const MemberRoleSchema = z.object({ userId: z.string().uuid(), role: ROLE }).openapi('MemberRole');

const InvitationTokenRequestSchema = z.object({ token: TokenSchema }).openapi('FirmInvitationTokenRequest');

const InvitationCheckSchema = z
  .object({
    invitationId: z.string().uuid(),
    firmName: z.string(),
    /** MUT-2861: as HostedProfile.names. */
    firmNames: BusinessNamesSchema.optional(),
    inviterName: z.string().nullable(),
    role: ROLE,
    /** The invited address with most of its local part hidden, so the right person signs in. */
    maskedEmail: z.string(),
    /** `new`: set a password through POST /v1/invitations/redeem. `existing`: sign in as this address, then accept. */
    account: z.enum(['new', 'existing']),
    expiresAt: z.string().datetime(),
    /** The terms version a new account sends as `acceptedTermsVersion`. */
    termsVersion: z.string(),
  })
  .openapi('FirmInvitationCheck');

const InvitationRedeemRequestSchema = z
  .object({
    token: TokenSchema,
    /** Omitted when `idToken` is sent. Refused (409 BARMAJIYAT_REQUIRED) while SIGNUP_BARMAJIYAT_ONLY is on. */
    password: NewPasswordSchema.optional(),
    /** MUT-2599/2600: a Barmajiyat Identity ID token whose verified address is this link's, instead of a password. The account is connected to it and has no password of MTB3A's own. */
    idToken: BarmajiyatIdTokenSchema.optional(),
    /** The address's local part when omitted. */
    displayName: z.string().trim().min(1).max(200).optional(),
    acceptedTermsVersion: TermsVersionSchema.optional(),
    termsLocale: UserLocaleSchema.optional(),
    clientRelease: ClientReleaseSchema.optional(),
    /** The new account's own personal profile; the firm's currency and timezone when omitted. */
    defaultCurrency: CurrencySchema.optional(),
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }).optional(),
  })
  .refine(onePasswordOrIdToken, { message: 'Send password or idToken', path: ['password'] })
  .openapi('FirmInvitationRedeemRequest');

const InvitationRedeemedSchema = z
  .object({ email: z.string(), status: z.literal('ACTIVE'), invitationId: z.string().uuid() })
  .openapi('FirmInvitationRedeemed', { description: 'No session: sign in through POST /v1/sessions, then accept the invitation.' });

const InvitationAcceptedSchema = z.object({ profileId: z.string().uuid(), role: ROLE }).openapi('FirmInvitationAccepted');

const unusable = (state: FirmInvitationDeadState | 'invalid') => new ApiError('SETUP_LINK_UNUSABLE', 'This invitation can no longer be used; ask for a new one', { state });

/** 409 for a profile whose members aren't managed here (firm.ts `teamRefusal`). */
function teamConflict(refusal: { kind: 'not_firm' } | { kind: 'managed_in_malafat' }): ApiError {
  return refusal.kind === 'managed_in_malafat'
    ? new ApiError('CONFLICT', 'Malafat manages this firm’s members', { reason: 'MANAGED_IN_MALAFAT' })
    : new ApiError('CONFLICT', 'This profile has no team features', { reason: 'NOT_FIRM' });
}

/** MUT-959: the route's answer for `teamGateReason`: 403 when the owner lacks `team_access`, 409 otherwise. */
function teamGateError(reason: TeamGateReason): ApiError {
  switch (reason) {
    case 'TEAM_ACCESS_REQUIRED':
      return new ApiError('TEAM_ACCESS_REQUIRED', 'This profile’s owner doesn’t have team access', { reason });
    case 'PERSONAL_PROFILE':
      return new ApiError('CONFLICT', 'A personal profile has no members', { reason });
    case 'NOT_BUSINESS':
      return new ApiError('CONFLICT', 'Only a Business profile has members', { reason });
    case 'MANAGED_IN_MALAFAT':
      return teamConflict({ kind: 'managed_in_malafat' });
    case 'NOT_FIRM':
      return teamConflict({ kind: 'not_firm' });
  }
}

/** The plan's staff seats for a firm: Starter's `members`; null for a paid plan and under Malafat (MUT-2634: people aren't counted) and where no plan row applies. */
export async function staffSeatsFor(store: LedgerStore, organization: Organization, now: Date): Promise<{ cap: number | null; plan: Awaited<ReturnType<typeof payerPlanOf>>; limits: LimitsTable }> {
  // MUT-2634: a business with a line of its own is on its own plan.
  const own = await ownLineMeterOf(store, organization, now);
  const plan = own?.plan ?? (await payerPlanOf(store, organization, now));
  const limits = own?.limits ?? (await limitsOf(store, now));
  return { plan, cap: stockLimitOf(plan, 'members', limits), limits };
}

export function firmMemberRoutes(options: FirmMemberRouteOptions): OpenAPIHono<AppEnv> {
  const newAccounts = options.newAccounts ?? OWN_PASSWORDS;
  const { store, settings, passwordHasher, ipLimiter, ownerLimiter, firmLimiter, terms, mailer, logger, eventPush = NO_EVENT_PUSH, roster = null } = options;
  const app = new OpenAPIHono<AppEnv>();

  /** The selected firm and its OWNER: team features on and not Malafat's roster, then the role. */
  function ownerOf(c: Context<AppEnv>): SessionAuth {
    const auth = sessionAuth(c);
    const gate = teamGateReason(auth.organization);
    if (gate) throw teamGateError(gate);
    if (auth.access !== 'member' || auth.firmRole !== 'OWNER') {
      throw auth.firmRole ? roleNotPermitted(auth.firmRole, { domain: 'members' }) : new ApiError('ROLE_NOT_PERMITTED', 'Only the firm’s owners manage its members', { domain: 'members', role: null });
    }
    return auth;
  }

  const seatsOf = (organization: Organization, now: Date) => staffSeatsFor(store, organization, now);

  /** Both budgets are spent by every attempt, a refused one included. */
  async function spendInviteBudget(c: Context<AppEnv>, userId: string, organizationId: string, now: Date): Promise<void> {
    for (const check of [ownerLimiter.check(`firm-invite:owner:${userId}`, now), firmLimiter.check(`firm-invite:firm:${organizationId}`, now)]) {
      const budget = await check;
      if (!budget.allowed) {
        c.header('Retry-After', String(budget.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many invitations; try again later', { retryAfterSeconds: budget.retryAfterSeconds });
      }
    }
  }

  function refusalError(c: Context<AppEnv>, refusal: FirmInvitationRefusal, plan: Awaited<ReturnType<typeof payerPlanOf>>): ApiError {
    switch (refusal.kind) {
      case 'not_found':
        return new ApiError('NOT_FOUND', 'Invitation not found');
      case 'not_firm':
      case 'managed_in_malafat':
        return teamConflict(refusal);
      case 'seat_limit':
        return planLimitError({ limit: 'members', plan, nextPlan: nextPlanFor(plan), canUpgrade: c.get('planCheckout') ?? false, used: refusal.used, cap: refusal.cap });
    }
  }

  /** Never throws and never changes the answer: a failed send leaves the invitation PENDING (the owner can resend). */
  async function sendInvite(c: Context<AppEnv>, invitation: FirmInvitationRecord, token: string, inviter: UserRecord, organization: Organization): Promise<void> {
    try {
      const result = await mailer.send({
        to: invitation.email,
        template: 'firm-invite',
        locale: invitation.locale,
        vars: { inviterName: inviter.displayName, firmName: await businessName(store, organization, invitation.locale), link: firmInviteUrl(setupLinkOrigin(settings.portalOrigin, c.req.url), token) },
        idempotencyKey: `firm-invite:${invitation.id}:${invitation.tokenDigest}`,
      });
      if (result.status !== 'sent') logger.info({ template: 'firm-invite', outcome: result.status }, 'firm invite not sent');
    } catch (err) {
      logger.error({ err, template: 'firm-invite' }, 'firm invite failed');
    }
  }

  /** Same origin (or the phone app opening the link: no fetch metadata and no cookie), then the client address's budget. */
  async function publicGuard(c: Context<AppEnv>): Promise<Date> {
    const native = !c.req.header('sec-fetch-site') && !c.req.header('origin') && !c.req.header('cookie');
    if (!native && !isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the invitation from the MTB3A portal itself');
    const now = c.get('now')();
    const ip = await ipLimiter.check(`firm-invitation:${requestClientIp((name) => c.req.header(name), settings)}`, now);
    if (!ip.allowed) {
      c.header('Retry-After', String(ip.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
    }
    return now;
  }

  /** The invitation a token names while it still works; otherwise 410 with why (`invalid` for an unknown token). */
  async function liveByToken(token: string, now: Date): Promise<FirmInvitationRecord> {
    const invitation = await store.firmInvitations.findByDigest(sessionDigest(settings.pepper, token));
    if (!invitation) throw unusable('invalid');
    const dead = invitationDeadState(invitation, now);
    if (dead) throw unusable(dead);
    return invitation;
  }

  // ---- The owner ------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/members/invitations',
      tags: ['Profiles'],
      summary: 'Invite a person into this firm, with a role (MUT-306)',
      description:
        'The selected firm’s OWNER only. Mails a link to the address, and only to it, that works for 7 days. Always 202 with the same body, whether or not the address has an account or already belongs to the firm (D3); a second invite to an address with a pending one sends a new link (the old one stops working). Staff seats: bookkeepers, submitters and their pending invitations count against the plan’s `members` limit (Firm 5); owners never count. Over it: 409 PLAN_LIMIT { limit: members, used, cap }. Budgets: 10 an hour per owner, 20 a day per firm (429). Since 1.261.0-mut306.',
      security: PERSON,
      middleware: [idempotent(store, 'members.invite')] as const,
      request: { body: jsonBody(InviteRequestSchema) },
      responses: {
        202: { description: 'Sent (or nothing to send)', content: { 'application/json': { schema: InviteSentSchema } } },
        403: errorResponse('ROLE_NOT_PERMITTED { domain: members }: not the firm’s OWNER; TEAM_ACCESS_REQUIRED: the owner lacks team access'),
        409: errorResponse('CONFLICT reason EARLIER_ACCESS { role, from, until } (earlierAccess ASK); PLAN_LIMIT { limit: members }; CONFLICT reason NOT_FIRM, PERSONAL_PROFILE, NOT_BUSINESS or MANAGED_IN_MALAFAT'),
        422: errorResponse('Validation failed'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const { organization, user } = ownerOf(c);
      const now = c.get('now')();
      const body = c.req.valid('json');
      const email = normalizeEmail(body.email);
      // MUT-2781: asked before the budget, so reading the notice costs no invite.
      const again = await invitedAgain(store, { organizationId: organization.id, email, choice: body.earlierAccess, actorId: user.id, requestId: c.get('requestId'), at: now });
      await spendInviteBudget(c, user.id, organization.id, now);
      const expiresAt = new Date(now.getTime() + FIRM_INVITATION_TTL_MS);
      const { cap, plan } = await seatsOf(organization, now);
      const token = generateSetupToken();
      const requestId = c.get('requestId');
      const result = await store.firmInvitations.create({
        organizationId: organization.id,
        email,
        role: body.role,
        locale: body.locale ?? user.locale,
        invitedByUserId: user.id,
        tokenDigest: sessionDigest(settings.pepper, token),
        at: now,
        expiresAt,
        maxStaff: cap,
        auditFor: (invitation) => [withAuditMetadata(invitationAudit(invitation, 'invitation.sent', user.id, requestId), again)],
      });
      // D3: a member's address answers exactly as any other; there is simply nothing to send.
      if (result.kind === 'already_member') return c.json({ status: 'sent' as const, expiresAt: expiresAt.toISOString() }, 202);
      if (!('invitation' in result)) throw refusalError(c, result, plan);
      await sendInvite(c, result.invitation, token, user, organization);
      return c.json({ status: 'sent' as const, expiresAt: result.invitation.expiresAt.toISOString() }, 202);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/members/invitations/{invitationId}/resend',
      tags: ['Profiles'],
      summary: 'Send a pending invitation again, with a new link and 7 more days (MUT-306)',
      description: 'The firm’s OWNER only. The old link stops working. An expired invitation takes its staff seat back, so it can answer 409 PLAN_LIMIT. Counts against the same budgets as an invite. Since 1.261.0-mut306.',
      security: PERSON,
      request: { params: InvitationParamSchema },
      responses: {
        202: { description: 'Sent', content: { 'application/json': { schema: InviteSentSchema } } },
        403: errorResponse('ROLE_NOT_PERMITTED { domain: members }; TEAM_ACCESS_REQUIRED: the owner lacks team access'),
        404: errorResponse('No pending invitation with that id on this firm'),
        409: errorResponse('PLAN_LIMIT { limit: members }; CONFLICT reason NOT_FIRM, PERSONAL_PROFILE, NOT_BUSINESS or MANAGED_IN_MALAFAT'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const { organization, user } = ownerOf(c);
      const now = c.get('now')();
      await spendInviteBudget(c, user.id, organization.id, now);
      const { cap, plan } = await seatsOf(organization, now);
      const token = generateSetupToken();
      const requestId = c.get('requestId');
      const result = await store.firmInvitations.resend({
        organizationId: organization.id,
        invitationId: c.req.valid('param').invitationId,
        tokenDigest: sessionDigest(settings.pepper, token),
        at: now,
        expiresAt: new Date(now.getTime() + FIRM_INVITATION_TTL_MS),
        maxStaff: cap,
        auditFor: (invitation) => [invitationAudit(invitation, 'invitation.resent', user.id, requestId)],
      });
      if (result.kind !== 'resent') throw refusalError(c, result, plan);
      await sendInvite(c, result.invitation, token, user, organization);
      return c.json({ status: 'sent' as const, expiresAt: result.invitation.expiresAt.toISOString() }, 202);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/members/invitations/{invitationId}/revoke',
      tags: ['Profiles'],
      summary: 'Withdraw a pending invitation (MUT-306)',
      description: 'The firm’s OWNER only. Its link then answers 410 SETUP_LINK_UNUSABLE { state: revoked }, and its staff seat is free. Since 1.261.0-mut306.',
      security: PERSON,
      request: { params: InvitationParamSchema },
      responses: {
        204: { description: 'Withdrawn' },
        403: errorResponse('ROLE_NOT_PERMITTED { domain: members }; TEAM_ACCESS_REQUIRED: the owner lacks team access'),
        404: errorResponse('No pending invitation with that id on this firm'),
        409: errorResponse('CONFLICT reason NOT_FIRM, PERSONAL_PROFILE, NOT_BUSINESS or MANAGED_IN_MALAFAT'),
      },
    }),
    async (c) => {
      const { organization, user } = ownerOf(c);
      const requestId = c.get('requestId');
      const revoked = await store.firmInvitations.revoke({
        organizationId: organization.id,
        invitationId: c.req.valid('param').invitationId,
        at: c.get('now')(),
        auditFor: (invitation) => [invitationAudit(invitation, 'invitation.revoked', user.id, requestId)],
      });
      if (!revoked) throw new ApiError('NOT_FOUND', 'Invitation not found');
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/members',
      tags: ['Profiles'],
      summary: 'Give somebody on the business’s team a role (MUT-1893)',
      description:
        'The firm’s OWNER only, for a person GET /v1/members?include=team lists with `onTeam` and a `userId`. The Team service is asked now whether they are on the team: 404 NOT_FOUND for anybody else, with an account or not. Staff seats as for an invitation (409 PLAN_LIMIT { limit: members }). Someone who was here before gets this role and nothing of what they had (MUT-2781). Audited as `membership.granted` { role, via: team }. Since 1.698.0-mut1893.',
      security: PERSON,
      request: { body: jsonBody(AddTeamMemberRequestSchema) },
      responses: {
        201: { description: 'The member’s role now', content: { 'application/json': { schema: MemberRoleSchema } } },
        403: errorResponse('ROLE_NOT_PERMITTED { domain: members }; TEAM_ACCESS_REQUIRED: the owner lacks team access'),
        404: errorResponse('Not on this business’s team'),
        409: errorResponse('PLAN_LIMIT { limit: members }; CONFLICT reason ALREADY_MEMBER (change the role with PATCH), NOT_FIRM, PERSONAL_PROFILE, NOT_BUSINESS or MANAGED_IN_MALAFAT'),
        422: errorResponse('Validation failed'),
        503: errorResponse('SERVICE_UNAVAILABLE: the team could not be read; nothing was changed'),
      },
    }),
    async (c) => {
      const { organization, user } = ownerOf(c);
      const { userId, role } = c.req.valid('json');
      const now = c.get('now')();
      const requestId = c.get('requestId');
      const standing = (await roster?.standing(organization.id, userId)) ?? 'not_on_team';
      if (standing === 'unavailable') throw new ApiError('SERVICE_UNAVAILABLE', 'The business’s team could not be read; try again shortly');
      const person = standing === 'active' ? await store.users.getById(userId) : null;
      if (!person || person.status !== 'ACTIVE') throw new ApiError('NOT_FOUND', 'Not on this business’s team');
      const { cap, plan } = await seatsOf(organization, now);
      // MUT-2781: ends a role left from before they were removed from the team, and says in the log that they were here.
      const again = await invitedAgain(store, { organizationId: organization.id, email: person.email, choice: undefined, actorId: user.id, requestId, at: now });
      const result = await store.memberships.addFromTeam({
        organizationId: organization.id,
        userId,
        role,
        at: now,
        maxStaff: cap,
        audit: { organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'membership.granted', entityType: 'user', entityId: userId, requestId, metadata: { ...again, via: 'team' } },
      });
      if (result.kind === 'already_member') throw new ApiError('CONFLICT', 'This person already has a role here', { reason: 'ALREADY_MEMBER' });
      if (result.kind !== 'added') throw refusalError(c, result, plan);
      await roster?.forget(organization.id, userId);
      return c.json({ userId, role: result.membership.role }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/members/{userId}',
      tags: ['Profiles'],
      summary: 'Change a member’s role (MUT-306)',
      description:
        'The firm’s OWNER only, so only an OWNER grants OWNER. A role change that would leave the firm without an OWNER: 409 CONFLICT reason LAST_OWNER; an owned profile’s creator stays OWNER: CREATOR. The same role again changes nothing. Audited as `member.role_changed` { from, to }. Since 1.261.0-mut306.',
      security: PERSON,
      request: { params: MemberParamSchema, body: jsonBody(SetMemberRoleRequestSchema) },
      responses: {
        200: { description: 'The member’s role now', content: { 'application/json': { schema: MemberRoleSchema } } },
        403: errorResponse('ROLE_NOT_PERMITTED { domain: members }; TEAM_ACCESS_REQUIRED: the owner lacks team access'),
        404: errorResponse('Not a member of this firm'),
        409: errorResponse('CONFLICT reason LAST_OWNER, CREATOR, NOT_FIRM, PERSONAL_PROFILE, NOT_BUSINESS or MANAGED_IN_MALAFAT'),
      },
    }),
    async (c) => {
      const { organization, user } = ownerOf(c);
      const { userId } = c.req.valid('param');
      const { role } = c.req.valid('json');
      const result = await store.memberships.setRole({
        organizationId: organization.id,
        userId,
        role,
        at: c.get('now')(),
        audit: { organizationId: organization.id, actorType: 'USER', actorId: user.id, action: MEMBER_ROLE_CHANGED_ACTION, entityType: 'user', entityId: userId, requestId: c.get('requestId') },
      });
      if (result.kind === 'updated' || result.kind === 'unchanged') return c.json({ userId, role: result.membership.role }, 200);
      throw memberConflict(result.kind);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/members/{userId}',
      tags: ['Profiles'],
      summary: 'Remove a member from this firm (MUT-306)',
      description:
        'The firm’s OWNER only (yourself too, unless you are the last OWNER or the profile’s creator: 409 CONFLICT reason LAST_OWNER or CREATOR). Their records stay, attributed to them; every session of theirs loses the firm at its next request (404 PROFILE_NOT_FOUND). Audited as `member.removed` { role }. Since 1.261.0-mut306.',
      security: PERSON,
      request: { params: MemberParamSchema },
      responses: {
        204: { description: 'Removed' },
        403: errorResponse('ROLE_NOT_PERMITTED { domain: members }; TEAM_ACCESS_REQUIRED: the owner lacks team access'),
        404: errorResponse('Not a member of this firm'),
        409: errorResponse('CONFLICT reason LAST_OWNER, CREATOR, NOT_FIRM, PERSONAL_PROFILE, NOT_BUSINESS or MANAGED_IN_MALAFAT'),
      },
    }),
    async (c) => {
      const { organization, user } = ownerOf(c);
      const { userId } = c.req.valid('param');
      const result = await store.memberships.removeMember({
        organizationId: organization.id,
        userId,
        at: c.get('now')(),
        audit: { organizationId: organization.id, actorType: 'USER', actorId: user.id, action: MEMBER_REMOVED_ACTION, entityType: 'user', entityId: userId, requestId: c.get('requestId') },
      });
      if (result.kind === 'removed') return c.body(null, 204);
      throw memberConflict(result.kind);
    },
  );

  // ---- The invitee --------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/invitations/check',
      tags: ['Sessions'],
      summary: 'What a firm invitation is for, before signing in or creating an account (MUT-306)',
      description:
        'The token from the link’s fragment, in the body. A dead link answers 410 SETUP_LINK_UNUSABLE with `details.state`: expired, used (accepted or declined), revoked, or invalid (unknown, or replaced by a resend). Since 1.261.0-mut306.',
      security: [],
      request: { body: jsonBody(InvitationTokenRequestSchema) },
      responses: {
        200: { description: 'The invitation', content: { 'application/json': { schema: InvitationCheckSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        410: errorResponse('SETUP_LINK_UNUSABLE — details.state is expired, used, revoked or invalid'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c);
      const invitation = await liveByToken(c.req.valid('json').token, now);
      const [organization, inviter, holder] = await Promise.all([
        store.organizations.getById(invitation.organizationId),
        invitation.invitedByUserId ? store.users.getById(invitation.invitedByUserId) : null,
        store.users.findByEmail(invitation.email),
      ]);
      if (!organization) throw unusable('invalid');
      return c.json(
        {
          invitationId: invitation.id,
          firmName: organization.name,
          ...(await firmNamesOf(store, organization.id)),
          inviterName: inviter?.displayName ?? null,
          role: invitation.role,
          maskedEmail: maskEmail(invitation.email),
          account: holder ? ('existing' as const) : ('new' as const),
          expiresAt: invitation.expiresAt.toISOString(),
          termsVersion: terms.version,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/invitations/redeem',
      tags: ['Sessions'],
      summary: 'Create an account from a firm invitation (MUT-306)',
      description:
        'For an address with no account: the account takes the invited address, which the link proves (ACTIVE, verified, no free trial, its own personal profile in the firm’s currency and timezone unless given). Issues no session: sign in through POST /v1/sessions, then POST /v1/invitations/{invitationId}/accept. An address that has an account: 409 CONFLICT reason ACCOUNT_EXISTS (sign in as it and accept); its password is never set or reset here. Since 1.261.0-mut306.',
      security: [],
      request: { body: jsonBody(InvitationRedeemRequestSchema) },
      responses: {
        201: { description: 'Created', content: { 'application/json': { schema: InvitationRedeemedSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        409: errorResponse('CONFLICT reason ACCOUNT_EXISTS, or TERMS_VERSION_STALE'),
        410: errorResponse('SETUP_LINK_UNUSABLE — details.state is expired, used, revoked or invalid'),
        422: errorResponse('Validation failed (the password is 12 to 128 characters)'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c);
      const body = c.req.valid('json');
      const invitation = await liveByToken(body.token, now);
      if (body.acceptedTermsVersion !== terms.version) throw staleTerms(terms);
      if (await store.users.findByEmail(invitation.email)) throw accountExists();
      const organization = await store.organizations.getById(invitation.organizationId);
      if (!organization) throw unusable('invalid');
      const credential = await newCredential({ rules: newAccounts, store, passwordHasher }, { password: body.password, idToken: body.idToken, email: invitation.email, now: c.get('now')() });
      // A fresh instant after the slow hash, as the setup redeem takes.
      const at = c.get('now')();
      const requestId = c.get('requestId');
      const result = await store.firmInvitations.signup({
        tokenDigest: sessionDigest(settings.pepper, body.token),
        at,
        ...credential,
        displayName: body.displayName ?? defaultDisplayName(invitation.email),
        personal: personalProfileFor(invitation.locale, { defaultCurrency: body.defaultCurrency ?? organization.defaultCurrency, timezone: body.timezone ?? organization.timezone }),
        terms: termsAcceptanceOf(terms, body.termsLocale ?? invitation.locale, 'cookie', body.clientRelease),
        auditFor: ({ userId, personalOrganizationId }) => [
          { organizationId: personalOrganizationId, actorType: 'USER', actorId: userId, action: 'organization.created', entityType: 'organization', entityId: personalOrganizationId, metadata: { personal: true, ownerUserId: userId }, requestId },
          { organizationId: personalOrganizationId, actorType: 'USER', actorId: userId, action: 'user.signed_up', entityType: 'user', entityId: userId, metadata: { via: 'firm-invite', locale: invitation.locale, status: 'ACTIVE' }, requestId },
        ],
      });
      if (result.kind === 'account_exists') throw accountExists();
      if (result.kind === 'unusable') throw unusable(invitationDeadState(invitation, at) ?? 'invalid');
      return c.json({ email: result.user.email, status: 'ACTIVE' as const, invitationId: result.invitation.id }, 201);
    },
  );

  for (const decision of ['accept', 'decline'] as const) {
    app.openapi(
      createRoute({
        method: 'post',
        path: `/v1/invitations/{invitationId}/${decision}`,
        tags: ['Sessions'],
        summary: decision === 'accept' ? 'Join a firm you were invited to (MUT-306)' : 'Decline a firm invitation (MUT-306)',
        description:
          (decision === 'accept'
            ? 'You become a member with the invited role; the firm is then among /v1/me `profiles`. MUT-2528: whoever invited you gets a mail, and a `member_joined` push and bell row (1.606.0-mut2528). '
            : 'The invitation ends and its staff seat is free. ') +
          'Signed in as the invited address only: another address answers 403 INVITE_EMAIL_MISMATCH with details.maskedEmail. A dead invitation: 410 SETUP_LINK_UNUSABLE with details.state. Since 1.261.0-mut306.',
        security: PERSON,
        request: { params: InvitationParamSchema },
        responses: {
          ...(decision === 'accept'
            ? { 200: { description: 'Joined', content: { 'application/json': { schema: InvitationAcceptedSchema } } } }
            : { 204: { description: 'Declined' } }),
          403: errorResponse('INVITE_EMAIL_MISMATCH'),
          404: errorResponse('No such invitation'),
          409: errorResponse('CONFLICT reason NOT_FIRM, PERSONAL_PROFILE, NOT_BUSINESS or MANAGED_IN_MALAFAT'),
          410: errorResponse('SETUP_LINK_UNUSABLE — details.state is expired, used or revoked'),
        },
      }),
      async (c: Context<AppEnv>) => {
        const { user } = c.get('identity');
        const invitationId = c.req.param('invitationId') ?? '';
        const requestId = c.get('requestId');
        const result = await store.firmInvitations.decide({
          invitationId,
          userId: user.id,
          decision,
          at: c.get('now')(),
          auditFor: (invitation) => [invitationAudit(invitation, decision === 'accept' ? 'invitation.accepted' : 'invitation.declined', user.id, requestId)],
        });
        switch (result.kind) {
          case 'accepted': {
            const { invitation } = result;
            await tellInviterOfJoin({ store, mailer, eventPush, logger }, { invitedByUserId: invitation.invitedByUserId, organizationId: invitation.organizationId, accepter: user, locale: invitation.locale, origin: setupLinkOrigin(settings.portalOrigin, c.req.url), mailKey: `member-joined:${invitation.id}` }, c.get('now')());
            return c.json({ profileId: result.membership.organizationId, role: result.membership.role }, 200);
          }
          case 'declined':
            return c.body(null, 204);
          case 'not_found':
            throw new ApiError('NOT_FOUND', 'Invitation not found');
          case 'email_mismatch': {
            const invitation = await store.firmInvitations.findById(invitationId);
            throw new ApiError('INVITE_EMAIL_MISMATCH', 'This invitation is for another address; sign in with it to answer', { maskedEmail: invitation ? maskEmail(invitation.email) : '***' });
          }
          case 'unusable':
            throw unusable(result.state);
          case 'not_firm':
          case 'managed_in_malafat':
            throw teamConflict(result);
        }
      },
    );
  }

  return app;
}

/** The link: the token rides in the fragment, which browsers never send. */
export function firmInviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/firm-invite#${token}`;
}

function accountExists(): ApiError {
  return new ApiError('CONFLICT', 'This address already has an account; sign in with it to accept', { reason: 'ACCOUNT_EXISTS' });
}

function memberConflict(kind: 'not_found' | 'not_firm' | 'managed_in_malafat' | 'creator' | 'last_owner'): ApiError {
  switch (kind) {
    case 'not_found':
      return new ApiError('NOT_FOUND', 'Member not found');
    case 'not_firm':
    case 'managed_in_malafat':
      return teamConflict({ kind });
    case 'creator':
      return new ApiError('CONFLICT', 'The profile’s creator stays its owner', { reason: 'CREATOR' });
    case 'last_owner':
      return new ApiError('CONFLICT', 'A firm keeps at least one owner', { reason: 'LAST_OWNER' });
  }
}
