import { createHmac } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { setCookie } from 'hono/cookie';
import type { AuthEventKind } from '../observability/auth-log.js';
import { BARMAJIYAT_CONFIRM_ENDPOINT, BARMAJIYAT_CONFIRM_WINDOW_MS } from '../auth/barmajiyat-confirm.js';
import { BARMAJIYAT_LINK_ENDPOINT } from '../auth/barmajiyat-door.js';
import { verifyCurrentPassword } from '../auth/current-password.js';
import { personSession, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp, sessionCookieName, sessionLifetime } from '../auth/sessions.js';
import type { SignInLockout } from '../auth/sign-in-lockout.js';
import { passkeyReportFrom } from '../analytics/sign-in-events.js';
import { beginOrIssue, identityLinkConflict, identityLinkedAudit, invalidCredentials, isLinkRefusalLogged, linkOutcomeOf, underReview, verifyPassword } from '../auth/sign-in.js';
import type { TwoFactorFlow } from '../auth/two-factor-flow.js';
import { normalizeEmail, type PasswordHasher } from '../auth/users.js';
import { ApiError } from '../errors.js';
import { EmailCodeUnavailable, type EmailCodeClient } from '../identity/email-code-client.js';
import { assertNewAccount, checkedClaims, startAccount, tokenStale, unusableAccount, verifiedEmailOf, type AccountStartSettings } from '../identity/start-account.js';
import { FRESH_SIGN_IN_MS, isSignInWithin, LINK_SIGN_IN_MS, type IdentityClaims, type IdentityVerifier } from '../identity/token.js';
import type { Logger } from '../logger.js';
import type { SecurityAlerts } from '../security/attack-alerts.js';
import type { PartnerProgramConfig } from '../partners/program.js';
import { announcePendingSignup } from '../email/under-review.js';
import { termsAcceptanceOf } from '../terms-acceptance.js';
import type { CurrentTerms } from '../legal.js';
import type { RateLimiter } from '../rate-limit.js';
import { StateConflict } from '../repositories/memory.js';
import type { LedgerStore, PendingIdentityLink, UserRecord } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, MeSchema } from '../schemas.js';
import { buildMeFor } from './me.js';
import { emailNotAccepted, signupClosed } from './self-service.js';

/**
 * BAR-38 (ADR-541, ADR-711 d5; epic BAR-37, release R1): Sign in with Barmajiyat Identity, beside the old sign-in.
 * The person signs in to Identity (Firebase Auth); the client sends the ID token here and gets the same MTB3A session
 * every other sign-in makes (a cookie, or a device token for the phone), so nothing downstream changes (open question
 * O3 of the design brief: exchange, not bearer).
 *
 *   POST /v1/auth/identity        token → signed_in (the uid is linked) or needs_link
 *   POST /v1/auth/identity/link   token + the old account's password (or a fresh verified mailbox) → linked and signed in
 *   POST /v1/me/barmajiyat-link   token + an open session, plus its own proof → THIS account is linked (BARMAJIYAT_REQUIRED's screen)
 *   POST /v1/sessions/current/confirm   token of the connected account → this session counts as confirmed for 10 minutes (MUT-2586)
 *
 * Linking is proof of control, never email alone (ADR-711 d5). Two accounts never merge: a uid belongs to one person and
 * a person has one uid. The account's own second step still runs.
 *
 * MUT-1753 (ADR-782): the proof, the second step, the connection and the session are one attempt: with two-step on
 * nothing is written until the step passes. The Barmajiyat sign-in must be recent, starting an account follows
 * POST /v1/signups, an operator is connected only by the operator script, and every refusal is in the authentication
 * log (never the address, the token or the Barmajiyat id).
 */
/** MUT-1753 (AC11): tries to connect per Barmajiyat account, on top of the sign-in limits. */
export const IDENTITY_LINK_TRIES_PER_HOUR = 10;

export const IDENTITY_SIGN_IN_ENDPOINTS: ReadonlySet<string> = new Set([
  'POST /v1/auth/identity',
  'POST /v1/auth/identity/link',
  'POST /v1/auth/identity/link/code',
  'POST /v1/auth/identity/signup',
  'POST /v1/auth/identity/passkey-ceremony',
  BARMAJIYAT_LINK_ENDPOINT,
  BARMAJIYAT_CONFIRM_ENDPOINT,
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
  /** MUT-1753: `IDENTITY_LINK_TRIES_PER_HOUR`, keyed by a digest of the Barmajiyat id. */
  linkLimiter: RateLimiter;
  logger: Logger;
  signup: AccountStartSettings;
  /** Tells the person about a link made from their open session. */
  ownLinkAlerts: Pick<SecurityAlerts, 'identityLinked'>;
}

/** The password proves whose MTB3A account it is, not whose Barmajiyat account came back: the person says that address is theirs. */
const isConfirmed = (said: string | undefined, address: string | null): boolean => said !== undefined && address !== null && normalizeEmail(said) === normalizeEmail(address);
const confirmAddress = (address: string | null): ApiError =>
  new ApiError('RECENT_SIGN_IN_REQUIRED', 'Confirm the Barmajiyat address, then enter this account’s password to connect it', { reason: 'PASSWORD_NEEDED', ...(address ? { barmajiyatEmail: address } : {}) });

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ClientSchema = z.enum(['web', 'app']).default('web');
// Optional, not defaulted: the generated web type would call a defaulted field required.
const ReportClientSchema = z.enum(['web', 'app']).optional();
/** BAR-77: a passkey sign-in the portal or the phone (BAR-55, `client: app`) could not finish, reported so PostHog can count it (the service sees only the ends it handles). */
const CeremonyReportSchema = z
  .discriminatedUnion('outcome', [
    z.object({ outcome: z.literal('cancelled'), client: ReportClientSchema }).strict(),
    z.object({ outcome: z.literal('failed'), reason: z.enum(['refused', 'network', 'timeout', 'other']), client: ReportClientSchema }).strict(),
    z.object({ outcome: z.literal('fallback_used'), reason: z.enum(['related_origins', 'older_passkey']), client: ReportClientSchema }).strict(),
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
    password: z.string().max(1024).optional().openapi({ description: 'That account’s password. Omit to prove it by the mailbox instead: Identity must have verified the same address and MTB3A must have verified it too.' }),
    barmajiyatEmail: z.string().min(3).max(320).optional().openapi({ description: 'Sent with `password`: the Barmajiyat address (`email` of needs_link) the person was shown and said is theirs. Another one than the token’s connects nothing, and the password is not checked. `client: web` needs it, and an address Barmajiyat verified (401 EMAIL_NOT_VERIFIED), and absent answers 401 TOKEN_STALE; from `client: app` absent is still accepted, for phones that don’t send it yet. Additive since 1.662.0-bar55.' }),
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
const OwnLinkRequestSchema = z
  .object({
    idToken: IdTokenSchema,
    password: z.string().min(1).max(1024).optional().openapi({ description: 'This MTB3A account’s password. Needed unless Barmajiyat verified the same address this account verified; 403 RECENT_SIGN_IN_REQUIRED asks for it.' }),
    barmajiyatEmail: z.string().min(3).max(320).optional().openapi({ description: 'Sent with `password`: the Barmajiyat address the person was shown and said is theirs (`details.barmajiyatEmail` of the 403). On a shared computer somebody else may still be signed in at Barmajiyat, so a password for an address nobody confirmed, or another one than the token’s, connects nothing and is not checked.' }),
  })
  .strict()
  .openapi('BarmajiyatLinkRequest');
const ConfirmRequestSchema = z.object({ idToken: IdTokenSchema }).strict().openapi('BarmajiyatConfirmRequest');
const ConfirmedSchema = z.object({ confirmedUntil: z.string().datetime() }).openapi('BarmajiyatConfirmed');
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
  const { store, settings, terms, verifier, signup } = options;
  const app = new OpenAPIHono<AppEnv>();
  const cookieName = sessionCookieName(settings.secureCookie);
  const cookieOptions = { path: '/', httpOnly: true, secure: settings.secureCookie, sameSite: 'Strict' } as const;
  const signInDeps = { store, passwordHasher: options.passwordHasher, throttle: options.throttle, pepper: settings.pepper, twoFactor: options.twoFactor };

  async function guard(c: Context<AppEnv>, kind: 'web' | 'app', bucket = 'sign-in'): Promise<void> {
    const ip = requestClientIp((h) => c.req.header(h), settings);
    const decision = await options.ipLimiter.check(`${bucket}:${ip}`, c.get('now')());
    if (!decision.allowed) {
      c.header('Retry-After', String(decision.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts from this address', { retryAfterSeconds: decision.retryAfterSeconds });
    }
    if (kind === 'web' && !isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'This request must come from the MTB3A portal itself');
  }

  // The switch answers before the body is validated, as POST /v1/signups does.
  app.use('/v1/auth/identity/signup', async (c, next) => {
    if (!signup.enabled) {
      options.twoFactor.log(c, 'identity.signup_refused', null, { method: 'identity', outcome: 'signup_closed' });
      throw signupClosed();
    }
    await next();
  });

  const claimsOf = (idToken: string, now: Date, within: number) => checkedClaims(verifier, idToken, now, within);

  /** What is known of a refused attempt: who it was about, and the reason when the answer doesn't say it. */
  interface Attempt { userId?: string; email?: string; refused?: string }

  /** AC12: a refusal of `run` is one line in the authentication log. Asking for the second step is not a refusal. */
  async function logged<T>(c: Context<AppEnv>, kind: AuthEventKind, client: 'web' | 'app', run: (attempt: Attempt) => Promise<T>): Promise<T> {
    const attempt: Attempt = {};
    try {
      return await run(attempt);
    } catch (e) {
      // A conflict found while writing is logged where it is found (auth/sign-in.ts issueSession).
      if (e instanceof ApiError && e.code !== 'TWO_FACTOR_REQUIRED' && !isLinkRefusalLogged(e)) {
        const userId = attempt.userId ?? (attempt.email ? (await store.users.findByEmail(normalizeEmail(attempt.email)))?.id : undefined) ?? null;
        options.twoFactor.log(c, kind, userId, { method: 'identity', sessionKind: client === 'app' ? 'device' : 'cookie', outcome: attempt.refused ?? linkOutcomeOf(e) });
      }
      throw e;
    }
  }

  // ADR-720: an account may have no password anyone holds (made from a Barmajiyat account); the link, not a password, is its way in.
  /** As `unusableAccount`, and an operator is connected by the operator script only (AC8). All read as a wrong password; the log says which. */
  function assertConnectable(user: UserRecord, now: Date, attempt: Attempt): void {
    const reason = unusableAccount(user, now) ?? (user.operatorAt !== null ? 'operator' : null);
    if (!reason) return;
    attempt.userId = user.id;
    attempt.refused = reason;
    throw invalidCredentials();
  }

  async function signedIn(c: Context<AppEnv>, kind: 'web' | 'app', user: UserRecord, claims: IdentityClaims, link?: PendingIdentityLink) {
    const sessionKind = kind === 'app' ? 'device' : 'cookie';
    const { user: person, token } = await beginOrIssue(c, signInDeps, user, { sessionKind, method: 'identity', ...(claims.authMethod === 'passkey' ? { identityPasskey: true } : {}) }, sessionLifetime(sessionKind, settings), undefined, link);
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
        401: errorResponse('UNAUTHENTICATED reason TOKEN_INVALID or TOKEN_STALE (the Barmajiyat sign-in is over 10 minutes old), or INVALID_CREDENTIALS: the linked account can no longer sign in'),
        403: errorResponse('TWO_FACTOR_REQUIRED: finish with POST /v1/sessions/two-factor (web) or /v1/device-sessions/two-factor (app). ACCOUNT_UNDER_REVIEW'),
        429: errorResponse('RATE_LIMITED'),
        503: errorResponse('SERVICE_UNAVAILABLE: the token could not be checked; try again'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      return logged(c, 'sign_in.failed', body.client, async (attempt) => {
        const now = c.get('now')();
        await guard(c, body.client);
        const claims = await claimsOf(body.idToken, now, FRESH_SIGN_IN_MS);
        const link = await store.barmajiyatIdentities.findByUid(claims.uid);
        if (!link) {
          // The address is shown, and an account's existence disclosed, only to a token whose mailbox Identity verified.
          const verified = claims.emailVerified && claims.email !== null;
          const holder = verified ? await store.users.findByEmail(normalizeEmail(claims.email!)) : null;
          return c.json({ state: 'needs_link' as const, email: verified ? claims.email : null, emailVerified: claims.emailVerified, accountExists: holder !== null }, 200);
        }
        attempt.userId = link.userId;
        const user = await store.users.getById(link.userId);
        const reason = user ? unusableAccount(user, now) : 'account_gone';
        if (!user || reason) {
          attempt.refused = reason ?? 'account_gone';
          throw invalidCredentials();
        }
        if (user.status === 'PENDING_REVIEW') throw underReview();
        await noteAddress(claims);
        return c.json(await signedIn(c, body.client, user, claims), 200);
      });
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
        401: errorResponse('UNAUTHENTICATED reason TOKEN_INVALID or TOKEN_STALE (the Barmajiyat sign-in is over 30 minutes old, or `client: web` sent a password without `barmajiyatEmail`) or EMAIL_NOT_VERIFIED (`client: web`), or INVALID_CREDENTIALS: the proof failed, or this account cannot be connected here'),
        403: errorResponse('RECENT_SIGN_IN_REQUIRED reason PASSWORD_NEEDED: `barmajiyatEmail` is not the token’s address (details.barmajiyatEmail). TWO_FACTOR_REQUIRED: nothing is connected until the second step passes; finishing it may answer the 409 below. ACCOUNT_UNDER_REVIEW'),
        409: errorResponse('CONFLICT reason IDENTITY_UID_TAKEN (this Barmajiyat account is another MTB3A account’s) or ACCOUNT_ALREADY_LINKED (this MTB3A account has another Barmajiyat account)'),
        429: errorResponse('RATE_LIMITED: also after 10 tries an hour with one Barmajiyat account'),
        503: errorResponse('SERVICE_UNAVAILABLE: the token or the code could not be checked; try again'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      return logged(c, 'identity.link_refused', body.client, async (attempt) => {
        const now = c.get('now')();
        attempt.email = body.email;
        await guard(c, body.client);
        const claims = await claimsOf(body.idToken, now, LINK_SIGN_IN_MS);
        await linkBudget(c, claims.uid, now);

        let user: UserRecord;
        if (body.password !== undefined) {
          if (body.client === 'web') {
            // Only a portal tab from before this release sends none. It reads this as "This sign-in has expired. Start again.", and starting again loads the new one.
            if (body.barmajiyatEmail === undefined) throw tokenStale();
            const address = verifiedEmailOf(claims);
            if (!isConfirmed(body.barmajiyatEmail, address)) throw confirmAddress(address);
          } else if (body.barmajiyatEmail === undefined) options.logger.info({ event: 'identity_link_address_not_sent', client: body.client, requestId: c.get('requestId') }, 'a Barmajiyat link came without the confirmed address');
          else if (!isConfirmed(body.barmajiyatEmail, claims.email)) throw confirmAddress(claims.emailVerified ? claims.email : null);
          user = await verifyPassword(c, signInDeps, { email: body.email, password: body.password }, body.client === 'app' ? 'device' : 'cookie');
          assertConnectable(user, now, attempt);
        } else {
          // The mailbox proof: both sides verified the same address, and either the mailed code verifies (the code door)
          // or the person signed in to Identity just now (no email-code service configured).
          user = await sameMailbox(claims, body.email, now, attempt);
          if (options.emailCode) {
            if (!body.code) throw invalidCredentials();
            await checkCode(options.emailCode, claims.uid, body.code);
          } else if (!isSignInWithin(claims, now, FRESH_SIGN_IN_MS)) throw tokenStale();
          if (user.status === 'PENDING_REVIEW') throw underReview();
        }
        attempt.userId = user.id;

        // Asked before the second step, so a person isn't sent to it for nothing; the write asks again (AC2).
        const byUid = await store.barmajiyatIdentities.findByUid(claims.uid);
        if (byUid && byUid.userId !== user.id) throw identityLinkConflict('UID_TAKEN');
        if (!byUid && (await store.barmajiyatIdentities.findByUser(user.id))) throw identityLinkConflict('USER_LINKED');
        const state = await signedIn(c, body.client, user, claims, { uid: claims.uid, proof: body.password !== undefined ? 'PASSWORD' : 'EMAIL' });
        await noteAddress(claims);
        return c.json(state, 200);
      });
    },
  );

  /** A refused token is about the body here, never about the session: a 401 would sign the person out of the account they are linking. */
  const aboutTheBody = (e: unknown): unknown => (e instanceof ApiError && e.code === 'UNAUTHENTICATED' ? new ApiError('VALIDATION_FAILED', e.message, e.details) : e);

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/barmajiyat-link',
      tags: ['Sign in with Barmajiyat'],
      summary: 'Connect the account you are signed in to with your Barmajiyat account',
      description: 'Connects THIS account whatever address the Barmajiyat account has, and makes no account. An open session alone is never enough, however recent: a connection is a lasting way in, so whoever holds a stolen session could keep the account. The proof is either the mailbox (Barmajiyat verified the same address this account verified, signed in at most 10 minutes ago) or this account’s password, which counts toward the sign-in lockout and is taken only together with the Barmajiyat address the person confirmed (`barmajiyatEmail`). The same connection again answers 200 and changes nothing. Operators are connected by the operator script. Additive since 1.662.0-bar55.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: OwnLinkRequestSchema } } } },
      responses: {
        200: { description: 'Connected: the person, as GET /v1/me', content: { 'application/json': { schema: MeSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('RECENT_SIGN_IN_REQUIRED (show details.barmajiyatEmail, then send it back as `barmajiyatEmail` with `password`), CURRENT_PASSWORD_WRONG, PRINCIPAL_NOT_ACCEPTED (also an operator), CROSS_SITE_REQUEST or ACCOUNT_CLOSING'),
        404: errorResponse('NOT_FOUND: Sign in with Barmajiyat is off on this server'),
        409: errorResponse('CONFLICT reason IDENTITY_UID_TAKEN (this Barmajiyat account is another MTB3A account’s), ACCOUNT_ALREADY_LINKED (this account has another Barmajiyat account) or CREDENTIAL_CHANGED (the password or the session changed meanwhile)'),
        422: errorResponse('VALIDATION_FAILED reason TOKEN_INVALID, TOKEN_STALE (sign in to Barmajiyat again) or EMAIL_NOT_VERIFIED'),
        429: errorResponse('RATE_LIMITED: also after 10 tries an hour with one Barmajiyat account'),
        503: errorResponse('SERVICE_UNAVAILABLE: the token could not be checked; try again'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const { user, session } = personSession(c);
      const client = session.kind === 'device' ? 'app' : 'web';
      return logged(c, 'identity.link_refused', client, async (attempt) => {
        attempt.userId = user.id;
        const now = c.get('now')();
        await guard(c, client);
        if (user.operatorAt !== null) {
          attempt.refused = 'operator';
          throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'An operator is connected by the operator script', { reason: 'OPERATOR' });
        }
        let claims: IdentityClaims;
        let verifiedEmail: string;
        try {
          claims = await claimsOf(body.idToken, now, LINK_SIGN_IN_MS);
          verifiedEmail = normalizeEmail(verifiedEmailOf(claims));
        } catch (e) {
          throw aboutTheBody(e);
        }
        const me = async () => c.json(await buildMeFor(c, store, user, terms, c.get('now')()), 200);
        const byUid = await store.barmajiyatIdentities.findByUid(claims.uid);
        if (byUid?.userId === user.id) {
          await noteAddress(claims);
          return me();
        }
        await linkBudget(c, claims.uid, now);
        if (byUid) throw identityLinkConflict('UID_TAKEN');
        if (await store.barmajiyatIdentities.findByUser(user.id)) throw identityLinkConflict('USER_LINKED');

        const sameMailboxBoth = user.emailVerifiedAt !== null && verifiedEmail === user.email;
        let proof: PendingIdentityLink['proof'];
        let passwordHash = user.passwordHash;
        if (body.password !== undefined && isConfirmed(body.barmajiyatEmail, verifiedEmail)) {
          passwordHash = await verifyCurrentPassword(signInDeps, user, body.password, now, c.get('requestId'));
          proof = 'PASSWORD';
        } else if (!sameMailboxBoth) {
          throw confirmAddress(verifiedEmail);
        } else if (!isSignInWithin(claims, now, FRESH_SIGN_IN_MS)) {
          throw aboutTheBody(tokenStale());
        } else proof = 'EMAIL';

        let outcome;
        try {
          outcome = await store.barmajiyatIdentities.link({ uid: claims.uid, userId: user.id, proof, at: now, audit: await identityLinkedAudit(c, store, user.id, proof), session: { id: session.id, passwordHash } });
        } catch (e) {
          if (e instanceof StateConflict) throw new ApiError('CONFLICT', 'This account changed meanwhile; sign in again', { reason: 'CREDENTIAL_CHANGED' });
          throw e;
        }
        if (!outcome.linked) throw identityLinkConflict(outcome.reason);
        await noteAddress(claims);
        if (outcome.created) {
          options.twoFactor.log(c, 'identity.linked', user.id, { method: proof.toLowerCase(), sessionKind: session.kind });
          await options.ownLinkAlerts.identityLinked(c, user);
          await c.get('moveOwnedTeams')?.({ userId: user.id, uid: claims.uid });
        }
        return me();
      });
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/sessions/current/confirm',
      tags: ['Sign in with Barmajiyat'],
      summary: 'Confirm it’s you on the Barmajiyat page, in place of the MTB3A password (MUT-2586)',
      description: 'Takes the token the Barmajiyat page returns from `mode=confirm`. Only for the Barmajiyat account this person is connected to, signed in there at most 10 minutes ago. For 10 minutes after it, this session may close the account, add a passkey and change two-step sign-in without the current password; the password goes on working. It is never the second step, never an operator’s step-up, and a password change ends it. Additive since 1.697.0-mut2586.',
      security: [{ session: [] }, { deviceSession: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: ConfirmRequestSchema } } } },
      responses: {
        200: { description: 'Confirmed', content: { 'application/json': { schema: ConfirmedSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED (also an operator), CROSS_SITE_REQUEST or ACCOUNT_CLOSING'),
        404: errorResponse('NOT_FOUND: Sign in with Barmajiyat is off on this server'),
        409: errorResponse('CONFLICT reason NOT_LINKED (this person has no Barmajiyat account connected) or OTHER_ACCOUNT (the token is another Barmajiyat account’s)'),
        422: errorResponse('VALIDATION_FAILED reason TOKEN_INVALID or TOKEN_STALE (sign in to Barmajiyat again)'),
        429: errorResponse('RATE_LIMITED'),
        503: errorResponse('SERVICE_UNAVAILABLE: the token could not be checked; try again'),
      },
    }),
    async (c) => {
      const { idToken } = c.req.valid('json');
      const { user, session } = personSession(c);
      const client = session.kind === 'device' ? 'app' : 'web';
      return logged(c, 'identity.confirm_refused', client, async (attempt) => {
        attempt.userId = user.id;
        const now = c.get('now')();
        await guard(c, client);
        if (user.operatorAt !== null) {
          attempt.refused = 'operator';
          throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'An operator confirms with a passkey', { reason: 'OPERATOR' });
        }
        let claims: IdentityClaims;
        try {
          claims = await claimsOf(idToken, now, FRESH_SIGN_IN_MS);
        } catch (e) {
          throw aboutTheBody(e);
        }
        const link = await store.barmajiyatIdentities.findByUser(user.id);
        if (!link) throw new ApiError('CONFLICT', 'Connect your Barmajiyat account first', { reason: 'NOT_LINKED' });
        if (link.uid !== claims.uid) throw new ApiError('CONFLICT', 'This is another Barmajiyat account', { reason: 'OTHER_ACCOUNT' });
        const audit = (await store.memberships.listByUser(user.id)).map((m) => ({
          organizationId: m.organizationId, actorType: 'USER' as const, actorId: user.id, action: 'user.confirmed', entityType: 'user', entityId: user.id, requestId: c.get('requestId'), metadata: { method: 'barmajiyat' },
        }));
        // Conditional on the session still being live: a password change that commits first wins.
        if (!(await store.sessions.markConfirmed(session.id, now, audit))) throw new ApiError('UNAUTHENTICATED', 'This session has ended; sign in again');
        await noteAddress(claims);
        options.twoFactor.log(c, 'identity.confirmed', user.id, { method: 'identity', sessionKind: session.kind });
        return c.json({ confirmedUntil: new Date(now.getTime() + BARMAJIYAT_CONFIRM_WINDOW_MS).toISOString() }, 200);
      });
    },
  );

  /** MUT-1784: Settings shows the address the person signs in with. Only one Identity verified, and only for a uid connected here. */
  async function noteAddress(claims: IdentityClaims): Promise<void> {
    if (!claims.emailVerified || claims.email === null) return;
    try {
      await store.barmajiyatIdentities.noteEmail(claims.uid, normalizeEmail(claims.email));
    } catch {
      // Never fails what already worked; the next sign-in writes it. The error may quote the address, so it isn't logged.
      options.logger.warn({ event: 'identity_address_not_kept' }, 'a Barmajiyat address was not kept');
    }
  }

  /** AC11: per Barmajiyat account. Its id is never a limiter key as it is: the shared limiter's store is another company's. */
  async function linkBudget(c: Context<AppEnv>, uid: string, now: Date): Promise<void> {
    const decision = await options.linkLimiter.check(createHmac('sha256', settings.pepper).update(`identity-link:${uid}`).digest('hex').slice(0, 32), now);
    if (decision.allowed) return;
    c.header('Retry-After', String(decision.retryAfterSeconds));
    throw new ApiError('RATE_LIMITED', 'Too many tries; try again later', { retryAfterSeconds: decision.retryAfterSeconds });
  }

  /** The account whose address both sides verified, if a mailed code may connect it. One waiting for review passes: it is told so after the code. */
  async function sameMailbox(claims: IdentityClaims, email: string, now: Date, attempt: Attempt): Promise<UserRecord> {
    const found = await store.users.findByEmail(normalizeEmail(email));
    if (!found || found.emailVerifiedAt === null || !claims.emailVerified || claims.email === null || normalizeEmail(claims.email) !== found.email) throw invalidCredentials();
    assertConnectable(found, now, attempt);
    return found;
  }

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
    if (verdict.result === 'RATE_LIMITED') throw new ApiError('RATE_LIMITED', 'Too many tries; try again shortly', { reason: 'CODE_LIMIT', retryAfterSeconds: verdict.retryAfterSeconds });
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
        401: errorResponse('UNAUTHENTICATED reason TOKEN_INVALID or TOKEN_STALE (over 30 minutes old), or INVALID_CREDENTIALS: the addresses do not match or are not verified'),
        404: errorResponse('NOT_FOUND: the code door is off'),
        409: errorResponse('CONFLICT reason ADDRESS_UNREACHABLE: mail to this address bounced before; no code was sent'),
        429: errorResponse('RATE_LIMITED reason COOLDOWN or CODE_LIMIT; details.retryAfterSeconds'),
        503: errorResponse('SERVICE_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      return logged(c, 'identity.link_refused', body.client, async (attempt) => {
        const now = c.get('now')();
        attempt.email = body.email;
        await guard(c, body.client);
        const claims = await claimsOf(body.idToken, now, LINK_SIGN_IN_MS);
        if (!options.emailCode) throw new ApiError('NOT_FOUND', 'Not found');
        const found = await sameMailbox(claims, body.email, now, attempt);
        let sent;
        try {
          sent = await options.emailCode.send(claims.uid, found.email, found.locale === 'en' || found.locale === 'he' ? found.locale : 'ar');
        } catch (e) {
          if (e instanceof EmailCodeUnavailable) throw new ApiError('SERVICE_UNAVAILABLE', 'The code could not be sent; try again shortly');
          throw e;
        }
        if (!sent.sent && !('retryAfterSeconds' in sent)) {
          if (sent.reason === 'EMAIL_NOT_OWNED') throw invalidCredentials();
          throw new ApiError('CONFLICT', 'Mail does not reach this address', { reason: 'ADDRESS_UNREACHABLE' });
        }
        if (!sent.sent) {
          c.header('Retry-After', String(sent.retryAfterSeconds));
          throw new ApiError('RATE_LIMITED', 'A code was sent a moment ago', { reason: sent.reason === 'COOLDOWN' ? 'COOLDOWN' : 'CODE_LIMIT', retryAfterSeconds: sent.retryAfterSeconds });
        }
        return c.json({ sent: true as const, resendAfterSeconds: sent.resendAfterSeconds }, 200);
      });
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/auth/identity/signup',
      tags: ['Sign in with Barmajiyat'],
      summary: 'Start an MTB3A account from a Barmajiyat account (BAR-38, ADR-720 d5)',
      description: 'A Barmajiyat account opens any Barmajiyat product; MTB3A makes the person an ordinary account from the address Identity verified (no password anyone holds, the normal trial, the personal profile), under the rules of POST /v1/signups, and signs them in. The account and its connection are saved together or not at all. An address that needs review opens an account that waits for it, with no session (403 ACCOUNT_UNDER_REVIEW). Refused when Identity did not verify the address, when an MTB3A account already has it (link instead) or when the Barmajiyat account is already linked.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: SignupRequestSchema } } } },
      responses: {
        200: { description: 'Created, linked and signed in', content: { 'application/json': { schema: StateSchema } } },
        400: errorResponse('EMAIL_NOT_ACCEPTED: details.reason is disposable or no-mail, as POST /v1/signups'),
        401: errorResponse('UNAUTHENTICATED reason TOKEN_INVALID, TOKEN_STALE (over 10 minutes old) or EMAIL_NOT_VERIFIED'),
        403: errorResponse('ACCOUNT_UNDER_REVIEW: the account was made and waits for review; CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: signup is not open on this server'),
        409: errorResponse('CONFLICT reason ACCOUNT_EXISTS (link instead) or ALREADY_LINKED'),
        422: errorResponse('Validation failed'),
        429: errorResponse('RATE_LIMITED'),
        503: errorResponse('SERVICE_UNAVAILABLE: the token could not be checked; try again'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      return logged(c, 'identity.signup_refused', body.client, async (attempt) => {
        const now = c.get('now')();
        await guard(c, body.client);
        const claims = await claimsOf(body.idToken, now, FRESH_SIGN_IN_MS);
        const verifiedEmail = verifiedEmailOf(claims);
        if (body.acceptedTermsVersion !== undefined && body.acceptedTermsVersion !== terms.version) throw new ApiError('TERMS_VERSION_STALE', 'The terms changed; read the current version and accept it', { current: terms.version });
        const email = normalizeEmail(verifiedEmail);
        attempt.email = email;
        await assertNewAccount(store, claims.uid, email);
        const screened = await signup.domainScreen().screen(email);
        if (screened.kind === 'refused') throw emailNotAccepted(screened.reason);

        const locale = body.locale ?? 'ar';
        const sessionKind = body.client === 'app' ? 'device' : 'cookie';
        const user = await startAccount(
          { store, passwordHasher: options.passwordHasher, pepper: settings.pepper, partnerProgram: options.partnerProgram, signup },
          {
            uid: claims.uid,
            email,
            domain: { domainClass: screened.domainClass, domainReasons: screened.reasons },
            locale,
            defaultCurrency: body.defaultCurrency,
            timezone: body.timezone,
            partnerCode: body.partnerCode,
            acceptance: body.acceptedTermsVersion !== undefined ? termsAcceptanceOf(terms, locale, sessionKind, undefined) : null,
            trial: true,
            via: 'identity',
            requestId: c.get('requestId'),
            now,
          },
        );
        await noteAddress(claims);
        options.twoFactor.log(c, 'identity.linked', user.id, { method: 'signup', sessionKind });
        attempt.userId = user.id;
        if (user.status === 'PENDING_REVIEW') {
          await announcePendingSignup(signup, user);
          throw underReview();
        }
        return c.json(await signedIn(c, body.client, user, claims), 200);
      });
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/auth/identity/passkey-ceremony',
      tags: ['Sign in with Barmajiyat'],
      summary: 'A passkey sign-in that did not finish (BAR-77)',
      description: 'Sends passkey_sign_in_cancelled, passkey_sign_in_unfinished or passkey_fallback_used to analytics with a coarse browser family and nothing else: no account, no address, no token. The portal calls it same-site; the phone sends `client: app` (BAR-55). Limited per address, apart from sign-in. 204 always, whether or not analytics is on.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: CeremonyReportSchema } } } },
      responses: { 204: { description: 'Noted' }, 403: errorResponse('CROSS_SITE_REQUEST'), 429: errorResponse('RATE_LIMITED') },
    }),
    async (c) => {
      const body = c.req.valid('json');
      // BAR-55: reports have their own count, so they never use up real sign-ins.
      const client = body.client ?? 'web';
      await guard(c, client, 'passkey-report');
      const from = passkeyReportFrom(c, client);
      const events = c.get('serverEventSink');
      try {
        if (body.outcome === 'cancelled') events.emit('passkey_sign_in_cancelled', from);
        else events.emit(body.outcome === 'failed' ? 'passkey_sign_in_unfinished' : 'passkey_fallback_used', { reason: body.reason, ...from });
      } catch {
        // Analytics never fails the portal.
      }
      return c.body(null, 204);
    },
  );

  return app;
}
