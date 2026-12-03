import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import type { TurnstileContext, TurnstileVerifier } from '../auth/turnstile.js';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { SlidingWindowRateLimiter, type RateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1045 (ADR-378 §9): the Turnstile check on the phone's Create an account. With DEVICE_SIGNUP_CAPTCHA on, a create
 * ask (POST /v1/device-sign-in-codes with a `partnerCode`) needs a passing `turnstileToken`, action "device-signup",
 * checked as POST /v1/signups checks its own: 403 CHECK_FAILED, nothing mailed, no address budget spent. Off, the token
 * is ignored (phone 0.5.0 sends none). A sign-in ask never needs one.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const START = new Date('2026-12-02T09:00:00Z');
const FLOORS = { signupMs: 10, recoveryMs: 10, screenMs: 5 };
const generous = () => new SlidingWindowRateLimiter(1000);
const json = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const read = async (res: Response) => (await res.json()) as Loose;

/** Passes only the token "ok"; records every check it was asked for. */
function recordingVerifier() {
  const calls: { token: string; context: TurnstileContext }[] = [];
  const verifier: TurnstileVerifier = {
    mode: 'test',
    verify: async (token, context) => {
      calls.push({ token, context });
      return token === 'ok';
    },
  };
  return { verifier, calls };
}

function harness(options: { captcha?: boolean; addressMinuteLimiter?: RateLimiter } = {}) {
  const now = () => START;
  const store = new MemoryLedgerStore({ starterPlan: true });
  const logger = pino({ level: 'silent' });
  const outbox = new MemoryMailTransport(now);
  const mailer = createMailer({ transport: outbox, store, logger, now, fromAddress: 'no-reply@mail.example.test', replyTo: 'help@example.test', limits: { daily: 500, securityReserve: 50, perRecipient: 50 } });
  const { verifier, calls } = recordingVerifier();
  const app = createApp({
    store,
    logger,
    rateLimiter: new SlidingWindowRateLimiter(100_000),
    adminToken: ADMIN['x-admin-token'],
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now,
    mailer,
    signInIpLimiter: generous(),
    sessions: { pepper: PEPPER, idleMinutes: 120, absoluteHours: 12, secureCookie: false, trustedProxyHops: 1, deviceIdleDays: 30, deviceAbsoluteDays: 180 },
    selfService: {
      signupEnabled: true,
      openSignup: true,
      mailsLinks: true,
      deviceSignup: true,
      deviceSignupCaptcha: options.captcha ?? true,
      turnstile: verifier,
      ipLimiter: generous(),
      addressMinuteLimiter: options.addressMinuteLimiter ?? generous(),
      addressDayLimiter: generous(),
      deviceSignupAskLimiter: generous(),
      deviceSignupMailLimiter: generous(),
      deviceSignupCreateLimiter: generous(),
      floors: FLOORS,
    },
  });
  return { app, store, outbox, calls };
}
type Harness = ReturnType<typeof harness>;

let seq = 0;
const address = () => `captcha${++seq}@studio.example`;

const askCreate = (h: Harness, email: string, extra: Record<string, unknown> = {}) => h.app.request('/v1/device-sign-in-codes', json({ email, locale: 'ar', partnerCode: 'NOSUCHCODE', ...extra }));
const askSignIn = (h: Harness, email: string, extra: Record<string, unknown> = {}) => h.app.request('/v1/device-sign-in-codes', json({ email, locale: 'ar', ...extra }));

function codeFor(h: Harness, to: string): string {
  const mails = h.outbox.list({ to });
  const code = mails[mails.length - 1]?.text.match(/^\d{6}$/m)?.[0];
  if (!code) throw new Error(`no code mailed to ${to}`);
  return code;
}

async function existing(h: Harness) {
  const email = address();
  const created = (await provisionUser(h.app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })) as Loose;
  h.outbox.clear();
  return { id: created.user.id as string, email };
}

describe('GET /v1/self-service says whether the phone shows the captcha (MUT-1045)', () => {
  const doors = async (h: Harness) => (await read(await h.app.request('/v1/self-service'))).deviceSignupCaptcha;
  it('true only with DEVICE_SIGNUP and DEVICE_SIGNUP_CAPTCHA both on', async () => {
    expect(await doors(harness({ captcha: true }))).toBe(true);
    expect(await doors(harness({ captcha: false }))).toBe(false);
  });
});

describe('the Turnstile check on the phone create ask (MUT-1045), DEVICE_SIGNUP_CAPTCHA on', () => {
  it('a create ask without a token is refused 403 CHECK_FAILED and mails nothing', async () => {
    const h = harness();
    const email = address();
    const res = await askCreate(h, email);
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('CHECK_FAILED');
    expect(h.outbox.list({ to: email })).toHaveLength(0);
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });

  it('a create ask with a token that does not pass is refused 403 CHECK_FAILED and mails nothing', async () => {
    const h = harness();
    const email = address();
    const res = await askCreate(h, email, { turnstileToken: 'bad' });
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('CHECK_FAILED');
    expect(h.outbox.list({ to: email })).toHaveLength(0);
  });

  it('a create ask with a passing token is checked with action device-signup, mailed a code, and the code creates the account', async () => {
    const h = harness();
    const email = address();
    expect((await askCreate(h, email, { turnstileToken: 'ok' })).status).toBe(202);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]).toMatchObject({ token: 'ok', context: { action: 'device-signup' } });
    expect(h.calls[0]!.context.idempotencyKey).toEqual(expect.any(String));
    const res = await h.app.request('/v1/device-sessions/code', json({ email, code: codeFor(h, email) }));
    expect(res.status).toBe(201);
    expect(await h.store.users.findByEmail(email)).toMatchObject({ status: 'ACTIVE', signedUpVia: 'DEVICE_CODE' });
  });

  it('a refused check spends no address budget (checked before it, as POST /v1/signups)', async () => {
    const h = harness({ addressMinuteLimiter: new SlidingWindowRateLimiter(1) });
    const email = address();
    expect((await askCreate(h, email)).status).toBe(403);
    expect((await askCreate(h, email, { turnstileToken: 'bad' })).status).toBe(403);
    expect((await askCreate(h, email, { turnstileToken: 'ok' })).status).toBe(202);
  });

  it('a create ask for an existing account needs the check too, so the refusal never says whether the address has one', async () => {
    const h = harness();
    const person = await existing(h);
    const res = await askCreate(h, person.email);
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('CHECK_FAILED');
    expect(h.outbox.list({ to: person.email })).toHaveLength(0);
  });

  it('sign-in is unaffected: an ask without partnerCode needs no token, never asks Turnstile, and its code signs the account in', async () => {
    const h = harness();
    const person = await existing(h);
    expect((await askSignIn(h, person.email)).status).toBe(202);
    // A token sent with a sign-in ask is not read either.
    expect((await askSignIn(h, person.email, { turnstileToken: 'bad' })).status).toBe(202);
    expect(h.calls).toHaveLength(0);
    const res = await h.app.request('/v1/device-sessions/code', json({ email: person.email, code: codeFor(h, person.email) }));
    expect(res.status).toBe(201);
    expect((await read(res)).user.id).toBe(person.id);
  });

  it('a token longer than Cloudflare allows is a validation failure', async () => {
    const h = harness();
    expect((await askCreate(h, address(), { turnstileToken: 'x'.repeat(2049) })).status).toBe(422);
  });
});

describe('the Turnstile check on the phone create ask (MUT-1045), DEVICE_SIGNUP_CAPTCHA off (default)', () => {
  it('a create ask without a token goes through as in 0.5.0 (MUT-1044)', async () => {
    const h = harness({ captcha: false });
    const email = address();
    expect((await askCreate(h, email)).status).toBe(202);
    expect(codeFor(h, email)).toMatch(/^\d{6}$/);
    expect(h.calls).toHaveLength(0);
  });

  it('a token is accepted and ignored, even one that would not pass', async () => {
    const h = harness({ captcha: false });
    const email = address();
    expect((await askCreate(h, email, { turnstileToken: 'bad' })).status).toBe(202);
    expect(codeFor(h, email)).toMatch(/^\d{6}$/);
    expect(h.calls).toHaveLength(0);
  });
});
