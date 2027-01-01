import { isUncreatedFirm } from '../firm-owner.js';
import { HARD_CAP_PLANS } from '../billing/plans.js';
import { nextPlanFor } from '../billing/plan-limit.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import { stockLimitOf } from '../usage/caps.js';
import { personPlanOf } from '../usage/plan-of.js';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { normalizeEmail } from '../auth/users.js';
import { personalOrganizationIdOf } from '../accountants/provision.js';
import { provisioningView } from './operator-provisioning.js';
import { ApiError, ownedProfileConflict } from '../errors.js';
import { featureActions, featureOf, type FeatureActionOptions } from '../operator/actions/features.js';
import { termsAccepted, type CurrentTerms } from '../legal.js';
import { OWNERS_CEILING } from '../co-owners.js';
import { businessCapFor, storeBusinessCapOf } from '../billing/owner-cap.js';
import { handoverRefusalError } from './owner-invites.js';
import { MAX_OWNED_PROFILES } from './profiles.js';
import { personalProfileFor, profileOwnerOf } from '../personal-profile.js';
import type { Logger } from '../logger.js';
import type { Mailer } from '../email/ports.js';
import { authLog } from '../observability/auth-log.js';
import type { SecurityAlerts } from '../security/attack-alerts.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { ServerEvents } from '../analytics/server-events.js';
import { emitMarketingEmailChanged, marketingEmailRow } from '../consent/marketing-email.js';
import type { ErrorReporter } from '../observability/reporter.js';
import { TOKEN_ACTOR, type ActionContext } from '../operator/actor.js';
import { accountActions, accountAudit, mintSetupLink, setupLinkAuditMetadata, type AccountAuditAction } from '../operator/actions/accounts.js';
import { ForeignKeyViolation, UniqueViolation } from '../repositories/memory.js';
import { type AuditEventInput, type JsonObject, type LedgerStore, type Organization, type UserRecord } from '../repositories/ports.js';
import { DISABLED_PUSH, type PushService } from '../push/service.js';
import {
  AdminHandoverRequestSchema,
  AdminHandoverResponseSchema,
  AdminPushTestResponseSchema,
  CreateUserRequestSchema,
  CreateUserResponseSchema,
  ErrorEnvelopeSchema,
  FeatureGrantResponseSchema,
  OperatorMarkResponseSchema,
  OperatorProvisioningApprovalSchema,
  OperatorProvisioningRequestSchema,
  FeatureHoldersSchema,
  FeatureRevokeResponseSchema,
  GrantMembershipRequestSchema,
  GrantMembershipResponseSchema,
  IssueSetupLinkRequestSchema,
  IssueSetupLinkResponseSchema,
  RemoveMembershipResponseSchema,
  RevokeSessionsResponseSchema,
  UserDetailSchema,
  UserListSchema,
  UserStatusResponseSchema,
  TermsReportSchema,
} from '../schemas.js';
import { serializeMembership, serializeUser } from '../serializers.js';
import { isReviewers, ReviewersBusinessError } from '../reviewers.js';

/**
 * Operator-only user accounts (MUT-37, ADR-037 decision 1). Every route sits
 * under /admin/ behind MUTABA3A_ADMIN_TOKEN; nothing here is reachable by an
 * API key or, later, a session. There is deliberately no signup, invite or
 * self-service reset anywhere in the service (no-self-registration.test.ts).
 *
 * Each mutation is audited with actor ADMIN on every organization the user
 * belongs to after it (a removed membership is audited on the organization it
 * removed). MUT-235 (ADR-088): no route here knows anyone's password. Creating
 * a user and resetting one issue a one-time setup link instead, returned once;
 * the person sets their own password through it. A disable revokes every live
 * session of the user (MUT-38); so does a reset with `lock`.
 */
export interface AdminUserOptions {
  store: LedgerStore;
  logger: Logger;
  /** The session pepper digests link tokens; the portal origin is where links point. */
  sessions: Pick<SessionSettings, 'pepper' | 'portalOrigin'>;
  /** MUT-324: the current terms, for the operator's acceptance report. */
  terms: CurrentTerms;
  /** MUT-434 (D14): forced agent disconnects are noted here. Absent = nowhere. */
  reporter?: ErrorReporter;
  /** MUT-441 (R5): told after a feature is granted. No feature uses it since MUT-659 retired receipt_reading. */
  onGranted?: FeatureActionOptions['onGranted'];
  /** MUT-710 (D9): mails the "two-step sign-in was reset" notice. Absent = no notice. */
  mailer?: Mailer;
  /** MUT-1151 (ADR-420): the reset is an in-app alert and an incident record. Absent = neither. */
  alerts?: SecurityAlerts;
  /** MUT-1251: the test push goes through the real service. Absent = push off (the route answers PUSH_DISABLED). */
  push?: PushService;
  /** MUT-2375: where `marketing_email_consent_changed` goes. Absent = nowhere. */
  serverEvents?: ServerEvents;
}

const adminErrors = {
  401: { description: 'Missing or invalid admin token', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
} as const;
const notFound = { description: 'Unknown user or organization', content: { 'application/json': { schema: ErrorEnvelopeSchema } } } as const;

const UserIdParam = z.object({ userId: z.string().uuid().openapi({ param: { name: 'userId', in: 'path' } }) });
/** MUT-433: a plain string, checked by `featureOf` so an unknown name answers 422 with `{ field: 'feature' }` (eng review C7). */
const FeatureParam = z.object({ feature: z.string().max(64).openapi({ param: { name: 'feature', in: 'path' }, example: 'agent_access' }) });
const UserFeatureParams = UserIdParam.extend(FeatureParam.shape);

const unknownUser = { description: 'Unknown user', content: { 'application/json': { schema: ErrorEnvelopeSchema } } } as const;

const MembershipParams = UserIdParam.extend({
  organizationId: z.string().uuid().openapi({ param: { name: 'organizationId', in: 'path' } }),
});


/**
 * MUT-120: the personal profile's currency and timezone. The request wins; else the firm's;
 * with neither there is nothing to default to, so the request is invalid.
 */
function resolvePersonalSettings(
  request: { defaultCurrency?: string | undefined; timezone?: string | undefined },
  firm: Pick<Organization, 'defaultCurrency' | 'timezone'> | null,
): { defaultCurrency: string; timezone: string } | null {
  const defaultCurrency = request.defaultCurrency ?? firm?.defaultCurrency;
  const timezone = request.timezone ?? firm?.timezone;
  return defaultCurrency && timezone ? { defaultCurrency, timezone } : null;
}

export function adminUserRoutes(options: AdminUserOptions): OpenAPIHono<AppEnv> {
  const { store, logger, sessions, terms } = options;
  // MUT-461 (ADR-212 D1): the account actions live in operator/actions/accounts.ts, shared with /v1/operator/accounts.
  const accounts = accountActions(options);
  // MUT-462: the feature flags live in operator/actions/features.ts, shared with /v1/operator/accounts.
  const features = featureActions(options);
  const { memberOrganizations } = accounts;
  const app = new OpenAPIHono<AppEnv>();

  /** The admin token's request facts: no identity, so the audit rows keep actorId null. */
  const ctxOf = (c: Context<AppEnv>): ActionContext => ({ actor: TOKEN_ACTOR, at: c.get('now')(), requestId: c.get('requestId'), requestUrl: c.req.url });
  const auditEvents = (c: Context<AppEnv>, organizationIds: string[], userId: string, action: AccountAuditAction, metadata?: JsonObject): AuditEventInput[] =>
    accountAudit(ctxOf(c), organizationIds, userId, action, metadata);
  const audit = (c: Context<AppEnv>, organizationIds: string[], userId: string, action: AccountAuditAction, metadata?: JsonObject) => accounts.audit(ctxOf(c), organizationIds, userId, action, metadata);
  const mustGetUser = accounts.mustGet;

  /**
   * MUT-731 (ADR-284, eng review #22, Basel Q3): Starter includes no partners. A new co-owner on a business whose creator
   * is on Starter is refused (CONFLICT, reason PLAN_LIMIT, limit partners: the operator reads it, so no upgrade button);
   * partners already there keep their place, and re-granting one of them is not a new partner.
   */
  async function refuseOnPartnerlessPlan(c: Context<AppEnv>, user: UserRecord, organizationId: string) {
    const organization = await store.organizations.getById(organizationId);
    const creator = organization?.ownerUserId ?? null;
    if (!organization || !creator || organization.personalOwnerUserId !== null || creator === user.id) return;
    if ((await store.memberships.find(user.id, organizationId))?.role === 'OWNER') return;
    const plan = await personPlanOf(store, creator, c.get('now')());
    const cap = HARD_CAP_PLANS.has(plan) ? stockLimitOf(plan, 'partners', await limitsOf(store, c.get('now')())) : null;
    if (cap === null) return;
    const partners = (await store.memberships.listOwnersOf([organizationId])).filter((o) => o.userId !== creator).length;
    if (partners >= cap) throw new ApiError('CONFLICT', 'The creator’s plan includes no more partners', { reason: 'PLAN_LIMIT', limit: 'partners', plan, cap, nextPlan: nextPlanFor(plan) });
  }

  /** MUT-373 (ADR-163): the pilot's one way to add a co-owner (design review DR11: held only to OWNERS_CEILING since MUT-2634). */
  async function grantCoOwner(c: Context<AppEnv>, user: UserRecord, organizationId: string) {
    // Basel (qa-reconcile D2): a disabled account can't sign in, so it never takes one of the profile's owner places.
    if (user.status !== 'ACTIVE') throw new ApiError('CONFLICT', 'Only an active account can be made a co-owner (enable it, or approve its signup, first)', { reason: 'USER_DISABLED' });
    await refuseOnPartnerlessPlan(c, user, organizationId);
    // The audit commits with the membership (adversarial review 1): pre-roll recognizes a co-owner by this row.
    const [grantAudit] = auditEvents(c, [organizationId], user.id, 'membership.granted', { role: 'OWNER' }) as [AuditEventInput];
    const result = await store.memberships.grantOwner(user.id, organizationId, c.get('now')(), OWNERS_CEILING, grantAudit);
    switch (result.kind) {
      case 'granted':
        return c.json({ membership: serializeMembership(result.membership), created: result.created }, result.created ? 201 : 200);
      case 'not_found':
        throw new ApiError('NOT_FOUND', 'Organization not found');
      case 'personal_profile':
        throw new ApiError('CONFLICT', 'A built-in personal profile is never shared', { reason: 'PERSONAL_PROFILE' });
      case 'not_business':
        throw new ApiError('CONFLICT', 'Only a Business profile can have co-owners', { reason: 'NOT_BUSINESS' });
      case 'not_co_ownable':
        throw new ApiError('CONFLICT', 'Co-owners are for profiles a person created; roles on firms arrive with MUT-305', { reason: 'NOT_CO_OWNABLE' });
      case 'limit':
        throw new ApiError('CONFLICT', `This profile already has ${result.count} owners, the most it can have`, { reason: 'OWNER_LIMIT', limit: OWNERS_CEILING });
      case 'role_conflict':
        throw new ApiError('CONFLICT', `Already a member as ${result.role}; changing a role isn't supported yet`, { reason: 'ROLE_CHANGE_NOT_SUPPORTED', role: result.role });
    }
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/users',
      tags: ['Admin'],
      summary: 'Create a user with their personal profile and, optionally, a firm membership (one-time setup link returned once)',
      security: [{ adminToken: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: CreateUserRequestSchema } } } },
      responses: {
        201: { description: 'Created', content: { 'application/json': { schema: CreateUserResponseSchema } } },
        404: { description: 'Unknown organization', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        409: { description: 'Email already in use, or organizationId is a profile a person owns (CONFLICT, details.reason PERSONAL_PROFILE or OWNED_PROFILE)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Validation failed', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const email = normalizeEmail(body.email);
      const firm = body.organizationId ? await store.organizations.getById(body.organizationId) : null;
      if (body.organizationId && !firm) throw new ApiError('NOT_FOUND', 'Organization not found');
      if (firm && profileOwnerOf(firm)) throw ownedProfileConflict(firm, 'A profile a person owns belongs to them and cannot be anyone else’s organization');
      const settings = resolvePersonalSettings(body, firm);
      if (!settings) throw new ApiError('VALIDATION_FAILED', 'defaultCurrency and timezone are required when no organizationId is given');
      // MUT-235: no password until the person sets one through their link, and that first link commits with the user
      // (review fix), so a create never leaves an account with neither.
      const link = mintSetupLink(sessions, { purpose: 'SETUP', validHours: body.setupLinkValidHours, at: c.get('now')(), requestUrl: c.req.url });
      // MUT-2375 (ADR-728): what the person told the operator, with the account; only a yes is recorded (off otherwise).
      const marketing = body.marketingEmail === true ? { on: true, source: 'by_operator' as const, surface: 'operator' as const, at: link.at } : null;
      let created: Awaited<ReturnType<typeof store.users.create>>;
      try {
        created = await store.users.create({
          email,
          displayName: body.displayName,
          passwordHash: null,
          locale: body.locale,
          ...(firm ? { organizationId: firm.id } : {}),
          personal: personalProfileFor(body.locale, settings),
          setupLink: { tokenDigest: link.tokenDigest, purpose: link.purpose, expiresAt: link.expiresAt },
          consentChange: marketing ? marketingEmailRow(marketing) : null,
          at: link.at,
        });
      } catch (err) {
        // MUT-120: the transaction also writes the personal organization (and now the link), so only an email clash is reported as one.
        if (err instanceof UniqueViolation) {
          throw new ApiError('CONFLICT', err.constraint.includes('email') ? 'A user with this email already exists' : 'A conflicting record already exists; retry the request');
        }
        if (err instanceof ForeignKeyViolation) throw new ApiError('NOT_FOUND', 'Organization not found');
        throw err;
      }
      if (marketing) emitMarketingEmailChanged(options.serverEvents, marketing);
      const { user, memberships, personalOrganization } = created;
      await store.audit.append({
        organizationId: personalOrganization.id,
        actorType: 'ADMIN',
        actorId: null,
        action: 'organization.created',
        entityType: 'organization',
        entityId: personalOrganization.id,
        metadata: { personal: true, ownerUserId: user.id },
        requestId: c.get('requestId'),
      });
      const organizationIds = memberships.map((m) => m.organizationId);
      await audit(c, organizationIds, user.id, 'user.created', { email: user.email, displayName: user.displayName });
      await audit(c, organizationIds, user.id, 'user.setup_link_issued', setupLinkAuditMetadata(link, false));
      return c.json(
        {
          user: serializeUser(user),
          memberships: memberships.map(serializeMembership),
          personalProfile: { id: personalOrganization.id, name: personalOrganization.name },
          setupLink: link.view,
        },
        201,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/users',
      tags: ['Admin'],
      summary: 'Find a user by email (normalised before lookup)',
      security: [{ adminToken: [] }],
      request: { query: z.object({ email: z.string().min(1).max(320) }) },
      responses: {
        200: { description: 'Zero or one user', content: { 'application/json': { schema: UserListSchema } } },
        422: { description: 'Validation failed', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const user = await store.users.findByEmail(normalizeEmail(c.req.valid('query').email));
      return c.json({ users: user ? [serializeUser(user)] : [] }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/terms-acceptance',
      tags: ['Admin'],
      summary: 'Every user, the terms version they last accepted and the client release that showed it (MUT-324, MUT-354)',
      description: 'For the operator to see who has not yet accepted the current terms, for example someone who only uses the phone app.',
      security: [{ adminToken: [] }],
      responses: {
        200: { description: 'The terms report', content: { 'application/json': { schema: TermsReportSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const rows = await store.users.listLatestTermsVersions();
      const users = rows.map((r) => ({
        id: r.userId,
        email: r.email,
        status: r.status,
        latestVersion: r.latestVersion,
        clientRelease: r.latestClientRelease,
        accepted: termsAccepted(r.latestVersion, terms.version),
      }));
      return c.json({ current: terms.version, users }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/users/{userId}',
      tags: ['Admin'],
      summary: 'Inspect a user, their memberships and their unsorted-inbox size',
      security: [{ adminToken: [] }],
      request: { params: UserIdParam },
      responses: {
        200: { description: 'User detail', content: { 'application/json': { schema: UserDetailSchema } } },
        404: notFound,
        ...adminErrors,
      },
    }),
    async (c) => {
      const user = await mustGetUser(c.req.valid('param').userId);
      const memberships = await store.memberships.listByUser(user.id);
      // One indexed count, never a list: support needs to know an inbox is backing up, not what is in it (MUT-66).
      const inboxEntryCount = await store.inboxEntries.countByUser(user.id);
      return c.json({ user: serializeUser(user), memberships: memberships.map(serializeMembership), inboxEntryCount }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/users/{userId}/memberships',
      tags: ['Admin'],
      summary: 'Grant a user access to an organization (idempotent)',
      security: [{ adminToken: [] }],
      request: {
        params: UserIdParam,
        body: { required: true, content: { 'application/json': { schema: GrantMembershipRequestSchema } } },
      },
      responses: {
        201: { description: 'Granted', content: { 'application/json': { schema: GrantMembershipResponseSchema } } },
        200: { description: 'Already granted', content: { 'application/json': { schema: GrantMembershipResponseSchema } } },
        404: notFound,
        409: {
          description:
            'Without `role`: the organization is a profile another user owns (CONFLICT, details.reason PERSONAL_PROFILE or OWNED_PROFILE). With `role: OWNER` (MUT-373): PERSONAL_PROFILE, NOT_BUSINESS (an owned Personal profile), NOT_CO_OWNABLE (not an owned profile), OWNER_LIMIT, ROLE_CHANGE_NOT_SUPPORTED (already a member with another role), or USER_DISABLED (the account is disabled). Either way, USER_PENDING_REVIEW for a signup waiting for review (MUT-367).',
          content: { 'application/json': { schema: ErrorEnvelopeSchema } },
        },
        ...adminErrors,
      },
    }),
    async (c) => {
      const user = await mustGetUser(c.req.valid('param').userId);
      const { organizationId, role } = c.req.valid('json');
      // MUT-367 (code review): a waiting signup gains nothing until it is approved; a membership would also block its decline.
      if (user.status === 'PENDING_REVIEW') {
        throw new ApiError('CONFLICT', 'This signup is waiting for review; approve it before granting access', { reason: 'USER_PENDING_REVIEW' });
      }
      if (role === 'OWNER') return grantCoOwner(c, user, organizationId);
      const org = await store.organizations.getById(organizationId);
      if (!org) throw new ApiError('NOT_FOUND', 'Organization not found');
      const owner = profileOwnerOf(org);
      if (owner && owner !== user.id) {
        throw ownedProfileConflict(org, 'A profile a person owns belongs to them and cannot be granted to another');
      }
      const { membership, created } = await store.memberships.grant(user.id, organizationId, c.get('now')());
      if (created) await audit(c, [organizationId], user.id, 'membership.granted');
      return c.json({ membership: serializeMembership(membership), created }, created ? 201 : 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/organizations/{organizationId}/handover',
      tags: ['Admin'],
      summary: 'Hand a co-owned profile over to one of its co-owners, at once (MUT-834)',
      description:
        'The operator’s `users transfer-owner`: the co-owner becomes the main owner (billing follows them), the old main owner stays a co-owner, and any pending handover request ends. The same store primitive and refusals as a co-owner’s accept: 404 NOT_CO_OWNER (not a co-owner), 409 PROFILE_LIMIT, 409 PLAN_LIMIT (limit businesses), 409 NOT_CO_OWNABLE, 403 MANAGED_IN_MALAFAT. Audited `organization.owner_transferred` {fromUserId, toUserId, reason operator}. Not behind OWNER_INVITES: it replaces a manual change.',
      security: [{ adminToken: [] }],
      request: {
        params: z.object({ organizationId: z.string().uuid().openapi({ param: { name: 'organizationId', in: 'path' } }) }),
        body: { required: true, content: { 'application/json': { schema: AdminHandoverRequestSchema } } },
      },
      responses: {
        200: { description: 'Handed over', content: { 'application/json': { schema: AdminHandoverResponseSchema } } },
        403: { description: 'READ_ONLY_PROFILE, details.reason MANAGED_IN_MALAFAT', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        404: notFound,
        409: { description: 'CONFLICT (details.reason PROFILE_LIMIT or NOT_CO_OWNABLE) or PLAN_LIMIT', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { organizationId } = c.req.valid('param');
      const { toUserId } = c.req.valid('json');
      // MUT-2860: the store reviewers' business keeps its owner.
      if (isReviewers(organizationId)) throw new ApiError('CONFLICT', new ReviewersBusinessError().message, { reason: 'REVIEWERS_BUSINESS' });
      const now = c.get('now')();
      await mustGetUser(toUserId);
      const cap = await businessCapFor(store, toUserId, now);
      const result = await store.memberships.handOver({
        organizationId,
        fromUserId: null,
        toUserId,
        maxOwnedProfiles: c.get('maxOwnedProfiles') ?? MAX_OWNED_PROFILES,
        businessCap: storeBusinessCapOf(cap),
        reason: 'operator',
        at: now,
        actor: { actorType: 'ADMIN', actorId: null, requestId: c.get('requestId') },
      });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Organization not found');
      if (result.kind !== 'handed_over') throw handoverRefusalError(result, cap ? { plan: cap.plan, canUpgrade: false } : null);
      return c.json({ organizationId, fromUserId: result.fromUserId, toUserId }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/v1/users/{userId}/memberships/{organizationId}',
      tags: ['Admin'],
      summary: 'Remove a user’s access to an organization (idempotent)',
      security: [{ adminToken: [] }],
      request: { params: MembershipParams },
      responses: {
        200: { description: 'Removed, or there was nothing to remove', content: { 'application/json': { schema: RemoveMembershipResponseSchema } } },
        404: notFound,
        409: { description: 'The organization is a profile this user owns (CONFLICT, details.reason PERSONAL_PROFILE or OWNED_PROFILE), or a firm nobody created whose only member they are (LAST_OWNER, since 1.627.0-mut2651)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { userId, organizationId } = c.req.valid('param');
      const user = await mustGetUser(userId);
      // MUT-120/182: a user always keeps a profile they created; it cannot be revoked away from them. A co-owner
      // (MUT-373) can be: the audit records the role they held, so the trail shows an owner was removed.
      const owned = await store.organizations.getById(organizationId);
      if (owned && profileOwnerOf(owned) === user.id) {
        throw ownedProfileConflict(owned, 'A user keeps the profiles they own; they cannot be revoked');
      }
      const membership = await store.memberships.find(user.id, organizationId);
      // MUT-2651 (ADR-792): a firm nobody created is never emptied by the operator: it would be left with no owner.
      if (owned && membership && isUncreatedFirm(owned) && (await store.memberships.listByOrganization(organizationId)).length === 1) {
        throw new ApiError('CONFLICT', 'This is the firm’s only person; add another one first, so the firm keeps an owner', { reason: 'LAST_OWNER' });
      }
      const removed = await store.memberships.revoke(user.id, organizationId);
      if (removed) await audit(c, [organizationId], user.id, 'membership.revoked', membership ? { role: membership.role, reason: 'operator' } : undefined);
      return c.json({ removed }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/users/{userId}/setup-link',
      tags: ['Admin'],
      summary: 'Operator reset: issue a one-time setup link (returned once). The current password works until the link is used, unless `lock`',
      security: [{ adminToken: [] }],
      request: {
        params: UserIdParam,
        body: { required: false, content: { 'application/json': { schema: IssueSetupLinkRequestSchema } } },
      },
      responses: {
        200: { description: 'Setup link issued; any earlier open link is cancelled', content: { 'application/json': { schema: IssueSetupLinkResponseSchema } } },
        404: notFound,
        409: { description: 'The user is disabled (CONFLICT, details.reason USER_DISABLED); enable them first. A user waiting for signup review may get one (MUT-367 D29)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Validation failed', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      // The body is optional: with none, the validator is skipped and nothing is defaulted (the action falls back).
      const body: { validHours?: number | undefined; lock?: boolean | undefined } = c.req.valid('json') ?? {};
      const result = await accounts.issueSetupLink(c.req.valid('param').userId, body, ctxOf(c));
      return c.json({ ...result, user: serializeUser(result.user) }, 200);
    },
  );

  for (const [verb, status] of [
    ['disable', 'DISABLED'],
    ['enable', 'ACTIVE'],
  ] as const) {
    app.openapi(
      createRoute({
        method: 'post',
        path: `/admin/v1/users/{userId}/${verb}`,
        tags: ['Admin'],
        summary: verb === 'disable' ? 'Disable a user (idempotent); they can no longer sign in' : 'Re-enable a disabled user (idempotent)',
        security: [{ adminToken: [] }],
        request: { params: UserIdParam },
        responses: {
          200: { description: `User ${status}`, content: { 'application/json': { schema: UserStatusResponseSchema } } },
          404: notFound,
          409: { description: 'The user is waiting for signup review (CONFLICT, details.reason USER_PENDING_REVIEW): approve or decline it instead (MUT-367)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { user } = await accounts.setStatus(c.req.valid('param').userId, verb, ctxOf(c));
        return c.json({ user: serializeUser(user) }, 200);
      },
    );
  }

  // ---- MUT-459 (ADR-212): operators, granted and revoked by the admin token alone -------------------------------

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/v1/users/{userId}/operator',
      tags: ['Admin'],
      summary: 'Make a person an operator of the portal\'s console (idempotent); audited on every profile they belong to',
      description:
        'Only the admin token grants it; the console itself never can. The person must be ACTIVE and hold a passkey: every ' +
        'operator write needs a passkey step-up (MUT-459 D7). A second grant changes nothing and keeps the first operatorAt.',
      security: [{ adminToken: [] }],
      request: { params: UserIdParam },
      responses: {
        200: { description: 'The person is an operator', content: { 'application/json': { schema: OperatorMarkResponseSchema } } },
        404: unknownUser,
        409: { description: 'CONFLICT: details.reason USER_PENDING_REVIEW, USER_DISABLED, or OPERATOR_NEEDS_PASSKEY (add a passkey first)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const user = await mustGetUser(c.req.valid('param').userId);
      if (user.status === 'PENDING_REVIEW') throw new ApiError('CONFLICT', 'This signup is waiting for review; approve it first', { reason: 'USER_PENDING_REVIEW' });
      if (user.status === 'DISABLED') throw new ApiError('CONFLICT', 'This account is disabled; enable it first', { reason: 'USER_DISABLED' });
      if ((await store.passkeys.listByUser(user.id)).length === 0) {
        throw new ApiError('CONFLICT', 'An operator needs a passkey: every operator action asks for one. Add one in the portal first', { reason: 'OPERATOR_NEEDS_PASSKEY' });
      }
      return c.json(await setOperator(c, user, true), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/v1/users/{userId}/operator',
      tags: ['Admin'],
      summary: 'Stop a person being an operator (idempotent); their next operator request is refused',
      security: [{ adminToken: [] }],
      request: { params: UserIdParam },
      responses: {
        200: { description: 'The person is not an operator', content: { 'application/json': { schema: OperatorMarkResponseSchema } } },
        404: unknownUser,
        ...adminErrors,
      },
    }),
    async (c) => c.json(await setOperator(c, await mustGetUser(c.req.valid('param').userId), false), 200),
  );

  async function setOperator(c: Context<AppEnv>, user: UserRecord, operator: boolean) {
    const action = operator ? 'user.operator_granted' : 'user.operator_revoked';
    const organizationIds = await memberOrganizations(user.id);
    if (organizationIds.length === 0) logger.info({ requestId: c.get('requestId'), userId: user.id, action }, 'account change on a user with no memberships; no organization to audit');
    const result = await store.users.setOperator({ userId: user.id, operator, at: c.get('now')(), audit: auditEvents(c, organizationIds, user.id, action) });
    if (!result) throw new ApiError('NOT_FOUND', 'User not found');
    return { userId: user.id, operator: result.user.operatorAt !== null, operatorAt: result.user.operatorAt?.toISOString() ?? null, changed: result.changed };
  }

  // ---- MUT-1251: a test push to a person's phones, for `npm run push:test` ------------------------------------------

  const push = options.push ?? DISABLED_PUSH;

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/users/{userId}/push-test',
      tags: ['Admin'],
      summary: 'Send one test push to every phone of a person, whatever their role, and answer per phone (MUT-1251)',
      description:
        'The operator’s `push:test`: kind `test` («إشعار تجريبي» / “Test notification” / «התראת בדיקה», title MTB3A / متابعة) through the real PushService to every ' +
        'device whose session is live. Each phone answers `sent`, `failed` with FCM’s error code, or `token_gone` (its row is deleted). Never a token. ' +
        '404 NOT_FOUND details.reason NO_PUSH_DEVICE when no phone is registered; 409 CONFLICT details.reason PUSH_DISABLED when the server has no FCM_PROJECT_ID. ' +
        'Audited `user.push_tested` {sent, failed, removed} on every profile the person belongs to. No analytics.',
      security: [{ adminToken: [] }],
      request: { params: UserIdParam },
      responses: {
        200: { description: 'Sent; one row per phone', content: { 'application/json': { schema: AdminPushTestResponseSchema } } },
        404: { description: 'Unknown user, or NOT_FOUND details.reason NO_PUSH_DEVICE (no phone registered)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        409: { description: 'CONFLICT details.reason PUSH_DISABLED: push is off on this server (no FCM_PROJECT_ID)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const user = await mustGetUser(c.req.valid('param').userId);
      if (!push.enabled) throw new ApiError('CONFLICT', 'Push is off on this server (FCM_PROJECT_ID is not set)', { reason: 'PUSH_DISABLED' });
      const devices = await push.sendTest(user.id, c.get('now')());
      if (devices.length === 0) throw new ApiError('NOT_FOUND', 'No phone registered', { reason: 'NO_PUSH_DEVICE' });
      const count = (result: (typeof devices)[number]['result']) => devices.filter((d) => d.result === result).length;
      const totals = { sent: count('sent'), failed: count('failed'), removed: count('token_gone') };
      await audit(c, await memberOrganizations(user.id), user.id, 'user.push_tested', totals);
      return c.json({ userId: user.id, ...totals, devices }, 200);
    },
  );

  // ---- MUT-762 (accountant channel): the operator console's approval to create customers, for the CLI -----------------

  const approvalResponses = {
    200: { description: 'The approval as it now stands', content: { 'application/json': { schema: OperatorProvisioningApprovalSchema } } },
    404: unknownUser,
    ...adminErrors,
  } as const;

  async function setProvisioning(c: Context<AppEnv>, userId: string, next: { enabled: boolean; createLimitPerDay: number | null; lookupLimitPerDay: number | null }) {
    await mustGetUser(userId);
    const at = c.get('now')();
    const action = next.enabled ? 'accountant.provisioning_approved' : 'accountant.provisioning_withdrawn';
    const audit = auditEvents(c, [await personalOrganizationIdOf(store, userId)], userId, action, { createLimitPerDay: next.createLimitPerDay, lookupLimitPerDay: next.lookupLimitPerDay });
    const saved = await store.provision.setApproval({ userId, ...next, at, audit });
    if (!saved) throw new ApiError('NOT_FOUND', 'User not found');
    return provisioningView(store, userId, saved, at);
  }

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/v1/users/{userId}/accountant-provisioning',
      tags: ['Admin'],
      summary: 'Approve the person to create customers, with their two daily limits (idempotent; a null or omitted limit is the default) (MUT-762)',
      description: 'The operator console\u2019s approval (PUT /v1/operator/accounts/{userId}/accountant-provisioning), for the CLI (`accountant-create`). Also makes the person an accountant (roles.accountant). A full replace of the limits. Audited on the person\u2019s own profile with no actor id.',
      security: [{ adminToken: [] }],
      request: { params: UserIdParam, body: { required: true, content: { 'application/json': { schema: OperatorProvisioningRequestSchema } } } },
      responses: approvalResponses,
    }),
    async (c) => {
      const body = c.req.valid('json');
      return c.json(await setProvisioning(c, c.req.valid('param').userId, { enabled: true, createLimitPerDay: body.createLimitPerDay ?? null, lookupLimitPerDay: body.lookupLimitPerDay ?? null }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/v1/users/{userId}/accountant-provisioning',
      tags: ['Admin'],
      summary: 'Withdraw the approval to create customers; the limits are kept for a later approval (idempotent) (MUT-762)',
      security: [{ adminToken: [] }],
      request: { params: UserIdParam },
      responses: approvalResponses,
    }),
    async (c) => {
      const { userId } = c.req.valid('param');
      const current = await store.provision.approvalOf(userId);
      if (!current) throw new ApiError('NOT_FOUND', 'User not found');
      return c.json(await setProvisioning(c, userId, { enabled: false, createLimitPerDay: current.createLimitPerDay, lookupLimitPerDay: current.lookupLimitPerDay }), 200);
    },
  );

  // ---- MUT-433 (ADR-196): per-user feature flags --------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/v1/users/{userId}/features/{feature}',
      tags: ['Admin'],
      summary: 'Turn a feature on for a person (idempotent); audited on every profile they belong to',
      description:
        'Every feature is off until the operator grants it (features.ts). A second grant changes nothing and keeps the first grantedAt. ' +
        'A signup waiting for review is refused; a disabled account may hold a flag, which waits until it can sign in.',
      security: [{ adminToken: [] }],
      request: { params: UserFeatureParams },
      responses: {
        200: { description: 'The flag is on', content: { 'application/json': { schema: FeatureGrantResponseSchema } } },
        404: unknownUser,
        409: { description: 'The user is waiting for signup review (CONFLICT, details.reason USER_PENDING_REVIEW)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Unknown feature (VALIDATION_FAILED, details.field feature)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const params = c.req.valid('param');
      return c.json(await features.grant(params.userId, params.feature, ctxOf(c)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/v1/users/{userId}/features/{feature}',
      tags: ['Admin'],
      summary: 'Turn a feature off for a person (idempotent); seen on their very next request',
      security: [{ adminToken: [] }],
      request: { params: UserFeatureParams },
      responses: {
        200: { description: 'The flag is off', content: { 'application/json': { schema: FeatureRevokeResponseSchema } } },
        404: unknownUser,
        422: { description: 'Unknown feature (VALIDATION_FAILED, details.field feature)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const params = c.req.valid('param');
      return c.json(await features.revoke(params.userId, params.feature, ctxOf(c)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/features/{feature}',
      tags: ['Admin'],
      summary: 'Everyone holding a feature now, oldest grant first',
      security: [{ adminToken: [] }],
      request: { params: FeatureParam },
      responses: {
        200: { description: 'The holders', content: { 'application/json': { schema: FeatureHoldersSchema } } },
        422: { description: 'Unknown feature (VALIDATION_FAILED, details.field feature)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const feature = featureOf(c.req.valid('param').feature);
      const holders = await store.features.holders(feature);
      return c.json({ feature, holders: holders.map((h) => ({ userId: h.userId, email: h.email, grantedAt: h.grantedAt.toISOString() })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/users/{userId}/sessions/revoke',
      tags: ['Admin'],
      summary: 'Sign a user out everywhere (revokes every live session)',
      security: [{ adminToken: [] }],
      request: { params: UserIdParam },
      responses: {
        200: { description: 'How many sessions were revoked', content: { 'application/json': { schema: RevokeSessionsResponseSchema } } },
        404: notFound,
        ...adminErrors,
      },
    }),
    async (c) => {
      return c.json(await accounts.revokeSessions(c.req.valid('param').userId, ctxOf(c)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/v1/users/{userId}/two-factor',
      tags: ['Admin'],
      summary: 'Reset a person\'s two-step sign-in after checking who they are (MUT-710 D9)',
      description:
        'For a person who lost their authenticator and recovery codes. Turns two-step sign-in off, signs them out everywhere, audits it on each of their profiles (ADMIN) and mails them a notice. A suspected takeover is `rotate --lock` plus this (the attacker may have enrolled their own factor).',
      security: [{ adminToken: [] }],
      request: { params: UserIdParam },
      responses: {
        200: { description: 'Reset', content: { 'application/json': { schema: z.object({ reset: z.literal(true), revoked: z.number().int().min(0) }).openapi('TwoFactorResetResponse') } } },
        404: notFound,
        409: { description: 'CONFLICT reason TWO_FACTOR_OFF', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { userId } = c.req.valid('param');
      const user = await store.users.getById(userId);
      if (!user) throw new ApiError('NOT_FOUND', 'Unknown user');
      const state = await store.twoFactor.get(userId);
      const rows: AuditEventInput[] = (await store.memberships.listByUser(userId)).map((m) => ({
        organizationId: m.organizationId, actorType: 'ADMIN', actorId: null, action: 'user.two_factor_reset_by_operator', entityType: 'user', entityId: userId, requestId: c.get('requestId'), metadata: { method: state?.method ?? null },
      }));
      if (!state || !(await store.twoFactor.disable(userId, c.get('now')(), rows))) throw new ApiError('CONFLICT', 'Two-step sign-in is off for this person', { reason: 'TWO_FACTOR_OFF' });
      const { revoked } = await accounts.revokeSessions(userId, ctxOf(c));
      authLog(logger, { kind: 'two_factor.reset_by_operator', userId, method: state.method, requestId: c.get('requestId') });
      await options.alerts?.twoFactorOff(c, user, 'operator');
      if (options.mailer) {
        try {
          await options.mailer.send({ to: user.email, template: 'two-factor-changed', locale: user.locale, vars: { change: 'reset', method: state.method, signInLink: `${setupLinkOrigin(sessions.portalOrigin, c.req.url).replace(/\/+$/, '')}/` }, idempotencyKey: `two-factor-reset:${userId}:${c.get('requestId')}` });
        } catch (err) {
          logger.error({ err, userId }, 'two-step reset notice failed');
        }
      }
      return c.json({ reset: true as const, revoked }, 200);
    },
  );

  return app;
}
