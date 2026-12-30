import { randomBytes } from 'node:crypto';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { personSession, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { finishTwoFactor, signIn, signInWithCode, signInWithPasskey, warmDummyHash, type CreateFromCode } from '../auth/sign-in.js';
import { defaultDisplayName, signupAccountOutcome } from '../auth/self-service.js';
import { DEVICE_SIGNUP_POLICY, deviceSignupLinkDigest } from '../auth/sign-in-code.js';
import type { Logger } from '../logger.js';
import { personalProfileFor } from '../personal-profile.js';
import { draftForSignupLink, type PartnerProgramConfig } from '../partners/program.js';
import { signupRiskOf } from './account-setup.js';
import type { TwoFactorFlow } from '../auth/two-factor-flow.js';
import type { WebauthnConfig } from '../auth/webauthn.js';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { requestClientIp, sessionLifetime } from '../auth/sessions.js';
import type { SignInLockout } from '../auth/sign-in-lockout.js';
import type { PasswordHasher } from '../auth/users.js';
import { ApiError } from '../errors.js';
import { CLIENT_RELEASE_MAX, CLIENT_RELEASE_PATTERN, type CurrentTerms } from '../legal.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore, UserRecord } from '../repositories/ports.js';
import { DeviceCodeSignInRequestSchema, DeviceSessionSchema, ErrorEnvelopeSchema, PasskeySignInRequestSchema, SignInRequestSchema, TwoFactorFinishRequestSchema } from '../schemas.js';
import { buildMeFor } from './me.js';
import { businessTrialStarted, type TrialEvents } from '../billing/trial-events.js';
import type { ServerEvents } from '../analytics/server-events.js';
import { clientSurfaceOf, emitMarketingEmailChanged, marketingEmailRow } from '../consent/marketing-email.js';
import { termsAcceptanceOf, termsAcceptedEvent } from '../terms-acceptance.js';

/**
 * Native-app sign-in and sign-out (MUT-64): the bearer-token mirror of
 * POST/DELETE /v1/sessions. Shares signIn()'s credential-verification core
 * with the portal route, so the throttle/lockout/audit behavior is identical
 * — the two differences are the transport (a returned token instead of a
 * cookie) and that this route never checks same-origin: a native app has no
 * Origin/Sec-Fetch-Site signal comparable to a browser's.
 */
export interface DeviceSessionRouteOptions {
  store: LedgerStore;
  passwordHasher: PasswordHasher;
  settings: SessionSettings;
  throttle: SignInLockout;
  ipLimiter: RateLimiter;
  /** MUT-324: the current terms, reported in the signed-in Me. */
  terms: CurrentTerms;
  /** MUT-115: the WebAuthn relying party; null = no passkeys (POST /v1/device-sessions/passkey answers 404). */
  webauthn?: WebauthnConfig | null;
  /** MUT-710 (ADR-274): the second step every sign-in passes through when the person has it on. */
  twoFactor: TwoFactorFlow;
  /** MUT-1044 (ADR-378): the phone's Create an account, finished by the code sign-in. Absent or `on: false` = never creates. */
  deviceSignup?: DeviceSignupOptions;
}

export interface DeviceSignupOptions {
  /** `deviceSignupOpen(selfService)`: DEVICE_SIGNUP with signup, OPEN_SIGNUP and mail on. */
  on: boolean;
  /** Accounts created per client address per day (DEVICE_SIGNUP_POLICY.createIpPerDay). */
  createLimiter: RateLimiter;
  partnerProgram: PartnerProgramConfig;
  logger: Logger;
  /** MUT-1721: told when the new account's trial starts. */
  trialEvents?: TrialEvents;
  /** MUT-2330 (ADR-724): where `marketing_email_consent_changed` goes. Absent = nowhere. */
  serverEvents?: ServerEvents;
}

/** MUT-2330: the phone's build (X-App-Build), kept as the terms acceptance's client release when it is a plain token. */
function clientReleaseOf(header: string | undefined): string | undefined {
  const value = header?.trim();
  return value && value.length <= CLIENT_RELEASE_MAX && CLIENT_RELEASE_PATTERN.test(value) ? value : undefined;
}

/** A password nobody holds (MUT-596's shape): every session rule that binds to a password hash still holds. */
const randomPassword = () => randomBytes(32).toString('base64url');

/** Acts on the person, not an organization — mirrors ORGANIZATION_INDEPENDENT_ROUTES in routes/sessions.ts. */
export const DEVICE_SESSION_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['DELETE /v1/device-sessions/current']);

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function deviceSessionRoutes(options: DeviceSessionRouteOptions): OpenAPIHono<AppEnv> {
  const { store, passwordHasher, settings, throttle, ipLimiter, terms } = options;
  const webauthn = options.webauthn ?? null;
  const deviceLifetime = () => sessionLifetime('device', settings);
  const app = new OpenAPIHono<AppEnv>();
  const signInDeps = { store, passwordHasher, throttle, pepper: settings.pepper, twoFactor: options.twoFactor };
  warmDummyHash(passwordHasher);

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/device-sessions',
      tags: ['Device sessions'],
      summary: 'Sign in from a native app (returns a bearer token)',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: SignInRequestSchema } } } },
      responses: {
        201: { description: 'Signed in; the token is shown once', content: { 'application/json': { schema: DeviceSessionSchema } } },
        401: errorResponse('INVALID_CREDENTIALS — the same answer for every refusal'),
        403: errorResponse('ACCOUNT_UNDER_REVIEW — the right password for a self-service account the operator has not approved yet (MUT-367); no token — or TWO_FACTOR_REQUIRED (MUT-710): finish with POST /v1/device-sessions/two-factor'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const ip = await ipLimiter.check(`sign-in:${requestClientIp((name) => c.req.header(name), settings)}`, now);
      if (!ip.allowed) {
        c.header('Retry-After', String(ip.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
      }

      const { email, password } = c.req.valid('json');
      const { user, token } = await signIn(c, signInDeps, { email, password }, 'device', deviceLifetime());
      const me = await buildMeFor(c, store, user, terms, c.get('now')());
      return c.json({ ...me, token }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/device-sessions/passkey',
      tags: ['Device sessions'],
      summary: 'Sign in from a native app with a passkey (returns a bearer token) (MUT-115)',
      description:
        'Send the `challengeId` from POST /v1/passkey-challenges and the platform\'s assertion (WebAuthn JSON; on iOS the origin is https://<rp id>). The same IP budget, throttle and lockout as the password sign-in; every refusal is the same 401.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: PasskeySignInRequestSchema } } } },
      responses: {
        201: { description: 'Signed in; the token is shown once', content: { 'application/json': { schema: DeviceSessionSchema } } },
        401: errorResponse('INVALID_CREDENTIALS — the same answer for every refusal'),
        403: errorResponse('ACCOUNT_UNDER_REVIEW or TWO_FACTOR_REQUIRED (as the password sign-in); TWO_FACTOR_USE_PASSWORD on the code sign-in (MUT-710 D6)'),
        404: errorResponse('NOT_FOUND — passkeys are not configured on this server'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      if (!webauthn) throw new ApiError('NOT_FOUND', 'Passkeys are not available on this server');
      const now = c.get('now')();
      const ip = await ipLimiter.check(`sign-in:${requestClientIp((name) => c.req.header(name), settings)}`, now);
      if (!ip.allowed) {
        c.header('Retry-After', String(ip.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
      }
      const { challengeId, response } = c.req.valid('json');
      const { user, token } = await signInWithPasskey(
        c,
        { ...signInDeps, webauthn },
        { challengeId, response: response as unknown as AuthenticationResponseJSON },
        'device',
        deviceLifetime(),
      );
      const me = await buildMeFor(c, store, user, terms, c.get('now')());
      return c.json({ ...me, token }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/device-sessions/code',
      tags: ['Device sessions'],
      summary: 'Sign in from a native app with an emailed code (returns a bearer token) (MUT-618); finishes Create an account (MUT-1044)',
      description:
        'Send the address and the 6-digit code from POST /v1/device-sign-in-codes. The same IP budget, throttle and lockout as the password sign-in; the session is not step-up stamped. ' +
        'MUT-1044 (ADR-378): a code a create ask mailed to an address with no account creates the account here (ACTIVE on Starter, the address verified), at most 3 a day per client address; `defaultCurrency` and `timezone` set its personal profile (ILS and Asia/Jerusalem when absent). `referred` is in the answer only then, and only while the partner program is on. ' +
        'MUT-2330 (ADR-724): when the ask carried the sign-up screen\'s `consent`, the terms it named (if still current) are recorded with the account (surface phone, client release from X-App-Build) and marketing_email as ticked (surface from X-App-Platform); otherwise no terms are recorded and GET /v1/me asks for them as for anyone whose terms are due.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: DeviceCodeSignInRequestSchema } } } },
      responses: {
        201: { description: 'Signed in; the token is shown once', content: { 'application/json': { schema: DeviceSessionSchema } } },
        401: errorResponse('SIGN_IN_CODE_WRONG (details.triesLeft), SIGN_IN_CODE_EXPIRED, SIGN_IN_CODE_TOO_MANY_TRIES — the same for every address — or INVALID_CREDENTIALS'),
        403: errorResponse('ACCOUNT_UNDER_REVIEW or TWO_FACTOR_REQUIRED (as the password sign-in); TWO_FACTOR_USE_PASSWORD on the code sign-in (MUT-710 D6)'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address, or the email is locked out for now; or (MUT-1044) this client address created its accounts for the day'),
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const clientIp = requestClientIp((name) => c.req.header(name), settings);
      const ip = await ipLimiter.check(`sign-in:${clientIp}`, now);
      if (!ip.allowed) {
        c.header('Retry-After', String(ip.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
      }
      const body = c.req.valid('json');
      const created: { referred?: boolean } = {};
      const createAccount = options.deviceSignup?.on ? createFromCode(c, options.deviceSignup, { ...body, clientIp, now }, created) : undefined;
      const { user, token } = await signInWithCode(c, signInDeps, { email: body.email, code: body.code }, 'device', deviceLifetime(), createAccount);
      const me = await buildMeFor(c, store, user, terms, c.get('now')());
      return c.json({ ...me, token, ...created }, 201);
    },
  );

  /**
   * MUT-1044 (ADR-378): the account a create ask's code opens. Only through the SIGNUP link that ask issued (its digest
   * comes from the address and the code, so nothing else can name it), live, and within this client address's creations
   * for the day. One transaction, serialised per address, as the web redeem (ADR-175 §2): the user ACTIVE on Starter
   * (OPEN_SIGNUP), the address verified, a random password nobody holds (`passwordChosen` false, `signedUpVia`
   * DEVICE_CODE: later codes still reach it, and Change password sets a first one), the personal profile, the partner's
   * referral (self and colleague VOID). MUT-2330 (ADR-724): a link carrying the sign-up screen's answers records the terms
   * (when the version is still current) and marketing_email with the account; without them no terms are recorded and the
   * person accepts them on first sign-in. Null when there is no such link or another path took the address first: the
   * caller's usual refusal.
   */
  function createFromCode(
    c: Context<AppEnv>,
    signup: DeviceSignupOptions,
    request: { code: string; defaultCurrency?: string | undefined; timezone?: string | undefined; clientIp: string; now: Date },
    created: { referred?: boolean },
  ): CreateFromCode {
    return async (email: string): Promise<UserRecord | null> => {
      const { now } = request;
      const link = await store.accountSetup.findByDigest(deviceSignupLinkDigest(settings.pepper, email, request.code));
      if (!link || link.purpose !== 'SIGNUP' || link.usedAt !== null || link.cancelledAt !== null || link.expiresAt.getTime() <= now.getTime()) return null;
      const budget = await signup.createLimiter.check(`device-signup:create:${request.clientIp}`, now);
      if (!budget.allowed) {
        c.header('Retry-After', String(budget.retryAfterSeconds));
        signup.logger.warn({ limit: budget.limit }, 'device_signup.create_limited');
        throw new ApiError('RATE_LIMITED', 'Too many new accounts from this network today; try again later', { retryAfterSeconds: budget.retryAfterSeconds, reason: 'CREATE_LIMIT' });
      }
      // config refuses DEVICE_SIGNUP without OPEN_SIGNUP, so this is always ACTIVE; a review path is never opened here.
      const outcome = signupAccountOutcome(link, now, { openSignup: true, starterPlan: store.billing.starterPlan });
      if (outcome.status !== 'ACTIVE') return null;
      const referral = await draftForSignupLink(store, signup.partnerProgram, settings.pepper, link, now);
      const requestId = c.get('requestId');
      const passwordHash = await passwordHasher.hash(randomPassword());
      // MUT-2330 (ADR-724): the phone's sign-up screen's boxes. The terms count only under the version in force now (a
      // release that bumps them between the ask and the code leaves them due, asked on first sign-in like anyone's).
      const consent = link.consent;
      const acceptance = consent && consent.termsVersion === terms.version ? termsAcceptanceOf(terms, link.locale, 'device', clientReleaseOf(c.req.header('x-app-build'))) : null;
      const marketing = consent ? { on: consent.marketingEmail, source: 'signup' as const, surface: clientSurfaceOf(c.req.header('x-app-platform')), at: now } : null;
      const made = await store.accountSetup.redeemSignup({
        tokenDigest: link.tokenDigest,
        passwordHash,
        passwordChosen: false,
        signedUpVia: 'DEVICE_CODE',
        at: now,
        displayName: defaultDisplayName(link.email),
        personal: personalProfileFor(link.locale, {
          defaultCurrency: request.defaultCurrency ?? DEVICE_SIGNUP_POLICY.defaultCurrency,
          timezone: request.timezone ?? DEVICE_SIGNUP_POLICY.defaultTimezone,
        }),
        status: outcome.status,
        review: null,
        trialStartsAt: outcome.trialStartsAt,
        auditFor: ({ userId, personalOrganizationId }) => [
          { organizationId: personalOrganizationId, actorType: 'USER', actorId: userId, action: 'organization.created', entityType: 'organization', entityId: personalOrganizationId, metadata: { personal: true, ownerUserId: userId }, requestId },
          {
            organizationId: personalOrganizationId,
            actorType: 'USER',
            actorId: userId,
            action: 'user.signed_up',
            entityType: 'user',
            entityId: userId,
            metadata: { linkId: link.id, locale: link.locale, status: outcome.status, via: 'device-code', ...signupRiskOf(link) },
            requestId,
          },
          ...(acceptance ? [termsAcceptedEvent(personalOrganizationId, userId, acceptance, requestId)] : []),
        ],
        referral,
        ...(acceptance ? { terms: acceptance } : {}),
        consentChange: marketing ? marketingEmailRow(marketing) : null,
      });
      if (!made) return null;
      if (marketing) emitMarketingEmailChanged(signup.serverEvents, marketing);
      // MUT-582's rule: only while the program is on, and a VOID referral (self, colleague) is not one.
      if (signup.partnerProgram.on) created.referred = referral !== null && referral.status !== 'VOID';
      signup.logger.info({ referred: created.referred ?? null }, 'device_signup.created');
      if (outcome.trialStartsAt) signup.trialEvents?.trialStarted(businessTrialStarted());
      return made.user;
    };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/device-sessions/two-factor',
      tags: ['Device sessions'],
      summary: 'Finish a two-step sign-in from a native app (returns a bearer token) (MUT-710)',
      description: 'As POST /v1/sessions/two-factor, for a challenge a device sign-in started; answers what the first step would have: the person and the token.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: TwoFactorFinishRequestSchema } } } },
      responses: {
        201: { description: 'Signed in; the token is shown once', content: { 'application/json': { schema: DeviceSessionSchema } } },
        401: errorResponse('INVALID_CREDENTIALS — the account changed since the first step'),
        403: errorResponse('TWO_FACTOR_CODE_WRONG (details.triesLeft), TWO_FACTOR_TOO_MANY_TRIES or TWO_FACTOR_CHALLENGE_EXPIRED'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address, or the second step is locked for now (Retry-After)'),
      },
    }),
    async (c) => {
      const ip = await ipLimiter.check(`sign-in:${requestClientIp((name) => c.req.header(name), settings)}`, c.get('now')());
      if (!ip.allowed) {
        c.header('Retry-After', String(ip.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
      }
      const { user, token } = await finishTwoFactor(c, signInDeps, c.req.valid('json'), 'device', deviceLifetime());
      const me = await buildMeFor(c, store, user, terms, c.get('now')());
      return c.json({ ...me, token }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/device-sessions/current',
      tags: ['Device sessions'],
      summary: 'Sign out (revokes the device-session token server-side)',
      security: [{ deviceSession: [] }],
      responses: {
        204: { description: 'Signed out' },
        401: errorResponse('No valid device session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
      },
    }),
    async (c) => {
      const { session } = personSession(c);
      // MUT-780 (ADR-351): signing out removes this phone's push token with the session.
      await store.pushDevices.removeForSession(session.id);
      await store.sessions.revoke(session.id, 'signed_out', c.get('now')());
      return c.body(null, 204);
    },
  );

  return app;
}
