import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { STEP_UP_WINDOW_MS } from '../auth/webauthn.js';
import { deleteCookie, setCookie } from 'hono/cookie';
import { personSession, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { verifyCurrentPassword } from '../auth/current-password.js';
import { finishTwoFactor, signIn, signInWithCode, signInWithPasskey, warmDummyHash } from '../auth/sign-in.js';
import type { TwoFactorFlow } from '../auth/two-factor-flow.js';
import type { WebauthnConfig } from '../auth/webauthn.js';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import {
  generateDeviceSessionToken,
  generateSessionToken,
  isSamePortalOrigin,
  requestClientIp,
  sessionCookieName,
  sessionDigest,
  sessionLifetime,
  type SignInThrottle,
} from '../auth/sessions.js';
import type { PasswordHasher } from '../auth/users.js';
import { ApiError } from '../errors.js';
import type { CurrentTerms } from '../legal.js';
import { NOOP_REPORTER, type ErrorReporter } from '../observability/reporter.js';
import { agentAuditFor } from '../oauth/audit.js';
import type { RateLimiter } from '../rate-limit.js';
import { StateConflict } from '../repositories/memory.js';
import type { AuditEventInput, LedgerStore, SessionRecord, UserRecord } from '../repositories/ports.js';
import {
  ChangePasswordRequestSchema,
  CodeSignInRequestSchema,
  ErrorEnvelopeSchema,
  PasskeySignInRequestSchema,
  PasswordChangedTokenSchema,
  MalafatSuggestionsChangeSchema,
  MalafatSuggestionsSchema,
  MeSchema,
  SignInRequestSchema,
  TermsAcceptanceRequestSchema,
  TermsStatusSchema,
  TrialPromptChangeSchema,
  TrialPromptSchema,
  UserLocaleChangeSchema,
  BooksCheckWindowChangeSchema,
  TwoFactorFinishRequestSchema,
} from '../schemas.js';
import { resolveTrialPrompt } from '../billing/trial-prompt.js';
import { staleTerms, termsAcceptanceOf, termsAcceptedAudit } from '../terms-acceptance.js';
import { resolveMalafatSuggestions } from '../malafat-suggestions.js';
import { buildMe, passkeysClockOf } from './me.js';
import { ownedProfileCap } from './profiles.js';
import { signInLinkOf } from './account-setup.js';
import type { Mailer } from '../email/ports.js';
import { sendPasswordNotice } from '../email/password-notice.js';
import type { Logger } from '../logger.js';

/**
 * Sign-in, sign-out and the signed-in person (MUT-38, hosted-portal.md §4, §6).
 *
 * Sign-in never reveals whether an email has an account: every refusal is the
 * same 401 INVALID_CREDENTIALS, every attempt runs exactly one argon2 verify
 * (against a dummy hash with the same parameters when there is no user), and
 * lockout keys on the normalised email string whether or not it exists.
 */
export interface SessionRouteOptions {
  store: LedgerStore;
  passwordHasher: PasswordHasher;
  settings: SessionSettings;
  throttle: SignInThrottle;
  ipLimiter: RateLimiter;
  /** MUT-324: the current terms, reported by sign-in's Me and accepted through POST /v1/me/terms-acceptance. */
  terms: CurrentTerms;
  /** MUT-359: mails "your password was changed" after POST /v1/me/password (never changes the answer). */
  mailer: Mailer;
  logger: Logger;
  /** MUT-115: the WebAuthn relying party; null = no passkeys (POST /v1/sessions/passkey answers 404). */
  webauthn?: WebauthnConfig | null;
  /** MUT-434 (D14): a password change that disconnects agents is noted here. Absent = nowhere. */
  reporter?: ErrorReporter;
  /** MUT-710 (ADR-274): the second step every sign-in passes through when the person has it on. */
  twoFactor: TwoFactorFlow;
}

/** Session routes that act on the person rather than an organization: no X-Mutaba3a-Profile. */
export const ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'PATCH /v1/me/malafat-suggestions',
  'PATCH /v1/me/trial-prompt',
  'PATCH /v1/me/locale',
  'PATCH /v1/me/books-check-window',
  'POST /v1/me/terms-acceptance',
  'DELETE /v1/sessions/current',
  'POST /v1/me/password',
]);

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function sessionRoutes(options: SessionRouteOptions): OpenAPIHono<AppEnv> {
  const { store, passwordHasher, settings, throttle, ipLimiter, terms, mailer, logger } = options;
  const webauthn = options.webauthn ?? null;
  const reporter = options.reporter ?? NOOP_REPORTER;
  const app = new OpenAPIHono<AppEnv>();
  const cookieName = sessionCookieName(settings.secureCookie);
  const cookieOptions = { path: '/', httpOnly: true, secure: settings.secureCookie, sameSite: 'Strict' } as const;
  const signInDeps = { store, passwordHasher, throttle, pepper: settings.pepper, twoFactor: options.twoFactor };
  warmDummyHash(passwordHasher);
  const signInLimit = async (c: Context<AppEnv>) => {
    const ip = await ipLimiter.check(`sign-in:${requestClientIp((name) => c.req.header(name), settings)}`, c.get('now')());
    if (!ip.allowed) {
      c.header('Retry-After', String(ip.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
    }
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/sessions',
      tags: ['Sessions'],
      summary: 'Sign in (sets the session cookie)',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: SignInRequestSchema } } } },
      responses: {
        201: { description: 'Signed in; the session cookie is set', content: { 'application/json': { schema: MeSchema } } },
        401: errorResponse('INVALID_CREDENTIALS — the same answer for every refusal'),
        403: errorResponse('CROSS_SITE_REQUEST, ACCOUNT_UNDER_REVIEW — the right password for a self-service account the operator has not approved yet (MUT-367); no session — or TWO_FACTOR_REQUIRED (MUT-710): finish with POST /v1/sessions/two-factor'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      if (!isSamePortalOrigin(c.req, settings)) {
        throw new ApiError('CROSS_SITE_REQUEST', 'Sign in from the MTB3A portal itself');
      }
      const now = c.get('now')();
      const ip = await ipLimiter.check(`sign-in:${requestClientIp((name) => c.req.header(name), settings)}`, now);
      if (!ip.allowed) {
        c.header('Retry-After', String(ip.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
      }

      const { email, password } = c.req.valid('json');
      const { user, token } = await signIn(
        c,
        signInDeps,
        { email, password },
        'cookie',
        sessionLifetime('cookie', settings),
      );
      setCookie(c, cookieName, token, { ...cookieOptions, maxAge: settings.absoluteHours * 3600 });
      return c.json(await buildMe(store, user, terms, c.get('now')(), c.get('billingGate'), passkeysClockOf(c), ownedProfileCap(c), c.get('accountantAccess'), c.get('accountantPlan'), c.get('twoFactorIssuingGate'), c.get('invoicingForAll'), c.get('soloTrialOfferSince'), c.get('receiptAi'), c.get('partnerProgram'), c.get('ownerInvites'), c.get('payroll'), c.get('booksCheck'), c.get('moments'), c.get('invoiceInbox')), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/sessions/passkey',
      tags: ['Sessions'],
      summary: 'Sign in with a passkey (sets the session cookie) (MUT-115)',
      description:
        'Send the `challengeId` from POST /v1/passkey-challenges and the platform\'s assertion (WebAuthn JSON). The same same-origin check, IP budget, throttle and lockout as the password sign-in: a failed assertion counts toward the account\'s lockout, and every refusal is the same 401.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: PasskeySignInRequestSchema } } } },
      responses: {
        201: { description: 'Signed in; the session cookie is set', content: { 'application/json': { schema: MeSchema } } },
        401: errorResponse('INVALID_CREDENTIALS — the same answer for every refusal'),
        403: errorResponse('CROSS_SITE_REQUEST, ACCOUNT_UNDER_REVIEW or TWO_FACTOR_REQUIRED (as the password sign-in)'),
        404: errorResponse('NOT_FOUND — passkeys are not configured on this server'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      if (!webauthn) throw new ApiError('NOT_FOUND', 'Passkeys are not available on this server');
      if (!isSamePortalOrigin(c.req, settings)) {
        throw new ApiError('CROSS_SITE_REQUEST', 'Sign in from the MTB3A portal itself');
      }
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
        'cookie',
        sessionLifetime('cookie', settings),
      );
      setCookie(c, cookieName, token, { ...cookieOptions, maxAge: settings.absoluteHours * 3600 });
      return c.json(await buildMe(store, user, terms, c.get('now')(), c.get('billingGate'), passkeysClockOf(c), ownedProfileCap(c), c.get('accountantAccess'), c.get('accountantPlan'), c.get('twoFactorIssuingGate'), c.get('invoicingForAll'), c.get('soloTrialOfferSince'), c.get('receiptAi'), c.get('partnerProgram'), c.get('ownerInvites'), c.get('payroll'), c.get('booksCheck'), c.get('moments'), c.get('invoiceInbox')), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/sessions/code',
      tags: ['Sessions'],
      summary: 'Sign in with an emailed code (sets the session cookie) (MUT-618)',
      description:
        'Send the address and the 6-digit code from POST /v1/sign-in-codes. The same same-origin check, IP budget, throttle and lockout as the password sign-in: a wrong code counts toward the address\'s lockout. The session is not step-up stamped and can\'t change the password or close the account without it.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: CodeSignInRequestSchema } } } },
      responses: {
        201: { description: 'Signed in; the session cookie is set', content: { 'application/json': { schema: MeSchema } } },
        401: errorResponse('SIGN_IN_CODE_WRONG (details.triesLeft), SIGN_IN_CODE_EXPIRED, SIGN_IN_CODE_TOO_MANY_TRIES — the same for every address — or INVALID_CREDENTIALS'),
        403: errorResponse('CROSS_SITE_REQUEST, ACCOUNT_UNDER_REVIEW or TWO_FACTOR_REQUIRED (as the password sign-in), or TWO_FACTOR_USE_PASSWORD — the second step is a code by email, so sign in with the password (MUT-710 D6)'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address, or the email is locked out for now'),
      },
    }),
    async (c) => {
      if (!isSamePortalOrigin(c.req, settings)) {
        throw new ApiError('CROSS_SITE_REQUEST', 'Sign in from the MTB3A portal itself');
      }
      const now = c.get('now')();
      const ip = await ipLimiter.check(`sign-in:${requestClientIp((name) => c.req.header(name), settings)}`, now);
      if (!ip.allowed) {
        c.header('Retry-After', String(ip.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
      }
      const { email, code } = c.req.valid('json');
      const { user, token } = await signInWithCode(c, signInDeps, { email, code }, 'cookie', sessionLifetime('cookie', settings));
      setCookie(c, cookieName, token, { ...cookieOptions, maxAge: settings.absoluteHours * 3600 });
      return c.json(await buildMe(store, user, terms, c.get('now')(), c.get('billingGate'), passkeysClockOf(c), ownedProfileCap(c), c.get('accountantAccess'), c.get('accountantPlan'), c.get('twoFactorIssuingGate'), c.get('invoicingForAll'), c.get('soloTrialOfferSince'), c.get('receiptAi'), c.get('partnerProgram'), c.get('ownerInvites'), c.get('payroll'), c.get('booksCheck'), c.get('moments'), c.get('invoiceInbox')), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/sessions/two-factor',
      tags: ['Sessions'],
      summary: 'Finish a two-step sign-in (sets the session cookie) (MUT-710)',
      description:
        'After a sign-in answered 403 TWO_FACTOR_REQUIRED: send its `challengeToken` with the 6-digit code (authenticator app or email), or one recovery code instead. The challenge works once, for 10 minutes and 5 tries; 5 wrong second steps in 15 minutes lock the second step for 15 minutes (429). Answers what the first step would have: the signed-in person, and the cookie.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: TwoFactorFinishRequestSchema } } } },
      responses: {
        201: { description: 'Signed in; the session cookie is set', content: { 'application/json': { schema: MeSchema } } },
        401: errorResponse('INVALID_CREDENTIALS — the account changed since the first step (disabled, closed)'),
        403: errorResponse('CROSS_SITE_REQUEST, TWO_FACTOR_CODE_WRONG (details.triesLeft), TWO_FACTOR_TOO_MANY_TRIES or TWO_FACTOR_CHALLENGE_EXPIRED'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address, or the second step is locked for now (Retry-After)'),
      },
    }),
    async (c) => {
      if (!isSamePortalOrigin(c.req, settings)) {
        throw new ApiError('CROSS_SITE_REQUEST', 'Sign in from the MTB3A portal itself');
      }
      await signInLimit(c);
      const { user, token } = await finishTwoFactor(c, signInDeps, c.req.valid('json'), 'cookie', sessionLifetime('cookie', settings));
      setCookie(c, cookieName, token, { ...cookieOptions, maxAge: settings.absoluteHours * 3600 });
      return c.json(await buildMe(store, user, terms, c.get('now')(), c.get('billingGate'), passkeysClockOf(c), ownedProfileCap(c), c.get('accountantAccess'), c.get('accountantPlan'), c.get('twoFactorIssuingGate'), c.get('invoicingForAll'), c.get('soloTrialOfferSince'), c.get('receiptAi'), c.get('partnerProgram'), c.get('ownerInvites'), c.get('payroll'), c.get('booksCheck'), c.get('moments'), c.get('invoiceInbox')), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/sessions/current',
      tags: ['Sessions'],
      summary: 'Sign out (revokes the session server-side and clears the cookie)',
      security: [{ session: [] }],
      responses: {
        204: { description: 'Signed out' },
        401: errorResponse('No valid session'),
        403: errorResponse('CROSS_SITE_REQUEST or PRINCIPAL_NOT_ACCEPTED'),
      },
    }),
    async (c) => {
      await store.sessions.revoke(personSession(c).session.id, 'signed_out', c.get('now')());
      deleteCookie(c, cookieName, cookieOptions);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/me/malafat-suggestions',
      tags: ['Sessions'],
      summary: "The person's Malafat suggestion preferences (MUT-191)",
      description:
        '`off` replaces the switch; `dismiss` adds moments to what is stored (never removes one), so two devices never undo each other. Idempotent by construction, so no Idempotency-Key. Writes no audit row: a preference is not an event a firm sees.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: MalafatSuggestionsChangeSchema } } } },
      responses: {
        200: { description: 'The preferences now stored', content: { 'application/json': { schema: MalafatSuggestionsSchema } } },
        422: errorResponse('Invalid body'),
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const change = { ...(body.off === undefined ? {} : { off: body.off }), ...(body.dismiss === undefined ? {} : { dismiss: body.dismiss }) };
      const user = await store.users.updateMalafatSuggestions(c.get('identity').user.id, change, c.get('now')());
      return c.json(resolveMalafatSuggestions(user?.malafatSuggestions ?? null), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/me/trial-prompt',
      tags: ['Sessions'],
      summary: "The person's answers to the free trial's card prompt (MUT-418)",
      description:
        '`welcome-accepted` / `welcome-skipped` answer the first-run "Your free trial has started" step; the first answer wins, so ' +
        'two devices never undo each other. `banner-snoozed` hides the Home trial banner for 3 days from now (server clock). Idempotent ' +
        'by construction, so no Idempotency-Key. Writes no audit row: a preference is not an event a firm sees.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: TrialPromptChangeSchema } } } },
      responses: {
        200: { description: 'The answers now stored', content: { 'application/json': { schema: TrialPromptSchema } } },
        422: errorResponse('Invalid body'),
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
      },
    }),
    async (c) => {
      const { action } = c.req.valid('json');
      const user = await store.users.updateTrialPrompt(c.get('identity').user.id, action, c.get('now')());
      return c.json(resolveTrialPrompt(user?.trialPrompt ?? null), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/me/locale',
      tags: ['Sessions'],
      summary: "Set the person's language (MUT-684, D18)",
      description:
        'The language a signed-in pick on the portal or the phone keeps on the account, so mails and pushes follow it. `en`, `ar` or `he`. ' +
        'Idempotent by construction, so no Idempotency-Key. Writes no audit row: a preference is not an event a firm sees. Mail is English for `he` until Hebrew mail ships (MUT-685).',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: UserLocaleChangeSchema } } } },
      responses: {
        200: { description: 'The language now stored', content: { 'application/json': { schema: UserLocaleChangeSchema } } },
        422: errorResponse('Invalid body'),
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
      },
    }),
    async (c) => {
      const { locale } = c.req.valid('json');
      const user = await store.users.setLocale(c.get('identity').user.id, locale, c.get('now')());
      return c.json({ locale: user?.locale ?? locale }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/me/books-check-window',
      tags: ['Sessions'],
      summary: "Remember the person's Books check period (MUT-1654, D11)",
      description:
        'MONTH, M3 or M12: the period the Books check shows when `GET /v1/books-check/latest` is asked with no `window`. Per person, so every device and every profile (an accountant\'s client books too) opens on it. ' +
        'Idempotent by construction, so no Idempotency-Key. Writes no audit row: a preference is not an event a firm sees. Home\'s count and the reminder always read M3. Since 1.373.0-mut1654.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: BooksCheckWindowChangeSchema } } } },
      responses: {
        200: { description: 'The period now stored', content: { 'application/json': { schema: BooksCheckWindowChangeSchema } } },
        422: errorResponse('Invalid body'),
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
      },
    }),
    async (c) => {
      const { window } = c.req.valid('json');
      const user = await store.users.setBooksCheckWindow(c.get('identity').user.id, window, c.get('now')());
      return c.json({ window: user?.booksCheckWindow ?? window }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/terms-acceptance',
      tags: ['Sessions'],
      summary: 'Accept the current terms of service (MUT-324)',
      description:
        'Records that the signed-in person accepted `version`, read in `locale`, from the portal or the phone, with the optional `clientRelease` that showed it (MUT-354, stored as sent). Idempotent per version: accepting again changes nothing and writes no second audit row. The person accepts for themselves and, as owner, for their own profiles, so `user.terms_accepted` is audited on each profile they own.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: TermsAcceptanceRequestSchema } } } },
      responses: {
        200: { description: 'The terms status after accepting', content: { 'application/json': { schema: TermsStatusSchema } } },
        409: errorResponse('TERMS_VERSION_STALE — `version` is not the current terms; details.current names it'),
        422: errorResponse('Invalid body'),
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
      },
    }),
    async (c) => {
      const { version, locale, clientRelease } = c.req.valid('json');
      if (version !== terms.version) throw staleTerms(terms);
      const { user, session } = personSession(c);
      const acceptance = termsAcceptanceOf(terms, locale, session.kind, clientRelease);
      const audit = await termsAcceptedAudit(store, user, acceptance, c.get('requestId'));
      await store.users.acceptTerms({ userId: user.id, ...acceptance, at: c.get('now')(), audit });
      // The version is the current one, so the person's latest now covers it (D10): no need to read it back
      return c.json({ version: terms.version, accepted: true }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/password',
      tags: ['Sessions'],
      summary: 'Change your own password (MUT-237)',
      description:
        'Revokes every other session, web and device. This session stays signed in under a new token (MUT-262), so a leaked copy of the old one stops working too: ' +
        'a cookie session always gets a new cookie (204, Set-Cookie, never past the old absolute deadline); a device session always gets a new token, in a 200 body (MUT-832: ' +
        '`rotateToken` is no longer needed and is ignored; phone builds below the minimum-build floor are told to update). A wrong current password counts toward the same lockout a wrong sign-in attempt would.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: ChangePasswordRequestSchema } } } },
      responses: {
        200: {
          description: 'Password changed; a device session continues under this token',
          content: { 'application/json': { schema: PasswordChangedTokenSchema } },
        },
        204: { description: 'Password changed; a cookie session continues under the new cookie set here' },
        // Not 401: the session is still valid, and a 401 here would trip the portal's generic session-expired handler.
        403: errorResponse(
          'CURRENT_PASSWORD_WRONG (the current password is wrong, the account is locked, or another change landed first), RECENT_SIGN_IN_REQUIRED (a first password, MUT-596, needs a sign-in under 10 minutes old), CROSS_SITE_REQUEST or PRINCIPAL_NOT_ACCEPTED',
        ),
        422: errorResponse('Validation failed (the new password is 12 to 128 characters; the current one at most 1024)'),
      },
    }),
    async (c) => {
      // No same-origin check here: authenticate() already enforces it for the cookie branch (middleware.ts:172),
      // and a device bearer token has no comparable CSRF signal to check (same reasoning as GET /v1/me below).
      const { user, session } = personSession(c);
      const { currentPassword, newPassword } = c.req.valid('json');
      // MUT-333: the same check closing an account makes (auth/current-password.ts).
      // MUT-596: an account Sign in with Malafat created has only a random password nobody knows; the signed-in person
      // sets their first own one without it, but only on a recent sign-in (the passkey rule, STEP_UP_WINDOW_MS), so a
      // lifted session can't add a lasting credential. Everyone else proves the current one.
      const firstPassword = !user.passwordChosen && user.passwordHash !== null;
      if (firstPassword && c.get('now')().getTime() - session.credentialsVerifiedAt.getTime() > STEP_UP_WINDOW_MS) {
        throw new ApiError('RECENT_SIGN_IN_REQUIRED', 'Sign in with Malafat again to set your first password', { windowMinutes: STEP_UP_WINDOW_MS / 60_000 });
      }
      const verifiedPasswordHash = firstPassword
        ? user.passwordHash!
        : await verifyCurrentPassword({ store, passwordHasher, throttle }, user, currentPassword ?? '', c.get('now')(), c.get('requestId'));
      // Hash before the transaction, same reasoning as redeem (account-setup.ts): the slow part never runs inside the lock.
      const passwordHash = await passwordHasher.hash(newPassword);
      const at = c.get('now')();
      // MUT-262 (D1), MUT-832: every session rotates; a device build reads the 200 (the floor excludes builds that can't).
      const rotated = rotatedToken(session);
      const audit = await changePasswordAudit(store, c.get('requestId'), user, rotated !== null);
      // MUT-434 (D11): the change disconnects every agent in its transaction; audited, and noted in Sentry (D14).
      const agentGrantAudit = await agentAuditFor(store)({ userId: user.id, action: 'user.agent_disconnected', metadata: { reason: 'password_changed' }, actor: { actorType: 'USER', actorId: user.id }, requestId: c.get('requestId') });
      const liveAgents = (await store.oauth.listLiveGrants(user.id, at)).length;
      try {
        const rotation = rotated ? { rotation: { tokenDigest: sessionDigest(settings.pepper, rotated), idleMs: sessionLifetime(session.kind, settings).idleMs } } : {};
        await store.users.changePassword({ userId: user.id, passwordHash, verifiedPasswordHash, exceptSessionId: session.id, ...rotation, at, audit, agentGrantAudit });
        if (liveAgents > 0) reporter.captureMessage('info', 'OAuth grants revoked', { reason: 'password_changed', count: String(liveAgents) });
      } catch (err) {
        // Another change (or an operator lock) committed while this one was hashing: the password just verified no longer
        // works, and this session was signed out by it. Not a failed attempt, so no lockout count (MUT-238 review).
        if (err instanceof StateConflict) throw new ApiError('CURRENT_PASSWORD_WRONG', 'Current password is wrong');
        throw err;
      }
      // MUT-359 (A5): after the commit, and never able to change this answer.
      await sendPasswordNotice(mailer, logger, user, { first: false, signInLink: signInLinkOf(settings, c.req.url), requestId: c.get('requestId') });
      options.twoFactor.log(c, 'password.changed', user.id, { sessionKind: session.kind });
      if (!rotated) return c.body(null, 204);
      if (session.kind === 'device') return c.json({ token: rotated }, 200);
      // D4: the cookie lives as long as the session can, never past the deadline sign-in set.
      const maxAge = Math.max(0, Math.floor((session.absoluteExpiresAt.getTime() - at.getTime()) / 1000));
      setCookie(c, cookieName, rotated, { ...cookieOptions, maxAge });
      return c.body(null, 204);
    },
  );

  return app;

  function rotatedToken(session: SessionRecord): string {
    return session.kind === 'device' ? generateDeviceSessionToken() : generateSessionToken();
  }

  async function changePasswordAudit(ledger: LedgerStore, requestId: string | null, person: UserRecord, tokenRotated: boolean): Promise<AuditEventInput[]> {
    return (await ledger.memberships.listByUser(person.id)).map((m) => ({
      organizationId: m.organizationId,
      actorType: 'USER',
      actorId: person.id,
      action: 'user.password_changed',
      entityType: 'user',
      entityId: person.id,
      requestId,
      metadata: { tokenRotated },
    }));
  }
}
