import assert from 'node:assert/strict';
import pino from 'pino';
import { createApp, type AppDependencies } from '../../app.js';
import { stepOf, totpAt, generateTotpSecret } from '../../auth/totp.js';
import { generateRecoveryCodes, TwoFactorKeys } from '../../auth/two-factor.js';
import { createMailer } from '../../email/mailer.js';
import { MemoryMailTransport } from '../../email/transports/memory.js';
import type { CodeVerdict } from '../../identity/email-code-client.js';
import { IdentityUnavailable, type IdentityClaims } from '../../identity/token.js';
import { CURRENT_TERMS } from '../../legal.js';
import { SlidingWindowRateLimiter } from '../../rate-limit.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { TwoFactorMethod } from '../../repositories/ports.js';
import { SETUP_TEST_PASSWORD, setupTokenOf } from './provision.js';

/** MUT-1753, MUT-2584: a whole test app with Sign in with Barmajiyat on, a real outbox and a captured log. Tokens are keys of a map. The portal's QA flows run it too (qa/support/identityWorld.ts), so no vitest here. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = any;
export const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
export const PORTAL = 'https://portal.example.test';
export const SAME_ORIGIN = { origin: PORTAL };
export const START = new Date('2026-12-26T09:00:00Z');
export const PASSWORD = SETUP_TEST_PASSWORD;
const KEYS = new TwoFactorKeys('two-factor-seal-key-for-tests-at-least-32');
const generous = () => new SlidingWindowRateLimiter(100_000);
export const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
export const read = async (res: Response) => (await res.json()) as Loose;
export const MINUTE = 60_000;

export interface IdentityAppOptions {
  signup?: { enabled?: boolean; open?: boolean };
  /** The email-code service; false = not configured (the mailbox proof falls back to a fresh sign-in). */
  code?: false | ((code: string) => CodeVerdict);
  app?: Partial<AppDependencies>;
  /** The real clock, for a flow in a browser; else a clock the test moves with `advance`. */
  now?: () => Date;
}

export function identityApp(options: IdentityAppOptions = {}) {
  const clock = { now: START };
  const now = options.now ?? (() => clock.now);
  const store = new MemoryLedgerStore();
  const lines: Loose[] = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(JSON.parse(line)) });
  const outbox = new MemoryMailTransport(now);
  const mailer = createMailer({ transport: outbox, store, logger, now, fromAddress: 'no-reply@mail.example.test', replyTo: 'help@example.test', limits: { daily: 500, securityReserve: 50, perRecipient: 50 } });
  const tokens = new Map<string, IdentityClaims>();
  const keysDown = { value: false };
  const codesSent: string[] = [];
  const verdict = options.code || ((code: string): CodeVerdict => (code === '123456' ? { result: 'OK' } : { result: 'WRONG', attemptsLeft: 4 }));
  const app = createApp({
    store,
    logger,
    rateLimiter: generous(),
    adminToken: ADMIN['x-admin-token'],
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now,
    mailer,
    twoFactorKeys: KEYS,
    signInIpLimiter: generous(),
    identityVerifier: {
      verify: async (t) => {
        if (keysDown.value) throw new IdentityUnavailable();
        return tokens.get(t) ?? null;
      },
    },
    emailCode:
      options.code === false
        ? null
        : { send: async (_uid, email) => { codesSent.push(email); return { sent: true, expiresAt: 'x', resendAfterSeconds: 60 }; }, verify: async (_uid, code) => verdict(code) },
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: false, trustedProxyHops: 1, deviceIdleDays: 30, deviceAbsoluteDays: 180, portalOrigin: PORTAL },
    selfService: {
      signupEnabled: options.signup?.enabled ?? true,
      openSignup: options.signup?.open ?? false,
      mailsLinks: true,
      turnstile: { mode: 'test', verify: async (token) => token === 'ok' },
      ipLimiter: generous(),
      addressMinuteLimiter: generous(),
      addressDayLimiter: generous(),
      floors: { signupMs: 0, recoveryMs: 0 },
    },
    ...(options.app ?? {}),
  });

  /** A Barmajiyat ID token for `uid`, signed in `ageMinutes` ago. */
  const token = (uid: string, extra: Partial<IdentityClaims> & { ageMinutes?: number } = {}) => {
    const { ageMinutes = 1, ...claims } = extra;
    const t = `token-${uid}-${tokens.size}-`.padEnd(30, 'x');
    tokens.set(t, { uid, email: null, emailVerified: false, authTime: new Date(clock.now.getTime() - ageMinutes * MINUTE), ...claims });
    return t;
  };
  const post = (path: string, body: Record<string, unknown>, headers: Record<string, string> = SAME_ORIGIN) => app.request(path, json(body, headers));
  return {
    app, store, outbox, now, tokens, token, post, codesSent, lines, keysDown,
    advance: (minutes: number) => void (clock.now = new Date(clock.now.getTime() + minutes * MINUTE)),
    authEvents: () => lines.filter((l) => l.event === 'auth_event'),
    signIn: (idToken: string, extra: Record<string, unknown> = {}) => post('/v1/auth/identity', { idToken, ...extra }),
    /** As the portal links: a password goes with the verified Barmajiyat address the person confirmed. `client: 'app'`, or an address of the test's own, goes as it is. */
    link: (idToken: string, body: Record<string, unknown>) => {
      if (body.password === undefined || body.client === 'app' || 'barmajiyatEmail' in body) return post('/v1/auth/identity/link', { idToken, ...body });
      const claims = tokens.get(idToken);
      if (claims && claims.email === null) tokens.set(idToken, { ...claims, email: `${claims.uid.toLowerCase()}@barmajiyat.example`, emailVerified: true });
      return post('/v1/auth/identity/link', { idToken, ...(claims ? { barmajiyatEmail: tokens.get(idToken)!.email } : {}), ...body });
    },
    signup: (idToken: string, extra: Record<string, unknown> = {}) => post('/v1/auth/identity/signup', { idToken, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en', ...extra }),
    linkOf: (userId: string) => store.barmajiyatIdentities.findByUser(userId),
    liveSessions: (userId: string) => store.sessions.countLiveForUser(userId, clock.now),
    /** Direct access to a stored person, for states no route reaches quickly. */
    patch: (userId: string, fields: Record<string, unknown>) => void Object.assign((store as unknown as { people: Map<string, object> }).people.get(userId)!, fields),
  };
}
export type IdentityApp = ReturnType<typeof identityApp>;

let seq = 0;
export interface TestPerson { id: string; email: string; secret: string }

/** An ACTIVE person whose address MTB3A verified, with two-step sign-in when `method` is given. */
export async function provisionPerson(h: IdentityApp, method: TwoFactorMethod | null = null, locale: 'en' | 'ar' | 'he' = 'en'): Promise<TestPerson> {
  const email = `link${++seq}@studio.example`;
  const created = await read(await h.app.request('/admin/v1/users', json({ email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' }, ADMIN)));
  const set = await h.app.request('/v1/account-setup', json({ token: setupTokenOf(created.setupLink.url), password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version }, SAME_ORIGIN));
  assert.equal(set.status, 200);
  const id = created.user.id as string;
  h.patch(id, { emailVerifiedAt: h.now(), locale });
  const secret = generateTotpSecret();
  if (method) {
    await h.store.twoFactor.enable({ userId: id, method, totpSecretSealed: method === 'totp' ? KEYS.sealSecret(secret) : null, lastUsedStep: null, recoveryDigests: generateRecoveryCodes().map((c) => KEYS.recoveryDigest(id, c)), at: h.now(), keepSessionId: null, audit: [] });
  }
  h.outbox.clear();
  return { id, email, secret };
}

export const totpNow = (h: IdentityApp, p: TestPerson) => totpAt(p.secret, stepOf(h.now()));

export async function challengeOf(res: Response): Promise<string> {
  assert.equal(res.status, 403);
  const body = await read(res);
  assert.equal(body.error.code, 'TWO_FACTOR_REQUIRED');
  return body.error.details.challengeToken as string;
}

export async function refusal(res: Response, status: number): Promise<{ code: string; reason: string | undefined }> {
  const body = await read(res);
  assert.equal(res.status, status, JSON.stringify(body));
  return { code: body.error.code, reason: body.error.details?.reason };
}
