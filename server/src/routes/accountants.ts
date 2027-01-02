import { billClientsDue, type ClientFees } from '../client-fees/fees.js';
import { autoLinkClient, type ClientLinker } from '../client-records/customer-link.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { randomUUID } from 'node:crypto';
import {
  assertNotYou,
  clientBooksOf,
  clientOf,
  withWriteLevel,
  grantAudit,
  grantStatusView,
  LEFT_LINE_DAYS,
  maskEmail,
  ownerNameOf,
} from '../accountants/grants.js';
import { notifyOwnersAccepted } from '../accountants/accepted-mail.js';
import { NO_EVENT_PUSH, pushOwnersOf, type EventPush } from '../push/event-push.js';
import { agentWriteGate, gateNow, readOnlyAmong } from '../auth/billing-gate.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { defaultDisplayName } from '../auth/self-service.js';
import { requestClientIp, sessionDigest } from '../auth/sessions.js';
import type { TurnstileVerifier } from '../auth/turnstile.js';
import { normalizeEmail, type PasswordHasher } from '../auth/users.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { ACCOUNTANT_PLAN_OFF, clientCapOf, planCovers, resolveAccountantPlan, type AccountantPlan, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { onSameBusinessDomain } from '../email/domains/shared-domain.js';
import type { Mailer } from '../email/ports.js';
import { accountantPlanRequired, ApiError } from '../errors.js';
import { barmajiyatRequired, newCredential, OWN_PASSWORDS, type NewAccountRules } from '../identity/new-account.js';
import { checkedClaims } from '../identity/start-account.js';
import type { TeamClient } from '../identity/team-client.js';
import { LINK_SIGN_IN_MS } from '../identity/token.js';
import { isForThisAccount, openTeamInvites } from '../accountants/team-invites.js';
import { canInviteAccountant } from '../features.js';
import type { CurrentTerms } from '../legal.js';
import type { Logger } from '../logger.js';
import { ownedProfileOf, personalProfileFor } from '../personal-profile.js';
import type { RateLimiter } from '../rate-limit.js';
import { parseIdNumber, type SealedIdVault } from '../pii/sealed-id.js';
import type { AccountantGrantRecord, LedgerStore, Organization, UserRecord } from '../repositories/ports.js';
import {
  AccountantClientListSchema,
  AccountantClientSchema,
  ClientBooksQuerySchema,
  ClientContactSchema,
  SetClientContactRequestSchema,
  AccountantGrantListSchema,
  AccountantGrantParamSchema,
  AccountantGrantSchema,
  AccountantInviteCheckResponseSchema,
  AccountantInviteSignupRequestSchema,
  AccountantInviteSignupResponseSchema,
  AccountantInviteTokenRequestSchema,
  WaitingAccountantInviteRequestSchema,
  WaitingAccountantInviteSchema,
  ErrorEnvelopeSchema,
  InviteAccountantRequestSchema,
  ProfileIdParamSchema,
  SetAccountantWriteRequestSchema,
} from '../schemas.js';
import { staleTerms, termsAcceptanceOf } from '../terms-acceptance.js';
import { PERSON_OR_MALAFAT } from './security.js';
import { publicInviteGuard } from './invite-shared.js';
import { PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';
import { partnerLinkRefereesOf } from '../partners/view.js';
import { inviteAccountant, isRefusedInviteDomain } from '../accountants/invite.js';
import { profileNamesOf } from '../business-brand/names.js';

/**
 * MUT-559 (ADR-245): accountant access to one profile.
 *
 *   Owner (session; owns the profile, else 403 NOT_OWNER; 404 when they can't see it):
 *     POST   /v1/profiles/{profileId}/accountants             invite (mails the link)
 *     GET    /v1/profiles/{profileId}/accountants             pending, expired and active accountants
 *     DELETE /v1/profiles/{profileId}/accountants/{grantId}   revoke
 *     PUT    /v1/profiles/{profileId}/accountants/{grantId}/write   the write switch (MUT-1725, ACCOUNTANT_WRITE)
 *   Accountant:
 *     POST   /v1/accountant-invites/check    public: what an invite is for (one 404 for unknown, used and revoked)
 *     POST   /v1/accountant-invites/waiting  public, with a Barmajiyat token: the invite sent from the setup page (MUT-2892)
 *     POST   /v1/accountant-invites/accept   session: the invited address, or a colleague on its business domain (D4)
 *     POST   /v1/accountant-invites/signup   public: a new account from the invite, accepted at once
 *     GET    /v1/clients                     session: the client books with this month's stats (MUT-575)
 *     PATCH  /v1/clients/{profileId}         session: set or clear the accountant's phone note for a client (MUT-762)
 *     DELETE /v1/clients/{profileId}         session: leave an active client, or remove an ended one (MUT-575)
 *
 * The token travels in a body, never a path (D3). The routes open every owned profile: a personal profile can
 * be shared with an accountant (amends MUT-120 decision 3), until PERSONAL_YOU closes the built-in one (assertNotYou, ADR-750). Reading the shared profile goes through the ordinary
 * routes; selectProfile admits the accountant there.
 */

/** These act on the person (the profile, where there is one, is in the path), like GET /v1/me: no X-Mutaba3a-Profile. */
export const ACCOUNTANT_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'POST /v1/profiles/:profileId/accountants',
  'GET /v1/profiles/:profileId/accountants',
  'DELETE /v1/profiles/:profileId/accountants/:grantId',
  'PUT /v1/profiles/:profileId/accountants/:grantId/write',
  'POST /v1/accountant-invites/accept',
  'GET /v1/clients',
  'PATCH /v1/clients/:profileId',
  'DELETE /v1/clients/:profileId',
]);

/** Every endpoint this file adds: the dark-launch switch (ACCOUNTANT_ACCESS off) answers 404 for each. */
export const ACCOUNTANT_ENDPOINTS: ReadonlySet<string> = new Set([...ACCOUNTANT_ORGANIZATION_INDEPENDENT_ROUTES, 'POST /v1/accountant-invites/check', 'POST /v1/accountant-invites/waiting', 'POST /v1/accountant-invites/signup']);

export interface AccountantRouteOptions {
  store: LedgerStore;
  /** MUT-2598: whether a new password account may be made. Absent = yes. */
  newAccounts?: NewAccountRules;
  /** MUT-2892: reads the invitations sent from the setup page. Absent: none is ever found. */
  teamInvites?: Pick<TeamClient, 'accountantInvitesOf'> | undefined;
  /** MUT-1779 (CLIENT_FEES): posts due office fees before the desk reads what a client owes. Absent with the flag off. */
  clientFees?: ClientFees;
  /** MUT-617: the owner's phone hears the accept (absent: no push). */
  eventPush?: EventPush;
  settings: SessionSettings;
  passwordHasher: PasswordHasher;
  /** The sign-in IP limiter, shared under its own key by the two public routes. */
  ipLimiter: RateLimiter;
  /** Invites per owner (ACCOUNTANT_INVITE_POLICY). */
  inviteLimiter: RateLimiter;
  /** MUT-1408 (CLIENT_IDENTITY): the vault that digests a typed ID for `GET /v1/clients?idNumber=`, and its limiter (30 a minute per person). */
  clientIdentityVault?: SealedIdVault;
  idLookupLimiter?: RateLimiter;
  /** ACCOUNTANTS_PER_PROFILE_MAX. */
  maxPerProfile: number;
  terms: CurrentTerms;
  mailer: Mailer;
  logger: Logger;
  /** The signup bot check (the self-service verifier), action "signup". */
  turnstile: TurnstileVerifier;
  /** MUT-565 (ACCOUNTANT_PLAN): the client-books cap at accept and on the list. Absent = off: no cap. */
  accountantPlan?: AccountantPlanConfig;
  /** MUT-583 (PARTNER_PROGRAM): the desk rows' "Via your link" badge. Absent = off: always false. */
  partnerProgram?: PartnerProgramConfig;
  /** MUT-1726 (ACCOUNTANT_OFFICE): links a client the office takes on to a customer on its books. Absent: no link. */
  clientLinker?: ClientLinker;
}

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export { isRefusedInviteDomain };

/**
 * MUT-559 (D4): who may accept an invite. The invited address itself; or a colleague on exactly the same domain (no
 * subdomains), when that domain is a business's own: never a free-webmail, disposable or relay domain, where sharing
 * a domain says nothing about sharing a firm.
 */
export function mayAcceptInvite(signedInEmail: string, inviteEmail: string): boolean {
  const mine = normalizeEmail(signedInEmail);
  const invited = normalizeEmail(inviteEmail);
  if (mine === invited) return true;
  return onSameBusinessDomain(mine, invited);
}

export function accountantRoutes(options: AccountantRouteOptions): OpenAPIHono<AppEnv> {
  const newAccounts = options.newAccounts ?? OWN_PASSWORDS;
  const { store, settings, passwordHasher, ipLimiter, inviteLimiter, maxPerProfile, terms, mailer, logger, turnstile } = options;
  const eventPush = options.eventPush ?? NO_EVENT_PUSH;
  const planConfig = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const partnerConfig = options.partnerProgram ?? PARTNER_PROGRAM_OFF;
  const app = new OpenAPIHono<AppEnv>();

  /**
   * MUT-1408 (AC 4): the readable rows whose profile holds this ID number, matched on the keyed digest (the number itself is
   * never read, logged or stored). A number that is not a valid ID, or that no readable client holds, matches none. 30 a minute per person.
   */
  async function rowsWithId<R extends { profileId: string; status: string; needsPlan?: boolean }>(userId: string, raw: string, rows: readonly R[], now: Date, c: Context<AppEnv>): Promise<R[]> {
    const budget = await (options.idLookupLimiter ?? { check: async () => ({ allowed: true, limit: 0, remaining: 0, retryAfterSeconds: 0 }) }).check(`client-id-lookup:${userId}`, now);
    if (!budget.allowed) {
      c.header('Retry-After', String(budget.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many lookups; try again in a moment', { retryAfterSeconds: budget.retryAfterSeconds });
    }
    const parsed = parseIdNumber(raw, 'IL_ID');
    if (!parsed.ok) return [];
    const digest = options.clientIdentityVault!.digest(parsed.id);
    const readable = rows.filter((r) => r.status === 'active' && r.needsPlan !== true);
    const identities = await store.taxIdentities.listOf(readable.map((r) => r.profileId));
    const holders = new Set(identities.filter((i) => i.idNumberDigest === digest).map((i) => i.organizationId));
    return readable.filter((r) => holders.has(r.profileId));
  }

  /** MUT-565: the person's Accountant plan (one billing read); never read while ACCOUNTANT_PLAN is off. */
  const planOf = async (userId: string, now: Date): Promise<AccountantPlan | null> =>
    planConfig.on ? resolveAccountantPlan(userId, await store.billing.factsFor({ ownerUserIds: [userId], organizationIds: [] }), now) : null;

  /** The profile at `profileId` if the caller owns it (creator or co-owner): 404 when they can't see it, else 403. */
  const ownedBy = (user: UserRecord, profileId: string): Promise<Organization> => ownedProfileOf(store, user.id, profileId);


  async function grantView(grant: AccountantGrantRecord, now: Date, officeOn = false, writeOn = false) {
    // An ACTIVE grant shows who really accepted (a colleague on the invited domain may have, D4); an invite, its address.
    const accountant = (grant.status === 'ACTIVE' || grant.status === 'LEFT') && grant.accountantUserId ? await store.users.getById(grant.accountantUserId) : null;
    // MUT-1548 (ADR-512 d4): the office that holds the access, by name; its staff are never named.
    const office = officeOn && grant.officeOrganizationId ? await store.organizations.getById(grant.officeOrganizationId) : null;
    return {
      id: grant.id,
      email: accountant?.email ?? grant.inviteEmail,
      name: accountant?.displayName ?? null,
      status: grantStatusView(grant, now),
      invitedAt: grant.createdAt.toISOString(),
      expiresAt: grant.inviteExpiresAt.toISOString(),
      acceptedAt: grant.acceptedAt?.toISOString() ?? null,
      lastViewedAt: grant.lastViewedAt?.toISOString() ?? null,
      ...(grant.status === 'LEFT' ? { leftAt: grant.revokedAt?.toISOString() ?? null } : {}),
      ...(office ? { office: { name: office.name } } : {}),
      ...(writeOn ? { canWrite: grant.canWrite } : {}),
    };
  }

  async function clientView(grant: AccountantGrantRecord, writeOn = false) {
    const client = await clientOf(store, grant);
    if (!client) throw inviteNotFound();
    return withWriteLevel([client], writeOn)[0]!;
  }

  /** The public routes' guard (routes/invite-shared.ts): `nativeToo` for the check, and for the waiting invite, which the Barmajiyat token in its body proves (never a cookie). */
  const publicGuard = (c: Context<AppEnv>, nativeToo = false): Promise<Date> => publicInviteGuard(c, { settings, ipLimiter, keyPrefix: 'accountant-invite', nativeToo });

  /** A PENDING grant for this token, unexpired at `now` unless `allowExpired`; anything else is the one 404. */
  async function pendingGrant(token: string, now: Date, allowExpired = false): Promise<AccountantGrantRecord> {
    const grant = await store.accountantGrants.findByDigest(sessionDigest(settings.pepper, token));
    if (!grant || grant.status !== 'PENDING' || (!allowExpired && grant.inviteExpiresAt <= now)) throw inviteNotFound();
    return grant;
  }

  // ---- The owner -------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/profiles/{profileId}/accountants',
      tags: ['Profiles'],
      summary: 'Invite an accountant to read this profile',
      description: `MUT-559 (ADR-245). Mails the address a link to accept within 14 days; the accountant then reads this profile's expenses, income, receipts and summaries, and changes nothing. At most ${maxPerProfile} pending and active accountants per profile (409 CONFLICT, details.reason ACCOUNTANT_LIMIT); one invite per address (409 ALREADY_INVITED; an expired one is replaced); never your own address (422 VALIDATION_FAILED, details.reason SELF_INVITE). Any profile you own, your personal one included; with personal_you in /v1/me features, never your built-in personal one (409 PERSONAL_PROFILE).`,
      security: PERSON_OR_MALAFAT,
      request: { params: ProfileIdParamSchema, body: jsonBody(InviteAccountantRequestSchema) },
      responses: {
        201: { description: 'Invited (pending)', content: { 'application/json': { schema: AccountantGrantSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER: a profile you belong to but don’t own'),
        404: errorResponse('No such profile for you, or accountant access is off on this server or turned off for your account (MUT-2892)'),
        409: errorResponse('CONFLICT: details.reason EARLIER_ACCESS { role, from, until } (earlierAccess ASK), ALREADY_INVITED, ACCOUNTANT_LIMIT or PERSONAL_PROFILE (MUT-2449)'),
        422: errorResponse('VALIDATION_FAILED: not an address, or details.reason SELF_INVITE, or INVITE_ADDRESS_REFUSED (a disposable or relay address)'),
        429: errorResponse('RATE_LIMITED: too many invites this hour'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      // MUT-2892: every owner invites; one the operator turned accountant access off for gets the switched-off 404 (before any profile).
      if (!(await canInviteAccountant(store, user.id))) throw new ApiError('NOT_FOUND', 'Not found');
      const { profileId } = c.req.valid('param');
      const body = c.req.valid('json');
      const organization = await ownedBy(user, profileId);
      assertNotYou(c.get('personalYou'), organization);
      const now = c.get('now')();
      const grant = await inviteAccountant(c, { store, settings, inviteLimiter, maxPerProfile, mailer, logger }, { owner: user, organization, email: body.email, locale: body.locale, canWrite: body.canWrite, earlierAccess: body.earlierAccess, now });
      return c.json(await grantView(grant, now, false, c.get('accountantWrite')), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/profiles/{profileId}/accountants',
      tags: ['Profiles'],
      summary: 'The accountants invited to this profile: pending, expired and active',
      description: 'MUT-559 (ADR-245). Revoked and left grants are not listed. Oldest first.',
      security: PERSON_OR_MALAFAT,
      request: { params: ProfileIdParamSchema },
      responses: {
        200: { description: 'The accountants', content: { 'application/json': { schema: AccountantGrantListSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such profile for you, or accountant access is off on this server'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const organization = await ownedBy(user, c.req.valid('param').profileId);
      const now = c.get('now')();
      const grants = await store.accountantGrants.listByOrganization(organization.id);
      // MUT-612: an accountant who left stays on the list for 30 days as a quiet line, never counted against the limit
      const left = await store.accountantGrants.listLeft(organization.id, new Date(now.getTime() - LEFT_LINE_DAYS * 86_400_000));
      return c.json({ items: await Promise.all([...grants, ...left].map((g) => grantView(g, now, c.get('accountantOffice'), c.get('accountantWrite')))), limit: maxPerProfile }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/profiles/{profileId}/accountants/{grantId}',
      tags: ['Profiles'],
      summary: 'Revoke an accountant’s access, or withdraw their invite',
      description: 'MUT-559 (ADR-245). Their next request to the profile answers 404, as if it had never been shared.',
      security: PERSON_OR_MALAFAT,
      request: { params: AccountantGrantParamSchema },
      responses: {
        204: { description: 'Revoked' },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such profile, or no pending or active grant with that id on it'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, grantId } = c.req.valid('param');
      const organization = await ownedBy(user, profileId);
      const requestId = c.get('requestId');
      const revoked = await store.accountantGrants.revoke({ organizationId: organization.id, grantId, at: c.get('now')(), auditFor: (grant) => [grantAudit(grant, 'accountant.revoked', user.id, requestId)] });
      if (!revoked) throw new ApiError('NOT_FOUND', 'Accountant not found');
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/profiles/{profileId}/accountants/{grantId}/write',
      tags: ['Profiles'],
      summary: 'Let an accountant record and amend in this profile, or only read',
      description:
        'MUT-1725 (ADR-512 d5). On: the accountant’s office records and amends this profile’s expenses, receipts, income, owed and customers; never issuing, Sharing, members, billing or settings. Off: they only read. A pending invite keeps the switch for when it is accepted. Audited accountant.write_on / accountant.write_off. 404 while ACCOUNTANT_WRITE is off. Since 1.388.0-mut1725.',
      security: PERSON_OR_MALAFAT,
      request: { params: AccountantGrantParamSchema, body: jsonBody(SetAccountantWriteRequestSchema) },
      responses: {
        200: { description: 'The accountant, as listed', content: { 'application/json': { schema: AccountantGrantSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such profile, no pending or active grant with that id on it, or ACCOUNTANT_WRITE is off'),
      },
    }),
    async (c) => {
      if (!c.get('accountantWrite')) throw new ApiError('NOT_FOUND', 'Not found');
      const { user } = c.get('identity');
      const { profileId, grantId } = c.req.valid('param');
      const { canWrite } = c.req.valid('json');
      const organization = await ownedBy(user, profileId);
      const now = c.get('now')();
      const requestId = c.get('requestId');
      // Basel, 2026-12-12: switching off is always allowed (the gate is `open`, like revoking an accountant); switching on needs a
      // profile that is neither read-only nor locked, refused with the lapse gate's own 402.
      if (canWrite) await agentWriteGate(store, organization, now, c.get('billingGate') === true);
      const grant = await store.accountantGrants.setCanWrite({ organizationId: organization.id, grantId, canWrite, at: now, auditFor: (g) => [grantAudit(g, canWrite ? 'accountant.write_on' : 'accountant.write_off', user.id, requestId)] });
      if (!grant) throw new ApiError('NOT_FOUND', 'Accountant not found');
      return c.json(await grantView(grant, now, c.get('accountantOffice'), true), 200);
    },
  );

  // ---- The accountant ----------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/accountant-invites/check',
      tags: ['Sessions'],
      summary: 'What an accountant invite is for, before signing in or up',
      description: 'MUT-559 (ADR-245, D3): the token from the link’s fragment, in the body. Unknown, used and revoked invites all answer the same 404; an expired one answers with `expired: true`.',
      security: [],
      request: { body: jsonBody(AccountantInviteTokenRequestSchema) },
      responses: {
        200: { description: 'The invite', content: { 'application/json': { schema: AccountantInviteCheckResponseSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: no such invite (or accountant access is off)'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c, true);
      const grant = await pendingGrant(c.req.valid('json').token, now, true);
      const organization = await store.organizations.getById(grant.organizationId);
      if (!organization) throw inviteNotFound();
      return c.json(
        {
          profileName: organization.name,
          ...(await profileNamesOf(store, organization.id)),
          ownerName: await ownerNameOf(store, organization, grant),
          maskedEmail: maskEmail(grant.inviteEmail),
          expired: grant.inviteExpiresAt <= now,
          // MUT-2892: the day the invitation itself ends, not the half hour it is open for.
          expiresAt: (grant.teamInviteExpiresAt ?? grant.inviteExpiresAt).toISOString(),
          // MUT-575: so signup from the invite sends the right version the first time.
          termsVersion: terms.version,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/accountant-invites/waiting',
      tags: ['Sessions'],
      summary: 'The accountant invite waiting for the person who just signed in with Barmajiyat',
      description:
        'MUT-2892. An accountant invited from the business’s setup page on Barmajiyat (the Team service) has no MTB3A link. With the Barmajiyat token they just signed in with, this opens each of those invitations as an MTB3A invite for 30 minutes and answers the first one’s token: show it with /check, then /accept (signed in) or, in a browser, /signup. Only invitations to the token’s verified address, at the level they give, and only that Barmajiyat account can accept. One already accepted, declined or removed is not opened again unless it is sent again. Gives no access by itself. `token` is null when none waits. The phone app asks after a Barmajiyat sign-in. Additive since 1.714.0-mut2892.',
      security: [],
      request: { body: jsonBody(WaitingAccountantInviteRequestSchema) },
      responses: {
        200: { description: 'The invite’s token, or null', content: { 'application/json': { schema: WaitingAccountantInviteSchema } } },
        401: errorResponse('UNAUTHENTICATED reason TOKEN_INVALID or TOKEN_STALE (the Barmajiyat sign-in is over 30 minutes old)'),
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: accountant access is off'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
        503: errorResponse('SERVICE_UNAVAILABLE: the token could not be checked, or the Team service did not answer; try again'),
      },
    }),
    async (c) => {
      // The phone app too (MUT-2892): what proves the person is the token in the body, never a cookie.
      const now = await publicGuard(c, true);
      if (!options.teamInvites || !newAccounts.verifier) return c.json({ token: null, profileId: null }, 200);
      const { idToken, inviteId } = c.req.valid('json');
      const claims = await checkedClaims(newAccounts.verifier, idToken, now, LINK_SIGN_IN_MS);
      return c.json(await openTeamInvites({ store, team: options.teamInvites, pepper: settings.pepper, maxPerProfile, logger }, { idToken, claims, inviteId, at: now, requestId: c.get('requestId') }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/accountant-invites/accept',
      tags: ['Sessions'],
      summary: 'Accept an accountant invite as the signed-in person',
      description:
        'MUT-559 (ADR-245, D4). The signed-in address must be the invited one, or on exactly the same domain when that domain is a business’s own (never a webmail, disposable or relay domain, never a subdomain); otherwise 403 INVITE_EMAIL_MISMATCH with details.maskedEmail. 409 CONFLICT (ALREADY_HAS_ACCESS) when the person already owns, belongs to or reads the profile. Of two accepts of one invite, one wins; the other answers 404. ' +
        'MUT-565 (ADR-251): with the Accountant plan switched on, an accountant without the plan holds at most `clientBooks.freeLimit` client books; the next accept answers 402 ACCOUNTANT_PLAN_REQUIRED `{freeLimit, active, inviteExpiresAt}`, writes nothing and leaves the invite open until it expires, so the same call works once the plan is paid. With the plan, past the server ceiling: 409 CONFLICT reason CLIENT_BOOKS_CEILING (contact us). Checked under a lock on the accountant: of two parallel accepts at the last free place, one wins. Pending invites and share links never count. Since 1.108.0-mut565.',
      security: SESSION_ONLY,
      request: { body: jsonBody(AccountantInviteTokenRequestSchema) },
      responses: {
        200: { description: 'Accepted: the profile is now among /v1/me `clients`', content: { 'application/json': { schema: AccountantClientSchema } } },
        403: errorResponse('INVITE_EMAIL_MISMATCH'),
        402: errorResponse('ACCOUNTANT_PLAN_REQUIRED (MUT-565): the free client books are used; details {freeLimit, active, inviteExpiresAt}'),
        404: errorResponse('NOT_FOUND: no such invite, used, revoked or expired'),
        409: errorResponse('CONFLICT, details.reason ALREADY_HAS_ACCESS, PERSONAL_PROFILE (MUT-2449), or CLIENT_BOOKS_CEILING (MUT-565: the paid plan’s ceiling; contact us)'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const token = c.req.valid('json').token;
      const grant = await pendingGrant(token, now);
      // MUT-2892: one opened from a Barmajiyat invitation goes by the Barmajiyat account, whatever address the MTB3A account has.
      if (!(grant.teamInviteUid === null ? mayAcceptInvite(user.email, grant.inviteEmail) : await isForThisAccount(store, grant, user))) {
        throw new ApiError('INVITE_EMAIL_MISMATCH', 'This invite is for another address; sign in with it to accept', { maskedEmail: maskEmail(grant.inviteEmail) });
      }
      assertNotYou(c.get('personalYou'), await store.organizations.getById(grant.organizationId));
      const alreadyIn = (await store.memberships.find(user.id, grant.organizationId)) ?? (await store.accountantGrants.findActive(user.id, grant.organizationId));
      if (alreadyIn) throw new ApiError('CONFLICT', 'You can already open this profile', { reason: 'ALREADY_HAS_ACCESS' });
      const requestId = c.get('requestId');
      const plan = await planOf(user.id, now);
      const accepted = await store.accountantGrants.accept({
        tokenDigest: sessionDigest(settings.pepper, token),
        accountantUserId: user.id,
        at: now,
        maxActive: plan ? clientCapOf(plan, planConfig) : null,
        auditFor: (g) => [grantAudit(g, 'accountant.accepted', user.id, requestId)],
      });
      if (!accepted) throw inviteNotFound();
      if (accepted.kind === 'cap_reached') {
        if (plan && planCovers(plan)) throw new ApiError('CONFLICT', 'You have reached the most client books we open online; contact us to add more', { reason: 'CLIENT_BOOKS_CEILING' });
        throw accountantPlanRequired({ freeLimit: planConfig.freeClients, active: accepted.active, inviteExpiresAt: (grant.teamInviteExpiresAt ?? grant.inviteExpiresAt).toISOString() });
      }
      // MUT-1726: a client the office takes on is billed as a customer on the office's books.
      const officeId = accepted.grant.officeOrganizationId;
      if (officeId && c.get('accountantOffice') && options.clientLinker && !(await readOnlyAmong(store, [officeId], gateNow(c))).has(officeId)) await autoLinkClient(options.clientLinker, { officeId, accountantUserId: user.id, clientId: accepted.grant.organizationId, at: c.get('now')(), requestId });
      await notifyOwnersAccepted({ store, mailer, logger, pepper: settings.pepper, portalOrigin: setupLinkOrigin(settings.portalOrigin, c.req.url) }, accepted.grant, user);
      await pushOwnersOf({ store, eventPush }, accepted.grant.organizationId, 'accountant_accepted', { eventKey: `grant-accepted:${accepted.grant.id}`, data: { profileId: accepted.grant.organizationId } }, now);
      return c.json(await clientView(accepted.grant, c.get('accountantWrite')), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/accountant-invites/signup',
      tags: ['Sessions'],
      summary: 'Create an account from an accountant invite, and accept it',
      description:
        'MUT-559 (ADR-245). The account takes the invited address, which the link proves: ACTIVE at once (no signup review), with its own personal profile (the shared profile’s currency and timezone unless given) and no free trial: that profile is read-only until the person subscribes. Issues no session: sign in through POST /v1/sessions with the email and password, as after /setup. 409 CONFLICT (ACCOUNT_EXISTS) when the address already has an account (sign in and accept instead). The Turnstile check is the signup one (403 CHECK_FAILED).',
      security: [],
      request: { body: jsonBody(AccountantInviteSignupRequestSchema) },
      responses: {
        201: { description: 'Created and accepted', content: { 'application/json': { schema: AccountantInviteSignupResponseSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST or CHECK_FAILED'),
        404: errorResponse('NOT_FOUND: no such invite, used, revoked or expired'),
        409: errorResponse('CONFLICT (ACCOUNT_EXISTS, or details.reason PERSONAL_PROFILE, MUT-2449, or BARMAJIYAT_REQUIRED: an invite opened from Barmajiyat is taken up with `idToken` only, MUT-2892), or TERMS_VERSION_STALE'),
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
      const grant = await pendingGrant(body.token, now);
      if (body.acceptedTermsVersion !== terms.version) throw staleTerms(terms);
      if (await store.users.findByEmail(grant.inviteEmail)) throw accountExists();
      const organization = await store.organizations.getById(grant.organizationId);
      if (!organization) throw inviteNotFound();
      assertNotYou(c.get('personalYou'), organization);
      // MUT-2892: opened for one Barmajiyat account, so only that one makes an account from it, whatever the sign-up switch says.
      if (grant.teamInviteUid !== null && body.idToken === undefined) throw barmajiyatRequired();
      const credential = await newCredential({ rules: newAccounts, store, passwordHasher }, { password: body.password, idToken: body.idToken, email: grant.inviteEmail, now: c.get('now')() });
      if (grant.teamInviteUid !== null && credential.identityLink?.uid !== grant.teamInviteUid) throw inviteNotFound();
      // A fresh instant after the slow hash, as the setup redeem takes.
      const at = c.get('now')();
      const requestId = c.get('requestId');
      const result = await store.accountantGrants.signupAndAccept({
        tokenDigest: sessionDigest(settings.pepper, body.token),
        at,
        ...credential,
        displayName: body.displayName ?? defaultDisplayName(grant.inviteEmail),
        personal: personalProfileFor(grant.locale, { defaultCurrency: body.defaultCurrency ?? organization.defaultCurrency, timezone: body.timezone ?? organization.timezone }),
        terms: termsAcceptanceOf(terms, body.termsLocale ?? grant.locale, 'cookie', body.clientRelease),
        auditFor: ({ userId, personalOrganizationId, grant: accepted }) => [
          { organizationId: personalOrganizationId, actorType: 'USER', actorId: userId, action: 'organization.created', entityType: 'organization', entityId: personalOrganizationId, metadata: { personal: true, ownerUserId: userId }, requestId },
          { organizationId: personalOrganizationId, actorType: 'USER', actorId: userId, action: 'user.signed_up', entityType: 'user', entityId: userId, metadata: { via: 'accountant-invite', locale: grant.locale, status: 'ACTIVE' }, requestId },
          grantAudit(accepted, 'accountant.accepted', userId, requestId),
        ],
      });
      if (result.kind === 'account_exists') throw accountExists();
      if (result.kind === 'unusable') throw inviteNotFound();
      await notifyOwnersAccepted({ store, mailer, logger, pepper: settings.pepper, portalOrigin: setupLinkOrigin(settings.portalOrigin, c.req.url) }, result.grant, result.user);
      await pushOwnersOf({ store, eventPush }, result.grant.organizationId, 'accountant_accepted', { eventKey: `grant-accepted:${result.grant.id}`, data: { profileId: result.grant.organizationId } }, at);
      return c.json({ email: result.user.email, status: 'ACTIVE' as const, client: await clientView(result.grant, c.get('accountantWrite')) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients',
      tags: ['Sessions'],
      summary: 'Your client books: the profiles shared with you as an accountant, with this month’s activity',
      description:
        'MUT-575 (ADR-249). The rows of /v1/me `clients` (active first, oldest accept first; then ended, newest end first), each with `entriesThisMonth` (live expenses and received payments dated in the current calendar month in the profile’s timezone) and `lastActivityAt` (when the newest was logged). Ended rows (the owner revoked access or is closing their account) carry null stats and stay until removed with DELETE /v1/clients/{profileId}. Empty for a person who reads no client. MUT-583: `viaPartnerLink` marks owners who signed up through your partner link (an active partner only).',
      security: SESSION_ONLY,
      request: { query: ClientBooksQuerySchema },
      responses: {
        200: { description: 'The client books', content: { 'application/json': { schema: AccountantClientListSchema } } },
        404: errorResponse('Accountant access is off on this server, or `idNumber` is asked while CLIENT_IDENTITY is off'),
        429: errorResponse('RATE_LIMITED: more than 30 ID lookups a minute'),
      },
    }),
    async (c) => {
      const userId = c.get('identity').user.id;
      const now = c.get('now')();
      const { idNumber } = c.req.valid('query');
      if (idNumber !== undefined && (!c.get('clientIdentity') || !options.clientIdentityVault)) throw new ApiError('NOT_FOUND', 'Not found');
      const plan = await planOf(userId, now);
      const viaLink = (owners: readonly string[]) => partnerLinkRefereesOf(store, partnerConfig, userId, owners);
      const fees = options.clientFees;
      const postClientFees = fees && c.get('accountantOffice') ? (officeId: string, ids: ReadonlySet<string>) => billClientsDue(fees, officeId, ids, userId, now, c.get('requestId')) : undefined;
      const rows = withWriteLevel((await clientBooksOf(store, userId, plan ? clientCapOf(plan, planConfig) : null, now, viaLink, c.get('clientIdentity'), c.get('accountantOffice'), postClientFees)).rows, c.get('accountantWrite'));
      if (idNumber === undefined) return c.json({ items: rows }, 200);
      return c.json({ items: await rowsWithId(userId, idNumber, rows, now, c) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/clients/{profileId}',
      tags: ['Sessions'],
      summary: 'Set or clear your phone note for a client (MUT-762)',
      description:
        'Your own note, for when the client has not set a phone of their own; only you see it (never the client, never an audit row). Same format as PUT /v1/me/phone; `null` clears it. Idempotent, so no Idempotency-Key. 404 for a profile that is not on your list as an active client (another person’s, one you left, one that ended).',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: SetClientContactRequestSchema } } } },
      responses: {
        200: { description: 'The note now', content: { 'application/json': { schema: ClientContactSchema } } },
        404: errorResponse('NOT_FOUND: no such active client on your list'),
        422: errorResponse('VALIDATION_FAILED: not a phone number'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId } = c.req.valid('param');
      const { contactPhone } = c.req.valid('json');
      if (!(await store.accountantGrants.setContactPhone(user.id, profileId, contactPhone))) throw new ApiError('NOT_FOUND', 'Profile not found');
      return c.json({ contactPhone }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/clients/{profileId}',
      tags: ['Sessions'],
      summary: 'Stop reading a client, or remove an ended one from your list',
      description:
        'MUT-559 (ADR-245), MUT-575 (ADR-249). An active client (the owner closing their account or not): you stop reading it (its owner sees you gone) and it leaves your list. An ended client (access revoked): it is removed from your list for good; its owner sees nothing change. One call either way: the server decides.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: {
        204: { description: 'Left, or removed' },
        404: errorResponse('NOT_FOUND: no such client on your list'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId } = c.req.valid('param');
      const requestId = c.get('requestId');
      const at = c.get('now')();
      const left = await store.accountantGrants.leave({ organizationId: profileId, accountantUserId: user.id, at, auditFor: (grant) => [grantAudit(grant, 'accountant.left', user.id, requestId)] });
      if (left) return c.body(null, 204);
      // MUT-575 (E4): not active, so an ended client to remove; every ended grant on it goes, so none resurfaces.
      if ((await store.accountantGrants.dismiss({ organizationId: profileId, accountantUserId: user.id, at })) > 0) return c.body(null, 204);
      throw new ApiError('NOT_FOUND', 'Profile not found');
    },
  );

  return app;
}

/** One answer for every invite that can't be used: unknown, used, revoked or expired. */
function inviteNotFound(): ApiError {
  return new ApiError('NOT_FOUND', 'This invite can’t be used; ask for a new one');
}

function accountExists(): ApiError {
  return new ApiError('CONFLICT', 'This address already has an MTB3A account; sign in and accept the invite', { reason: 'ACCOUNT_EXISTS' });
}
