import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { FeatureBoard } from '../features.js';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import type { Context } from 'hono';
import { personSession, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import type { ServerEvents } from '../analytics/server-events.js';
import { beginOperatorStepUp, finishOperatorStepUp, operatorStepUpUntil } from '../auth/step-up.js';
import type { WebauthnConfig } from '../auth/webauthn.js';
import { ApiError } from '../errors.js';
import type { ErrorReporter } from '../observability/reporter.js';
import { accountActions, type AccountStatusVerb } from '../operator/actions/accounts.js';
import { assertFutureExpiry, billingGrantActions } from '../operator/actions/billingGrants.js';
import { featureActions, type FeatureActionOptions } from '../operator/actions/features.js';
import { malafatDelegationActions } from '../operator/actions/malafatDelegation.js';
import { moneyOwnerActions } from '../operator/actions/moneyOwner.js';
import { paperCopyActions } from '../operator/actions/paperCopies.js';
import { partnerAppOpen } from '../platform/partner-apps.js';
import { partnerConnectionActions } from '../operator/actions/partnerConnection.js';
import { signupReviewActions, type SignupReviewActionOptions } from '../operator/actions/signupReviews.js';
import {
  EntitlementGrantSchema,
  ErrorEnvelopeSchema,
  IssueSetupLinkRequestSchema,
  OperatorBillingGrantListSchema,
  OperatorFeatureStateRequestSchema,
  OperatorFeatureStateResponseSchema,
  OperatorCreateBillingGrantRequestSchema,
  IntegrationProviderSchema,
  OperatorConnectPartnerRequestSchema,
  OperatorConnectPartnerResponseSchema,
  OperatorDisconnectPartnerResponseSchema,
  OperatorMalafatDelegationRequestSchema,
  OperatorMoneyOwnerRequestSchema,
  OperatorMoneyOwnerSchema,
  OperatorPaperCopiesOverviewSchema,
  OperatorPaperCopiesRequestSchema,
  OperatorPaperCopiesSchema,
  OperatorMalafatDelegationSchema,
  RevokeEntitlementGrantResponseSchema,
  IssueSetupLinkResponseSchema,
  OperatorAccountListQuerySchema,
  OperatorAccountListSchema,
  OperatorAccountSearchSchema,
  OperatorAccountStatusResponseSchema,
  OperatorAccountViewSchema,
  OperatorSignupReviewListSchema,
  OperatorStepUpSchema,
  PasskeySignInChallengeSchema,
  PasskeySignInRequestSchema,
  RevokeSessionsResponseSchema,
  SignupReviewDecisionSchema,
  SignupReviewListQuerySchema,
} from '../schemas.js';
import type { PasskeyRequestOptionsSchema } from '../schemas.js';
import { serializeGrant, serializeIntegration, serializeUser } from '../serializers.js';
import type { PartnerProgramConfig } from '../partners/program.js';

/**
 * MUT-459 (ADR-212): the portal's operator console, signed in as an operator. Mounted behind the /v1 authenticate()
 * and operatorGate (auth/operator-gate.ts): a non-operator gets 404, every write needs a fresh passkey step-up.
 *
 * The actions run on the unguarded store (`store` here is the base store, as the admin routes' raw access): the store
 * guard refuses `operator` methods to every principal (ADR-037 decision 7), and these routes are the one session
 * surface allowed them, reached only through the operator gate. They answer exactly what /admin answers, from the same
 * action module, with the operator as the actor (audit actorId, `decidedBy` operator:<id>).
 *
 *   GET  /v1/operator/signup-reviews                       the queue + when the step-up lapses
 *   POST /v1/operator/signup-reviews/{userId}/approve|decline|resend
 *   POST /v1/operator/step-up/options  →  POST /v1/operator/step-up
 *
 * MUT-461: accounts, from operator/actions/accounts.ts (shared with /admin/v1/users). An operator never acts on their
 * own account here (E10: 409 OWN_ACCOUNT); their own is You › Account. MUT-527 amends E10 for features only (below).
 *
 *   GET  /v1/operator/accounts?q=&limit=&cursor=           MUT-527: every account, newest sign-in first, paged
 *   GET  /v1/operator/accounts?email=                      exact email (D5): one match or null
 *   GET  /v1/operator/accounts/{userId}                    the account view
 *   POST /v1/operator/accounts/{userId}/disable|enable|sessions/revoke|setup-link
 *
 * MUT-462: billing grants and feature flags on an account (actions shared with /admin/v1/billing/grants and
 * /admin/v1/users/{id}/features; E10 again: never the operator's own billing; MUT-527: their own features yes, with
 * the step-up). MUT-960 retired the firm requests (ADR-512).
 *
 *   GET|POST /v1/operator/accounts/{userId}/billing-grants        DELETE …/billing-grants/{grantId}
 *   PUT /v1/operator/accounts/{userId}/features/{feature}/state   MUT-2621: on or off for the person, with why
 */
export interface OperatorRouteOptions extends SignupReviewActionOptions {
  webauthn: WebauthnConfig | null;
  /** The account actions digest setup-link tokens with the session pepper. */
  settings: Pick<SessionSettings, 'portalOrigin' | 'pepper'>;
  /** MUT-434 (D14): forced agent disconnects are noted here. Absent = nowhere. */
  reporter?: ErrorReporter;
  /** MUT-2621: what the running server's switches open. */
  featureBoard: FeatureBoard;
  /** MUT-441 (R5): told after a feature is granted. No feature uses it since MUT-659 retired receipt_reading. */
  onGranted?: FeatureActionOptions['onGranted'];
  /** MUT-580: a pilot grant naming a partner makes the tester his referral. Absent = off. */
  partnerProgram?: PartnerProgramConfig;
  /** MUT-2318: where a pilot grant's `marketing_email_consent_changed` goes. Absent = nowhere. */
  serverEvents?: ServerEvents;
}

/** Every operator route is the person's own, on no profile (no X-Mutaba3a-Profile); the lapse gate leaves them open. */
export const OPERATOR_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/operator/signup-reviews',
  'POST /v1/operator/signup-reviews/:userId/approve',
  'POST /v1/operator/signup-reviews/:userId/decline',
  'POST /v1/operator/signup-reviews/:userId/resend',
  'POST /v1/operator/step-up/options',
  'POST /v1/operator/step-up',
  'GET /v1/operator/accounts',
  'GET /v1/operator/accounts/:userId',
  'POST /v1/operator/accounts/:userId/disable',
  'POST /v1/operator/accounts/:userId/enable',
  'POST /v1/operator/accounts/:userId/sessions/revoke',
  'POST /v1/operator/accounts/:userId/setup-link',
  'GET /v1/operator/accounts/:userId/billing-grants',
  'POST /v1/operator/accounts/:userId/billing-grants',
  'DELETE /v1/operator/accounts/:userId/billing-grants/:grantId',
  'PUT /v1/operator/accounts/:userId/features/:feature/state',
  'POST /v1/operator/organizations/:organizationId/malafat-delegation',
  // MUT-1899: the per-profile "MTB3A owns the money" switch.
  'POST /v1/operator/organizations/:organizationId/money-owner',
  // MUT-2496: the copies of a business's papers in Makhzan.
  'POST /v1/operator/organizations/:organizationId/paper-copies',
  'GET /v1/operator/paper-copies',
  // MUT-1881: the operator's partner connect and its delegation switch, for any partner app.
  'PUT /v1/operator/organizations/:organizationId/integrations/:provider',
  'DELETE /v1/operator/organizations/:organizationId/integrations/:provider',
  'POST /v1/operator/organizations/:organizationId/integrations/:provider/delegation',
]);

/** MUT-593: the operator's per-firm Malafat switch, dark (404) while MALAFAT_DELEGATION is off. */
export const MALAFAT_DELEGATION_OPERATOR_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/operator/organizations/:organizationId/malafat-delegation', 'POST /v1/operator/organizations/:organizationId/integrations/:provider/delegation']);

const SESSION = [{ session: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const operatorErrors = {
  401: errorResponse('Not signed in'),
  403: errorResponse('CROSS_SITE_REQUEST; or, on a write, RECENT_SIGN_IN_REQUIRED `{ method: "passkey", windowMinutes }`: step up with the passkey first'),
  404: errorResponse('Not an operator (or, on a decision, no review for this user)'),
} as const;
const UserIdParam = z.object({ userId: z.string().uuid().openapi({ param: { name: 'userId', in: 'path' } }) });
const GrantParams = UserIdParam.extend({ grantId: z.string().uuid().openapi({ param: { name: 'grantId', in: 'path' } }) });
/** A plain string, checked by the action so an unknown name answers 422 with `{ field: 'feature' }`, as /admin does. */
const FeatureParams = UserIdParam.extend({ feature: z.string().max(64).openapi({ param: { name: 'feature', in: 'path' }, example: 'agent_access' }) });
const OrganizationIdParam = z.object({ organizationId: z.string().uuid().openapi({ param: { name: 'organizationId', in: 'path' } }) });
const PartnerParams = OrganizationIdParam.extend({ provider: IntegrationProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }) });

export function operatorRoutes(options: OperatorRouteOptions): OpenAPIHono<AppEnv> {
  const actions = signupReviewActions(options);
  const { store, webauthn, logger, settings } = options;
  const accountOptions = { store, logger, sessions: settings, ...(options.reporter ? { reporter: options.reporter } : {}) };
  const accounts = accountActions({ ...accountOptions, featureBoard: options.featureBoard });
  const grants = billingGrantActions({ store, ...(options.partnerProgram ? { partners: { config: options.partnerProgram, pepper: settings.pepper } } : {}), ...(options.serverEvents ? { serverEvents: options.serverEvents } : {}) });
  const features = featureActions({ ...accountOptions, ...(options.onGranted ? { onGranted: options.onGranted } : {}) });
  const delegation = malafatDelegationActions({ store });
  const moneyOwner = moneyOwnerActions({ store });
  const paperCopies = paperCopyActions({ store });
  const partners = partnerConnectionActions({ store });
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/signup-reviews',
      tags: ['Operator'],
      summary: 'The signup review queue, oldest first, as the admin list, plus when this session’s passkey step-up lapses (MUT-459)',
      security: SESSION,
      request: { query: SignupReviewListQuerySchema },
      responses: {
        200: { description: 'Reviews', content: { 'application/json': { schema: OperatorSignupReviewListSchema } } },
        422: errorResponse('Validation failed'),
        ...operatorErrors,
      },
    }),
    async (c) => {
      const page = await actions.list(c.req.valid('query'));
      const until = operatorStepUpUntil(personSession(c).session, c.get('now')());
      return c.json({ ...page, stepUpUntil: until?.toISOString() ?? null }, 200);
    },
  );

  const decisionResponses = {
    200: { description: 'Decided (or mailed again); `mail` says what became of the person’s mail', content: { 'application/json': { schema: SignupReviewDecisionSchema } } },
    409: errorResponse('CONFLICT: details.reason ALREADY_DECIDED, NOT_EMPTY (decline), or NOT_APPROVED (resend). MUT-737: SIGNUP_REVIEW_RETIRED (approve, decline) with OPEN_SIGNUP on'),
    ...operatorErrors,
  } as const;

  for (const [verb, summary] of [
    ['approve', 'Approve a signup: the account opens, its 14-day trial starts now, and the person is mailed'],
    ['decline', 'Decline a signup: the empty account and its personal profile are deleted, and the person is mailed'],
    ['resend', 'Mail an approved signup its “your account is ready” message again, after a send that didn’t go'],
  ] as const) {
    app.openapi(
      createRoute({
        method: 'post',
        path: `/v1/operator/signup-reviews/{userId}/${verb}`,
        tags: ['Operator'],
        summary: `${summary} (MUT-459)`,
        security: SESSION,
        request: { params: UserIdParam },
        responses: decisionResponses,
      }),
      async (c) => {
        const userId = c.req.valid('param').userId;
        const ctx = contextOf(c);
        const result = verb === 'approve' ? await actions.approve(userId, ctx) : verb === 'decline' ? await actions.decline(userId, ctx) : await actions.resendApproval(userId, ctx);
        return c.json(result, 200);
      },
    );
  }

  const configured = (): WebauthnConfig => {
    if (!webauthn) throw new ApiError('NOT_FOUND', 'Passkeys are not available on this server');
    return webauthn;
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/step-up/options',
      tags: ['Operator'],
      summary: 'Start an operator passkey step-up: the options for navigator.credentials.get(), offering only your passkeys (MUT-459)',
      description: 'Single-use, 5 minutes, bound to you. Then POST /v1/operator/step-up.',
      security: SESSION,
      responses: {
        200: { description: 'A step-up challenge', content: { 'application/json': { schema: PasskeySignInChallengeSchema } } },
        409: errorResponse('CONFLICT: details.reason OPERATOR_NEEDS_PASSKEY (no passkey left on the account)'),
        ...operatorErrors,
      },
    }),
    async (c) => {
      const { challengeId, publicKey } = await beginOperatorStepUp(store, configured(), c.get('identity').user, c.get('now')());
      return c.json({ challengeId, publicKey: publicKey as unknown as z.infer<typeof PasskeyRequestOptionsSchema> }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/step-up',
      tags: ['Operator'],
      summary: 'Finish an operator passkey step-up: operator writes are open for 10 minutes (MUT-459)',
      security: SESSION,
      request: { body: { content: { 'application/json': { schema: PasskeySignInRequestSchema } }, required: true } },
      responses: {
        200: { description: 'Stepped up', content: { 'application/json': { schema: OperatorStepUpSchema } } },
        403: errorResponse('PASSKEY_NOT_ACCEPTED (another person’s passkey, a sign-in or used or expired challenge, a bad signature), or CROSS_SITE_REQUEST'),
        401: operatorErrors[401],
        404: operatorErrors[404],
        422: errorResponse('Validation failed'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const until = await finishOperatorStepUp(
        { store, webauthn: configured(), logger },
        personSession(c),
        { challengeId: body.challengeId, response: body.response as unknown as AuthenticationResponseJSON },
        { now: c.get('now')(), requestId: c.get('requestId') },
      );
      return c.json({ stepUpUntil: until.toISOString() }, 200);
    },
  );

  // ---- MUT-461: accounts ------------------------------------------------------------------------------------------

  const accountErrors = {
    ...operatorErrors,
    404: errorResponse('Not an operator, or NOT_FOUND with details.reason ACCOUNT_NOT_FOUND: no such account'),
  } as const;
  const stepUpUntilOf = (c: Context<AppEnv>) => operatorStepUpUntil(personSession(c).session, c.get('now')())?.toISOString() ?? null;

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/accounts',
      tags: ['Operator'],
      summary: 'List every account, newest sign-in first, paged and filtered by `q` (MUT-527); or, with `email`, find one by its exact address (MUT-461)',
      description:
        'Without `email`: OperatorAccountList, newest sign-in first (never signed in last), then newest created; `q` keeps the accounts whose email or display name contains it, ignoring case. With `email`: OperatorAccountSearch, the exact normalised address, no match being 200 with account null (unchanged since MUT-461).',
      security: SESSION,
      request: { query: OperatorAccountListQuerySchema },
      responses: {
        200: {
          description: 'A page of accounts (no `email`), or zero or one account (`email`); and when the step-up lapses',
          content: { 'application/json': { schema: z.union([OperatorAccountListSchema, OperatorAccountSearchSchema]) } },
        },
        422: errorResponse('Validation failed (a limit outside 1–100, or a cursor this API did not issue: details.field)'),
        ...operatorErrors,
      },
    }),
    async (c) => {
      const query = c.req.valid('query');
      if (query.email === undefined) return c.json({ ...(await accounts.list({ ...query, pilot: query.pilot !== undefined })), stepUpUntil: stepUpUntilOf(c) }, 200);
      const user = await accounts.findByEmail(query.email);
      const account = user ? { id: user.id, email: user.email, displayName: user.displayName, status: user.status } : null;
      return c.json({ account, stepUpUntil: stepUpUntilOf(c) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/accounts/{userId}',
      tags: ['Operator'],
      summary: 'One account as the operator sees it: status, last sign-in, passkeys, flags, devices, agents, profiles and billing (MUT-461)',
      security: SESSION,
      request: { params: UserIdParam },
      responses: {
        200: { description: 'The account, and when the step-up lapses', content: { 'application/json': { schema: OperatorAccountViewSchema } } },
        ...accountErrors,
      },
    }),
    async (c) => c.json({ account: await accounts.view(c.req.valid('param').userId, c.get('now')()), stepUpUntil: stepUpUntilOf(c) }, 200),
  );

  /** E10: the operator's own account is never acted on from the console (a disable or sign-out would lock them out). */
  const notOwn = (c: Context<AppEnv>, userId: string) => {
    if (userId === c.get('identity').user.id) throw new ApiError('CONFLICT', 'Change your own account from You › Account, not the operator console', { reason: 'OWN_ACCOUNT' });
  };
  const ownAccount = errorResponse('CONFLICT: details.reason OWN_ACCOUNT (your own account), USER_PENDING_REVIEW (a waiting signup: approve or decline it), or USER_DISABLED (a setup link for a disabled account)');

  for (const verb of ['disable', 'enable'] as const satisfies readonly AccountStatusVerb[]) {
    app.openapi(
      createRoute({
        method: 'post',
        path: `/v1/operator/accounts/{userId}/${verb}`,
        tags: ['Operator'],
        summary:
          verb === 'disable'
            ? 'Disable an account (idempotent): every session and connected agent ends, and sign-in is refused (MUT-461)'
            : 'Enable a disabled account again (idempotent) (MUT-461)',
        security: SESSION,
        request: { params: UserIdParam },
        responses: {
          200: { description: 'The account, and what the disable ended', content: { 'application/json': { schema: OperatorAccountStatusResponseSchema } } },
          409: ownAccount,
          ...accountErrors,
        },
      }),
      async (c) => {
        const userId = c.req.valid('param').userId;
        notOwn(c, userId);
        const result = await accounts.setStatus(userId, verb, contextOf(c));
        return c.json({ ...result, user: serializeUser(result.user) }, 200);
      },
    );
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/accounts/{userId}/sessions/revoke',
      tags: ['Operator'],
      summary: 'Sign an account out everywhere: every session and connected agent ends; the password still works (MUT-461)',
      security: SESSION,
      request: { params: UserIdParam },
      responses: {
        200: { description: 'How many sessions and agents ended', content: { 'application/json': { schema: RevokeSessionsResponseSchema } } },
        409: ownAccount,
        ...accountErrors,
      },
    }),
    async (c) => {
      const userId = c.req.valid('param').userId;
      notOwn(c, userId);
      return c.json(await accounts.revokeSessions(userId, contextOf(c)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/accounts/{userId}/setup-link',
      tags: ['Operator'],
      summary: 'Issue a one-time setup link, returned once; any earlier open link is cancelled. With `lock` the password stops and every session ends now (MUT-461)',
      security: SESSION,
      request: { params: UserIdParam, body: { required: false, content: { 'application/json': { schema: IssueSetupLinkRequestSchema } } } },
      responses: {
        200: { description: 'The link, shown once', content: { 'application/json': { schema: IssueSetupLinkResponseSchema } } },
        409: ownAccount,
        422: errorResponse('Validation failed'),
        ...accountErrors,
      },
    }),
    async (c) => {
      const userId = c.req.valid('param').userId;
      notOwn(c, userId);
      // The body is optional: with none, the validator is skipped and nothing is defaulted (the action falls back).
      const body: { validHours?: number | undefined; lock?: boolean | undefined } = c.req.valid('json') ?? {};
      const result = await accounts.issueSetupLink(userId, body, contextOf(c));
      return c.json({ ...result, user: serializeUser(result.user) }, 200);
    },
  );

  // ---- MUT-462: billing grants and feature flags on an account ----------------------------------------------------

  const ownOrUnknown = errorResponse('CONFLICT: details.reason OWN_ACCOUNT (your own account), or USER_PENDING_REVIEW (a flag for a waiting signup)');

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/accounts/{userId}/billing-grants',
      tags: ['Operator'],
      summary: 'An account’s billing grants, newest first, revoked ones included (MUT-462)',
      security: SESSION,
      request: { params: UserIdParam },
      responses: {
        200: { description: 'The grants, and when the step-up lapses', content: { 'application/json': { schema: OperatorBillingGrantListSchema } } },
        ...accountErrors,
      },
    }),
    async (c) => {
      const user = await accounts.mustGet(c.req.valid('param').userId);
      const list = await store.billing.listGrants({ userId: user.id });
      return c.json({ grants: list.map(serializeGrant), stepUpUntil: stepUpUntilOf(c) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/accounts/{userId}/billing-grants',
      tags: ['Operator'],
      summary: 'Grant billing coverage to the person’s own profiles, with a reason and an optional expiry (MUT-462)',
      description: 'MUT-752 (ADR-296): `cohort` makes it a pilot (not ACCOUNTANT, 60 days unless `expiresAt`), `referredByUserId` the referring accountant (only with `cohort`).',
      security: SESSION,
      request: { params: UserIdParam, body: { required: true, content: { 'application/json': { schema: OperatorCreateBillingGrantRequestSchema } } } },
      responses: {
        201: { description: 'Granted; grantedBy is operator:<your id>', content: { 'application/json': { schema: EntitlementGrantSchema } } },
        409: ownOrUnknown,
        422: errorResponse('Validation failed (an expiry in the past: details.field expiresAt)'),
        ...accountErrors,
      },
    }),
    async (c) => {
      const userId = c.req.valid('param').userId;
      notOwn(c, userId);
      const body = c.req.valid('json');
      assertFutureExpiry(body.expiresAt, c.get('now')());
      const user = await accounts.mustGet(userId);
      const grant = await grants.create({ target: { userId: user.id, organizationId: null }, tier: body.tier, reason: body.reason, expiresAt: body.expiresAt, cohort: body.cohort, referredByUserId: body.referredByUserId, watchConsent: body.watchConsent }, contextOf(c));
      return c.json(serializeGrant(grant), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/operator/accounts/{userId}/billing-grants/{grantId}',
      tags: ['Operator'],
      summary: 'Revoke one of the account’s grants (kept, with revokedAt set); revoking twice changes nothing (MUT-462)',
      security: SESSION,
      request: { params: GrantParams },
      responses: {
        200: { description: 'Revoked, or already revoked', content: { 'application/json': { schema: RevokeEntitlementGrantResponseSchema } } },
        409: ownOrUnknown,
        ...operatorErrors,
        404: errorResponse('Not an operator, ACCOUNT_NOT_FOUND, or no such grant on this account'),
      },
    }),
    async (c) => {
      const { userId, grantId } = c.req.valid('param');
      notOwn(c, userId);
      const user = await accounts.mustGet(userId);
      const result = await grants.revoke(grantId, contextOf(c), { userId: user.id });
      return c.json({ grant: serializeGrant(result.grant), revoked: result.revoked }, 200);
    },
  );

  // MUT-527 (E10 amendment, Basel 2026-10-31): features are the one thing an operator may switch on their own account
  // here, behind the same step-up and audited the same way; no OWN_ACCOUNT check on this route.
  const featureErrors = {
    ...accountErrors,
    409: errorResponse('CONFLICT: details.reason USER_PENDING_REVIEW (a waiting signup) or TURNED_OFF_BY_PERSON (their own Claude switch)'),
    422: errorResponse('Unknown feature (VALIDATION_FAILED, details.field feature)'),
  } as const;

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/operator/accounts/{userId}/features/{feature}/state',
      tags: ['Operator'],
      summary: 'Turn a feature on or off for the person, with why, your own account included (MUT-462, MUT-527, MUT-2621)',
      description:
        'Off: where the feature is open to everyone, it is turned off for this person and every one of its routes answers them as if it were off; otherwise their grant is removed. On: lifts that, and grants it where it is not open to everyone. No data is deleted. Audited with the reason. Idempotent. Agent access off disconnects every agent.',
      security: SESSION,
      request: { params: FeatureParams, body: { required: true, content: { 'application/json': { schema: OperatorFeatureStateRequestSchema } } } },
      responses: {
        200: { description: 'The switch now; `changed` false when it already was', content: { 'application/json': { schema: OperatorFeatureStateResponseSchema } } },
        ...featureErrors,
      },
    }),
    async (c) => {
      const { userId, feature } = c.req.valid('param');
      return c.json(await features.set(userId, feature, c.req.valid('json'), options.featureBoard, contextOf(c)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/organizations/{organizationId}/malafat-delegation',
      tags: ['Operator'],
      summary: 'Let Malafat act for each member of a firm it feeds, or stop it (MUT-593)',
      description: 'Off ends every member’s Malafat connection for this firm at once; turning it on again revives none (each person reconnects from Malafat). Audited.',
      security: SESSION,
      request: { params: OrganizationIdParam, body: { required: true, content: { 'application/json': { schema: OperatorMalafatDelegationRequestSchema } } } },
      responses: {
        200: { description: 'The switch as it now stands', content: { 'application/json': { schema: OperatorMalafatDelegationSchema } } },
        409: errorResponse('CONFLICT with details.reason NOT_MALAFAT_FED: no CONNECTED Malafat integration on this profile'),
        ...operatorErrors,
      },
    }),
    async (c) => c.json(await delegation.set(c.req.valid('param').organizationId, c.req.valid('json').enabled, contextOf(c), c.req.valid('json').returnHosts), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/organizations/{organizationId}/money-owner',
      tags: ['Operator'],
      summary: 'Let MTB3A own the money of a Malafat-synced profile, or give it back (MUT-1899, ADR-662)',
      description: 'On, the profile’s money (income, expenses, statements, the invoice inbox) is written here as on any Business; its members stay Malafat’s. Off returns it to Malafat’s ledger rules. Audited.',
      security: SESSION,
      request: { params: OrganizationIdParam, body: { required: true, content: { 'application/json': { schema: OperatorMoneyOwnerRequestSchema } } } },
      responses: {
        200: { description: 'The switch as it now stands', content: { 'application/json': { schema: OperatorMoneyOwnerSchema } } },
        409: errorResponse('CONFLICT with details.reason NOT_MALAFAT_FED: no CONNECTED Malafat integration on this profile'),
        ...operatorErrors,
      },
    }),
    async (c) => c.json(await moneyOwner.set(c.req.valid('param').organizationId, c.req.valid('json').enabled, contextOf(c)), 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/organizations/{organizationId}/paper-copies',
      tags: ['Operator'],
      summary: 'Copy a business’s papers to Makhzan, or stop (MUT-2496, ADR-822)',
      description: 'The switch `makhzan_paper_copies`, off for every business. On, each paper changed from now on is copied; what is there already is not queued. Off, nothing more is sent and nothing here changes; what is deleted here is still erased there. Audited. Additive since 1.684.0-mut2496.',
      security: SESSION,
      request: { params: OrganizationIdParam, body: { required: true, content: { 'application/json': { schema: OperatorPaperCopiesRequestSchema } } } },
      responses: { 200: { description: 'The switch as it now stands', content: { 'application/json': { schema: OperatorPaperCopiesSchema } } }, ...operatorErrors },
    }),
    async (c) => c.json(await paperCopies.set(c.req.valid('param').organizationId, c.req.valid('json').enabled, contextOf(c)), 200),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/paper-copies',
      tags: ['Operator'],
      summary: 'How many copies of business papers are behind in Makhzan (MUT-2496, ADR-822)',
      description: 'Ids, counts and error codes only: never a paper’s kind, name or content. Every business that is on or has a copy. Additive since 1.684.0-mut2496.',
      security: SESSION,
      responses: { 200: { description: 'By business, and what deleted businesses still have there', content: { 'application/json': { schema: OperatorPaperCopiesOverviewSchema } } }, ...operatorErrors },
    }),
    async (c) => c.json(await paperCopies.overview(), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/operator/organizations/{organizationId}/integrations/{provider}',
      tags: ['Operator'],
      summary: 'Connect a profile to a partner app’s tenant (MUT-1881, ADR-543)',
      description: 'The operator-run service connection: no partner key is involved. Idempotent for the same tenant; a different tenant on a connected profile, or a tenant held by another profile, is 409 ORGANIZATION_MISMATCH. A Personal profile is 409 PERSONAL_PROFILE. Audited.',
      security: SESSION,
      request: { params: PartnerParams, body: { required: true, content: { 'application/json': { schema: OperatorConnectPartnerRequestSchema } } } },
      responses: {
        200: { description: 'Already connected to this tenant', content: { 'application/json': { schema: OperatorConnectPartnerResponseSchema } } },
        201: { description: 'Connected', content: { 'application/json': { schema: OperatorConnectPartnerResponseSchema } } },
        409: errorResponse('ORGANIZATION_MISMATCH or PERSONAL_PROFILE'),
        422: errorResponse('Validation failed'),
        ...operatorErrors,
      },
    }),
    async (c) => {
      const { organizationId, provider } = c.req.valid('param');
      // MUT-1750: an app behind PARTNER_APPS is unknown while it is off.
      if (!partnerAppOpen(provider, c.get('partnerApps'))) throw new ApiError('NOT_FOUND', 'Not found');
      const result = await partners.connect(organizationId, provider, c.req.valid('json'), contextOf(c));
      return c.json({ integration: serializeIntegration(result.integration), created: result.created }, result.created ? 201 : 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/operator/organizations/{organizationId}/integrations/{provider}',
      tags: ['Operator'],
      summary: 'Disconnect a profile from an app that cannot do it itself (MUT-1843)',
      description: 'Only for DOCS (Makhzan): the other apps end their own connections. Its next entitlements read answers 404. What the profile was granted stays, so connecting it again brings it back. Idempotent. Audited. Since 1.578.0-mut1843.',
      security: SESSION,
      request: { params: PartnerParams },
      responses: {
        200: { description: 'Disconnected, or already', content: { 'application/json': { schema: OperatorDisconnectPartnerResponseSchema } } },
        409: errorResponse('CONFLICT with details.reason DISCONNECTED_BY_APP'),
        ...operatorErrors,
      },
    }),
    async (c) => {
      const { organizationId, provider } = c.req.valid('param');
      if (!partnerAppOpen(provider, c.get('partnerApps'))) throw new ApiError('NOT_FOUND', 'Not found');
      const result = await partners.disconnect(organizationId, provider, contextOf(c));
      return c.json({ integration: serializeIntegration(result.integration), changed: result.changed }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/organizations/{organizationId}/integrations/{provider}/delegation',
      tags: ['Operator'],
      summary: 'Let a partner app act for each member of a connected firm, or stop it (MUT-1881)',
      description: 'The per-firm switch of ADR-254 for any partner app; the Malafat route above is its older twin. Off ends every member’s connection for this firm at once. Audited.',
      security: SESSION,
      request: { params: PartnerParams, body: { required: true, content: { 'application/json': { schema: OperatorMalafatDelegationRequestSchema } } } },
      responses: {
        200: { description: 'The switch as it now stands', content: { 'application/json': { schema: OperatorMalafatDelegationSchema } } },
        409: errorResponse('CONFLICT with details.reason NOT_PARTNER_CONNECTED: no CONNECTED integration of this app on the profile'),
        ...operatorErrors,
      },
    }),
    async (c) => c.json(await delegation.set(c.req.valid('param').organizationId, c.req.valid('json').enabled, contextOf(c), c.req.valid('json').returnHosts, c.req.valid('param').provider), 200),
  );

  return app;
}

function contextOf(c: Context<AppEnv>) {
  return { actor: { kind: 'operator' as const, userId: c.get('identity').user.id }, at: c.get('now')(), requestId: c.get('requestId'), requestUrl: c.req.url };
}
