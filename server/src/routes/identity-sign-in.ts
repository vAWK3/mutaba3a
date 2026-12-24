import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { setCookie } from 'hono/cookie';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp, sessionCookieName, sessionLifetime } from '../auth/sessions.js';
import type { SignInLockout } from '../auth/sign-in-lockout.js';
import { browserFamilyOf } from '../analytics/sign-in-events.js';
import { beginOrIssue, invalidCredentials, verifyPassword } from '../auth/sign-in.js';
import type { TwoFactorFlow } from '../auth/two-factor-flow.js';
import { normalizeEmail, type PasswordHasher } from '../auth/users.js';
import { ApiError } from '../errors.js';
import { EmailCodeUnavailable, type EmailCodeClient } from '../identity/email-code-client.js';
import { isFreshSignIn, type IdentityClaims, type IdentityVerifier } from '../identity/token.js';
import { draftForCode, PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';
import { personalProfileFor } from '../personal-profile.js';
import { defaultDisplayName } from '../auth/self-service.js';
import { termsAcceptanceOf, termsAcceptedEvent } from '../terms-acceptance.js';
import type { CurrentTerms } from '../legal.js';
import type { RateLimiter } from '../rate-limit.js';
import type { AuditEventInput, IdentityProof, LedgerStore, UserRecord } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, MeSchema } from '../schemas.js';
import { buildMeFor } from './me.js';

/**
 * BAR-38 (ADR-541, ADR-711 d5; epic BAR-37, release R1): Sign in with Barmajiyat Identity, beside the old sign-in.
 * The person signs in to Identity (Firebase Auth); the client sends the ID token here and gets the same MTB3A session
 * every other sign-in makes (a cookie, or a device token for the phone), so nothing downstream changes (open question
 * O3 of the design brief: exchange, not bearer).
 *
 *   POST /v1/auth/identity        token → signed_in (the uid is linked) or needs_link
 *   POST /v1/auth/identity/link   token + the old account's password (or a fresh verified mailbox) → linked and signed in
 *
 * Linking is proof of control, never email alone (ADR-711 d5). Two accounts never merge: a uid belongs to one person and
 * a person has one uid. Different-email pairs are an operator's job (not here). The account's own second step still runs.
 */

export const IDENTITY_SIGN_IN_ENDPOINTS: ReadonlySet<string> = new Set([
  'POST /v1/auth/identity',
  'POST /v1/auth/identity/link',
  'POST /v1/auth/identity/link/code',
  'POST /v1/auth/identity/signup',
  'POST /v1/auth/identity/passkey-ceremony',
]);

export interface IdentitySignInRouteOptions {
  store: LedgerStore;
  passwordHasher: PasswordHasher;
  settings: SessionSettings;
  throttle: SignInLockout;
  ipLimiter: RateLimiter;
  terms: CurrentTerms;
  twoFactor: TwoFactorFlow;
  verifier: IdentityVerifier;
  /** The email-code service: the mailbox proof of a link. Absent = the code door is off (404) and the mailbox proof falls back to a fresh Identity sign-in. */
  emailCode?: EmailCodeClient | null;
  partnerProgram?: PartnerProgramConfig;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ClientSchema = z.enum(['web', 'app']).default('web');
/** BAR-77: a passkey sign-in the portal could not finish, reported so PostHog can count it (the service sees only the ends it handles). */
const CeremonyReportSchema = z
  .discriminatedUnion('outcome', [
    z.object({ outcome: z.literal('cancelled') }).strict(),
    z.object({ outcome: z.literal('failed'), reason: z.enum(['refused', 'network', 'timeout', 'other']) }).strict(),
    z.object({ outcome: z.literal('fallback_used'), reason: z.enum(['related_origins', 'older_passkey']) }).strict(),
  ])
  .openapi('PasskeyCeremonyReport');
const IdTokenSchema = z.string().min(20).max(8192).openapi({ description: 'The Barmajiyat Identity (Firebase Auth) ID token' });
const SignInRequestSchema = z.object({ idToken: IdTokenSchema, client: ClientSchema }).openapi('IdentitySignInRequest');
const LinkRequestSchema = z
  .object({
    idToken: IdTokenSchema,
    client: ClientSchema,
    email: z.string().min(3).max(320).openapi({ description: 'The email of the MTB3A account being connected' }),
    code: z.string().regex(/^\d{6}$/).optional().openapi({ description: 'The six-digit code mailed by POST /v1/auth/identity/link/code: the mailbox proof (needs the same verified address on both sides).' }),
    password: z.string().max(1024).optional().openapi({ description: 'That account’s password. Omit to prove it by the mailbox instead: Identity must have verified the same address in the last 10 minutes and MTB3A must have verified it too.' }),
  })
  .openapi('IdentityLinkRequest');
const CodeRequestSchema = z
  .object({ idToken: IdTokenSchema, client: ClientSchema, email: z.string().min(3).max(320) })
  .openapi('IdentityLinkCodeRequest');
const CodeSentSchema = z.object({ sent: z.literal(true), resendAfterSeconds: z.number().int() }).openapi('IdentityLinkCodeSent');
const SignupRequestSchema = z
  .object({
    idToken: IdTokenSchema,
    client: ClientSchema,
    locale: z.enum(['ar', 'en', 'he']).optional(),
    defaultCurrency: z.string().regex(/^[A-Z]{3}$/),
    timezone: z.string().min(1).max(64),
    acceptedTermsVersion: z.string().optional(),
    partnerCode: z.string().max(64).optional(),
  })
  .openapi('IdentitySignupRequest');
const StateSchema = z
  .object({
    state: z.enum(['signed_in', 'needs_link']),
    email: z.string().nullable().optional().openapi({ description: 'needs_link: the address Identity knows, for the link screens' }),
    emailVerified: z.boolean().optional().openapi({ description: 'needs_link: whether Identity verified that address' }),
    accountExists: z.boolean().optional().openapi({ description: 'needs_link: an MTB3A account has this address. Only disclosed when Identity verified the address; false otherwise' }),
    me: MeSchema.optional().openapi({ description: 'signed_in: the person, as GET /v1/me' }),
    token: z.string().optional().openapi({ description: 'signed_in with client=app: a device session token' }),
  })
  .openapi('IdentitySignInState');

export function identitySignInRoutes(options: IdentitySignInRouteOptions): OpenAPIHono<AppEnv> {
  const { store, settings, terms, verifier } = options;
  const app = new OpenAPIHono<AppEnv>();
  const cookieName = sessionCookieName(settings.secureCookie);
  const cookieOptions = { path: '/', httpOnly: true, secure: settings.secureCookie, sameSite: 'Strict' } as const;
  const signInDeps = { store, passwordHasher: options.passwordHasher, throttle: options.throttle, pepper: settings.pepper, twoFactor: options.twoFactor };

  async function guard(c: Context<AppEnv>, kind: 'web' | 'app'): Promise<void> {
    const ip = requestClientIp((h) => c.req.header(h), settings);
    const decision = await options.ipLimiter.check(`sign-in:${ip}`, c.get('now')());
    if (!decision.allowed) {
      c.header('Retry-After', String(decision.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts from this address', { retryAfterSeconds: decision.retryAfterSeconds });
    }
    if (kind === 'web' && !isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'This request must come from the MTB3A portal itself');
  }

  async function claimsOf(idToken: string): Promise<IdentityClaims> {
    const claims = await verifier.verify(idToken);
    if (!claims) throw new ApiError('UNAUTHENTICATED', 'The Barmajiyat sign-in is not valid or has expired', { reason: 'TOKEN_INVALID' });
    return claims;
  }

  const usable = (user: UserRecord | null): user is UserRecord => user !== null && user.status === 'ACTIVE';
  // ADR-720: an account may have no password anyone holds (made from a Barmajiyat account); the link, not a password, is its way in.

  async function signedIn(c: Context<AppEnv>, kind: 'web' | 'app', user: UserRecord, claims: IdentityClaims) {
    const sessionKind = kind === 'app' ? 'device' : 'cookie';
    const { user: person, token } = await beginOrIssue(c, signInDeps, user, { sessionKind, method: 'identity', ...(claims.authMethod === 'passkey' ? { identityPasskey: true } : {}) }, sessionLifetime(sessionKind, settings));
    if (kind === 'web') setCookie(c, cookieName, token, { ...cookieOptions, maxAge: settings.absoluteHours * 3600 });
    const me = await buildMeFor(c, store, person, terms, c.get('now')());
    return { state: 'signed_in' as const, me, ...(kind === 'app' ? { token } : {}) };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/auth/identity',
      tags: ['Sign in with Barmajiyat'],
      summary: 'Exchange a Barmajiyat Identity token for an MTB3A session (BAR-38)',
      description: 'signed_in when the Identity uid is linked to an account; needs_link otherwise (nothing is created: ADR-711 d5, proof of control). client=web sets the session cookie; client=app returns a device token.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: SignInRequestSchema } } } },
      responses: {
        200: { description: 'Signed in, or the next step', content: { 'application/json': { schema: StateSchema } } },
        401: errorResponse('UNAUTHENTICATED reason TOKEN_INVALID, or INVALID_CREDENTIALS: the linked account can no longer sign in'),
        403: errorResponse('TWO_FACTOR_REQUIRED: finish with POST /v1/sessions/two-factor (web) or /v1/device-sessions/two-factor (app)'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      await guard(c, body.client);
      const claims = await claimsOf(body.idToken);
      const link = await store.barmajiyatIdentities.findByUid(claims.uid);
      if (!link) {
        // The address is shown, and an account's existence disclosed, only to a token whose mailbox Identity verified.
        const verified = claims.emailVerified && claims.email !== null;
        const holder = verified ? await store.users.findByEmail(normalizeEmail(claims.email!)) : null;
        return c.json({ state: 'needs_link' as const, email: verified ? claims.email : null, emailVerified: claims.emailVerified, accountExists: holder !== null }, 200);
      }
      const user = await store.users.getById(link.userId);
      if (!usable(user)) throw invalidCredentials();
      return c.json(await signedIn(c, body.client, user, claims), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/auth/identity/link',
      tags: ['Sign in with Barmajiyat'],
      summary: 'Connect an MTB3A account to a Barmajiyat Identity account (BAR-38)',
      description: 'Proof of control, never email alone (ADR-711 d5): the account’s own password (throttled like sign-in), or, with no password, the same verified mailbox seen by both Identity (signed in within 10 minutes) and MTB3A. A uid belongs to one person and a person has one uid.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: LinkRequestSchema } } } },
      responses: {
        200: { description: 'Linked and signed in', content: { 'application/json': { schema: StateSchema } } },
        401: errorResponse('UNAUTHENTICATED reason TOKEN_INVALID, or INVALID_CREDENTIALS: the proof failed'),
        403: errorResponse('TWO_FACTOR_REQUIRED'),
        409: errorResponse('CONFLICT reason IDENTITY_UID_TAKEN (this Barmajiyat account is another MTB3A account’s) or ACCOUNT_ALREADY_LINKED (this MTB3A account has another Barmajiyat account)'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const now = c.get('now')();
      await guard(c, body.client);
      const claims = await claimsOf(body.idToken);
      const sessionKind = body.client === 'app' ? 'device' : 'cookie';

      let user: UserRecord;
      let proof: IdentityProof;
      if (body.password !== undefined) {
        user = await verifyPassword(c, signInDeps, { email: body.email, password: body.password }, sessionKind);
        proof = 'PASSWORD';
      } else {
        // The mailbox proof: both sides verified the same address, and either the mailed code verifies (the code door)
        // or the person signed in to Identity just now (no email-code service configured).
        const found = await store.users.findByEmail(normalizeEmail(body.email));
        const sameMailbox = found && usable(found) && found.emailVerifiedAt !== null && claims.emailVerified && claims.email !== null && normalizeEmail(claims.email) === found.email;
        if (!sameMailbox) throw invalidCredentials();
        if (options.emailCode) {
          if (!body.code) throw invalidCredentials();
          await checkCode(options.emailCode, claims.uid, body.code);
        } else if (!isFreshSignIn(claims, now)) throw invalidCredentials();
        user = found;
        proof = 'EMAIL';
      }

      const personal = (await store.memberships.listByUser(user.id))[0];
      const audit: AuditEventInput[] = personal
        ? [{ organizationId: personal.organizationId, actorType: 'USER', actorId: user.id, action: 'user.identity_linked', entityType: 'user', entityId: user.id, metadata: { proof }, requestId: c.get('requestId') }]
        : [];
      const linked = await store.barmajiyatIdentities.link({ uid: claims.uid, userId: user.id, proof, at: now, audit });
      if (!linked.linked) {
        throw new ApiError('CONFLICT', linked.reason === 'UID_TAKEN' ? 'This Barmajiyat account is already connected to another MTB3A account' : 'This MTB3A account is already connected to another Barmajiyat account', {
          reason: linked.reason === 'UID_TAKEN' ? 'IDENTITY_UID_TAKEN' : 'ACCOUNT_ALREADY_LINKED',
        });
      }
      return c.json(await signedIn(c, body.client, user, claims), 200);
    },
  );

  /** The mailed code's verdict as an error the client can act on; the service being down is a 503, never a pass. */
  async function checkCode(client: EmailCodeClient, uid: string, code: string): Promise<void> {
    let verdict;
    try {
      verdict = await client.verify(uid, code);
    } catch (e) {
      if (e instanceof EmailCodeUnavailable) throw new ApiError('SERVICE_UNAVAILABLE', 'The code check is not available; try again shortly');
      throw e;
    }
    if (verdict.result === 'OK') return;
    if (verdict.result === 'LOCKED') throw new ApiError('RATE_LIMITED', 'Too many wrong codes; ask for a new one later', { reason: 'CODE_LOCKED' });
    throw new ApiError('UNAUTHENTICATED', 'The code is not right', { reason: verdict.result === 'WRONG' ? 'CODE_WRONG' : verdict.result === 'EXPIRED' ? 'CODE_EXPIRED' : 'CODE_NOT_FOUND', ...(verdict.result === 'WRONG' ? { attemptsLeft: verdict.attemptsLeft } : {}) });
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/auth/identity/link/code',
      tags: ['Sign in with Barmajiyat'],
      summary: 'Mail a six-digit code to the address both sides verified (BAR-38, ADR-711 d5)',
      description: 'The mailbox proof of a link. Needs the email-code service configured (404 otherwise), an Identity token whose verified address is the one given, and an MTB3A account with that address verified. One a minute, five an hour.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: CodeRequestSchema } } } },
      responses: {
        200: { description: 'Sent', content: { 'application/json': { schema: CodeSentSchema } } },
        401: errorResponse('UNAUTHENTICATED reason TOKEN_INVALID, or INVALID_CREDENTIALS: the addresses do not match or are not verified'),
        404: errorResponse('NOT_FOUND: the code door is off'),
        429: errorResponse('RATE_LIMITED reason COOLDOWN or CODE_LIMIT; details.retryAfterSeconds'),
        503: errorResponse('SERVICE_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      await guard(c, body.client);
      const claims = await claimsOf(body.idToken);
      if (!options.emailCode) throw new ApiError('NOT_FOUND', 'Not found');
      const found = await store.users.findByEmail(normalizeEmail(body.email));
      if (!(found && usable(found) && found.emailVerifiedAt !== null && claims.emailVerified && claims.email !== null && normalizeEmail(claims.email) === found.email)) throw invalidCredentials();
      let sent;
      try {
        sent = await options.emailCode.send(claims.uid, found.email, found.locale === 'en' || found.locale === 'he' ? found.locale : 'ar');
      } catch (e) {
        if (e instanceof EmailCodeUnavailable) throw new ApiError('SERVICE_UNAVAILABLE', 'The code could not be sent; try again shortly');
        throw e;
      }
      if (!sent.sent) {
        c.header('Retry-After', String(sent.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'A code was sent a moment ago', { reason: sent.reason === 'COOLDOWN' ? 'COOLDOWN' : 'CODE_LIMIT', retryAfterSeconds: sent.retryAfterSeconds });
      }
      return c.json({ sent: true as const, resendAfterSeconds: sent.resendAfterSeconds }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/auth/identity/signup',
      tags: ['Sign in with Barmajiyat'],
      summary: 'Start an MTB3A account from a Barmajiyat account (BAR-38, ADR-720 d5)',
      description: 'A Barmajiyat account opens any Barmajiyat product; MTB3A makes the person an ordinary ACTIVE account from the address Identity verified (no password anyone holds, the normal trial or Starter, the personal profile) and signs them in. Refused when Identity did not verify the address, when an MTB3A account already has it (link instead) or when the Barmajiyat account is already linked.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: SignupRequestSchema } } } },
      responses: {
        200: { description: 'Created, linked and signed in', content: { 'application/json': { schema: StateSchema } } },
        401: errorResponse('UNAUTHENTICATED reason TOKEN_INVALID or EMAIL_NOT_VERIFIED'),
        403: errorResponse('TWO_FACTOR_REQUIRED (never on a new account), CROSS_SITE_REQUEST'),
        409: errorResponse('CONFLICT reason ACCOUNT_EXISTS (link instead) or ALREADY_LINKED'),
        422: errorResponse('Validation failed'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const now = c.get('now')();
      await guard(c, body.client);
      const claims = await claimsOf(body.idToken);
      if (!claims.emailVerified || claims.email === null) throw new ApiError('UNAUTHENTICATED', 'Barmajiyat has not verified this address', { reason: 'EMAIL_NOT_VERIFIED' });
      if (body.acceptedTermsVersion !== undefined && body.acceptedTermsVersion !== terms.version) throw new ApiError('TERMS_VERSION_STALE', 'The terms changed; read the current version and accept it', { current: terms.version });
      if (await store.barmajiyatIdentities.findByUid(claims.uid)) throw new ApiError('CONFLICT', 'This Barmajiyat account is already connected to an MTB3A account', { reason: 'ALREADY_LINKED' });
      const email = normalizeEmail(claims.email);
      if (await store.users.findByEmail(email)) throw new ApiError('CONFLICT', 'An MTB3A account already has this address; connect it instead', { reason: 'ACCOUNT_EXISTS' });

      const locale = body.locale ?? 'ar';
      // As Sign in with Malafat's new account (MUT-596): an ordinary ACTIVE account whose password is random and held by nobody.
      const passwordHash = await options.passwordHasher.hash(`${claims.uid}.${now.getTime()}.${Math.random()}`);
      const created = await store.users.create({
        email,
        displayName: defaultDisplayName(email),
        passwordHash,
        passwordChosen: false,
        emailVerifiedAt: now,
        locale,
        personal: personalProfileFor(locale, { defaultCurrency: body.defaultCurrency, timezone: body.timezone }),
        at: now,
      });
      if (!store.billing.starterPlan) await store.billing.setTrialStart(created.user.id, now);
      const referral = await draftForCode(store, options.partnerProgram ?? PARTNER_PROGRAM_OFF, settings.pepper, body.partnerCode, created.user.email, now);
      if (referral) await store.partners.record({ ...referral, referredUserId: created.user.id, at: now });
      const personal = (await store.memberships.listByUser(created.user.id))[0];
      if (body.acceptedTermsVersion !== undefined) {
        const acceptance = termsAcceptanceOf(terms, created.user.locale, body.client === 'app' ? 'device' : 'cookie', undefined);
        await store.users.acceptTerms({ ...acceptance, userId: created.user.id, at: now, audit: personal ? [termsAcceptedEvent(personal.organizationId, created.user.id, acceptance, c.get('requestId'))] : [] });
      }
      const audit: AuditEventInput[] = personal
        ? [{ organizationId: personal.organizationId, actorType: 'USER', actorId: created.user.id, action: 'user.identity_linked', entityType: 'user', entityId: created.user.id, metadata: { proof: 'EMAIL', created: true }, requestId: c.get('requestId') }]
        : [];
      const linked = await store.barmajiyatIdentities.link({ uid: claims.uid, userId: created.user.id, proof: 'EMAIL', at: now, audit });
      if (!linked.linked) throw new ApiError('CONFLICT', 'This Barmajiyat account is already connected to an MTB3A account', { reason: 'ALREADY_LINKED' });
      return c.json(await signedIn(c, body.client, created.user, claims), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/auth/identity/passkey-ceremony',
      tags: ['Sign in with Barmajiyat'],
      summary: 'The portal reports a passkey sign-in that did not finish (BAR-77)',
      description: 'Sends passkey_sign_in_cancelled, passkey_sign_in_unfinished or passkey_fallback_used to analytics with a coarse browser family and nothing else: no account, no address, no token. Same-site portal calls only. 204 always, whether or not analytics is on.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: CeremonyReportSchema } } } },
      responses: { 204: { description: 'Noted' }, 403: errorResponse('CROSS_SITE_REQUEST'), 429: errorResponse('RATE_LIMITED') },
    }),
    async (c) => {
      const body = c.req.valid('json');
      await guard(c, 'web');
      const browser_family = browserFamilyOf(c.req.header('user-agent'));
      const events = c.get('serverEventSink');
      try {
        if (body.outcome === 'cancelled') events.emit('passkey_sign_in_cancelled', { browser_family });
        else events.emit(body.outcome === 'failed' ? 'passkey_sign_in_unfinished' : 'passkey_fallback_used', { reason: body.reason, browser_family });
      } catch {
        // Analytics never fails the portal.
      }
      return c.body(null, 204);
    },
  );

  return app;
}
