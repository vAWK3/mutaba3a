import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { setCookie } from 'hono/cookie';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp, sessionCookieName, sessionLifetime, type SignInThrottle } from '../auth/sessions.js';
import { beginOrIssue, invalidCredentials, verifyPassword } from '../auth/sign-in.js';
import type { TwoFactorFlow } from '../auth/two-factor-flow.js';
import { normalizeEmail, type PasswordHasher } from '../auth/users.js';
import { ApiError } from '../errors.js';
import { isFreshSignIn, type IdentityClaims, type IdentityVerifier } from '../identity/token.js';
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

export const IDENTITY_SIGN_IN_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/auth/identity', 'POST /v1/auth/identity/link']);

export interface IdentitySignInRouteOptions {
  store: LedgerStore;
  passwordHasher: PasswordHasher;
  settings: SessionSettings;
  throttle: SignInThrottle;
  ipLimiter: RateLimiter;
  terms: CurrentTerms;
  twoFactor: TwoFactorFlow;
  verifier: IdentityVerifier;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ClientSchema = z.enum(['web', 'app']).default('web');
const IdTokenSchema = z.string().min(20).max(8192).openapi({ description: 'The Barmajiyat Identity (Firebase Auth) ID token' });
const SignInRequestSchema = z.object({ idToken: IdTokenSchema, client: ClientSchema }).openapi('IdentitySignInRequest');
const LinkRequestSchema = z
  .object({
    idToken: IdTokenSchema,
    client: ClientSchema,
    email: z.string().min(3).max(320).openapi({ description: 'The email of the MTB3A account being connected' }),
    password: z.string().max(1024).optional().openapi({ description: 'That account’s password. Omit to prove it by the mailbox instead: Identity must have verified the same address in the last 10 minutes and MTB3A must have verified it too.' }),
  })
  .openapi('IdentityLinkRequest');
const StateSchema = z
  .object({
    state: z.enum(['signed_in', 'needs_link']),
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

  const usable = (user: UserRecord | null): user is UserRecord => user !== null && user.status === 'ACTIVE' && user.passwordHash !== null;

  async function signedIn(c: Context<AppEnv>, kind: 'web' | 'app', user: UserRecord) {
    const sessionKind = kind === 'app' ? 'device' : 'cookie';
    const { user: person, token } = await beginOrIssue(c, signInDeps, user, { sessionKind, method: 'identity' }, sessionLifetime(sessionKind, settings));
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
      if (!link) return c.json({ state: 'needs_link' as const }, 200);
      const user = await store.users.getById(link.userId);
      if (!usable(user)) throw invalidCredentials();
      return c.json(await signedIn(c, body.client, user), 200);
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
        // The mailbox proof: both sides verified the same address, and the person signed in to Identity just now.
        const found = await store.users.findByEmail(normalizeEmail(body.email));
        const ok = found && usable(found) && found.emailVerifiedAt !== null && claims.emailVerified && claims.email !== null && normalizeEmail(claims.email) === found.email && isFreshSignIn(claims, now);
        if (!ok) throw invalidCredentials();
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
      return c.json(await signedIn(c, body.client, user), 200);
    },
  );

  return app;
}
