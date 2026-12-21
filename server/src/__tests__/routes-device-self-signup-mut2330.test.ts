import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { memoryServerEvents } from '../analytics/server-events.js';
import type { TurnstileVerifier } from '../auth/turnstile.js';
import { MARKETING_EMAIL_ID } from '../consent/marketing-email.js';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { CURRENT_TERMS } from '../legal.js';
import { PARTNER_PROGRAM_OFF } from '../partners/program.js';
import { SlidingWindowRateLimiter, type RateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-2330 (epic MUT-2316, ADR-724): the phone's own sign-up. POST /v1/device-sign-in-codes with an unknown address,
 * no partnerCode and the sign-up screen's `consent` is a create ask while DEVICE_SIGNUP is open, under every guard the
 * partner ask has (captcha, network budget, domain screen, mail caps); the code creates the account at
 * POST /v1/device-sessions/code with the terms and marketing_email recorded. Every answer is the same 202.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const START = new Date('2026-12-22T09:00:00Z');
const FLOORS = { signupMs: 30, recoveryMs: 30, screenMs: 20 };
const OK_ONLY: TurnstileVerifier = { mode: 'test', verify: async (token) => token === 'ok' };
const generous = () => new SlidingWindowRateLimiter(1000);
const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const read = async (res: Response) => (await res.json()) as Loose;
const PHONE = { 'x-app-platform': 'android', 'x-app-build': '52' };

interface HarnessOptions {
  deviceSignup?: boolean;
  captcha?: boolean;
  deviceSignupAskLimiter?: RateLimiter;
  deviceSignupMailLimiter?: RateLimiter;
  deviceSignupDomainLimiters?: { webmail: RateLimiter; other: RateLimiter };
}

function harness(options: HarnessOptions = {}) {
  const now = () => START;
  const store = new MemoryLedgerStore({ starterPlan: true });
  const logger = pino({ level: 'silent' });
  const outbox = new MemoryMailTransport(now);
  const events = memoryServerEvents();
  const mailer = createMailer({ transport: outbox, store, logger, now, fromAddress: 'no-reply@mail.example.test', replyTo: 'help@example.test', limits: { daily: 500, securityReserve: 50, perRecipient: 50 } });
  const app = createApp({
    store,
    logger,
    rateLimiter: new SlidingWindowRateLimiter(100_000),
    adminToken: ADMIN['x-admin-token'],
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now,
    mailer,
    serverEvents: events,
    signInIpLimiter: generous(),
    sessions: { pepper: PEPPER, idleMinutes: 120, absoluteHours: 12, secureCookie: false, trustedProxyHops: 1, deviceIdleDays: 30, deviceAbsoluteDays: 180 },
    selfService: {
      signupEnabled: true,
      openSignup: true,
      mailsLinks: true,
      deviceSignup: options.deviceSignup ?? true,
      deviceSignupCaptcha: options.captcha ?? false,
      turnstile: OK_ONLY,
      ipLimiter: generous(),
      addressMinuteLimiter: generous(),
      addressDayLimiter: generous(),
      deviceSignupAskLimiter: options.deviceSignupAskLimiter ?? generous(),
      deviceSignupMailLimiter: options.deviceSignupMailLimiter ?? generous(),
      deviceSignupCreateLimiter: generous(),
      ...(options.deviceSignupDomainLimiters ? { deviceSignupDomainLimiters: options.deviceSignupDomainLimiters } : {}),
      floors: FLOORS,
    },
    partnerProgram: PARTNER_PROGRAM_OFF,
  });
  return { app, store, outbox, events };
}
type Harness = ReturnType<typeof harness>;

let seq = 0;
const address = (domain = 'studio.example') => `self${++seq}@${domain}`;
const consent = (marketingEmail: boolean, termsVersion = CURRENT_TERMS.version) => ({ termsVersion, marketingEmail });

const ask = (h: Harness, email: string, extra: Record<string, unknown> = {}) => h.app.request('/v1/device-sign-in-codes', json({ email, locale: 'he', ...extra }, PHONE));
const signInApp = (h: Harness, email: string, code: string) => h.app.request('/v1/device-sessions/code', json({ email, code }, PHONE));
const mailsTo = (h: Harness, to: string) => h.outbox.list({ to });

function codeFor(h: Harness, to: string): string {
  const code = mailsTo(h, to).at(-1)?.text.match(/^\d{6}$/m)?.[0];
  if (!code) throw new Error(`no code mailed to ${to}`);
  return code;
}

const marketing = async (h: Harness, userId: string) => (await h.store.consents.answersOf(userId)).find((a) => a.consentId === MARKETING_EMAIL_ID) ?? null;
const changed = (h: Harness) => h.events.events.filter((e) => e.name === 'marketing_email_consent_changed').map((e) => e.properties);

async function signUp(h: Harness, marketingEmail: boolean) {
  const email = address();
  expect((await ask(h, email, { consent: consent(marketingEmail) })).status).toBe(202);
  const res = await signInApp(h, email, codeFor(h, email));
  expect(res.status).toBe(201);
  return { email, body: await read(res), user: (await h.store.users.findByEmail(email))! };
}

describe('MUT-2330 the phone signs up by email code, with terms and marketing consent', () => {
  it('AC1, AC5: an unknown address with consent is mailed a code; the code creates the account with terms (phone, build) and marketing IN (android)', async () => {
    const h = harness();
    const { user, body } = await signUp(h, true);
    expect(user).toMatchObject({ status: 'ACTIVE', locale: 'he', signedUpVia: 'DEVICE_CODE' });
    expect(body.token).toEqual(expect.any(String));
    expect(await h.store.users.latestTermsAcceptance(user.id)).toMatchObject({ version: CURRENT_TERMS.version, surface: 'phone', clientRelease: '52' });
    expect(await marketing(h, user.id)).toMatchObject({ choice: 'yes', source: 'signup', surface: 'android' });
    expect(await h.store.consents.historyOf(user.id, MARKETING_EMAIL_ID)).toHaveLength(1);
    expect(changed(h)).toEqual([{ choice: 'in', source: 'signup', surface: 'android' }]);
    // The terms are not asked again on first sign-in.
    expect(body.terms).toEqual({ version: CURRENT_TERMS.version, accepted: true });
  });

  it('AC5: unticked records OUT, never pre-ticked', async () => {
    const h = harness();
    const { user } = await signUp(h, false);
    expect(await marketing(h, user.id)).toMatchObject({ choice: 'no', source: 'signup' });
    expect(changed(h)).toEqual([{ choice: 'out', source: 'signup', surface: 'android' }]);
  });

  it('AC2: no consent and no partner code: an unknown address is mailed nothing (today), and the answer is the same 202', async () => {
    const h = harness();
    const email = address();
    expect((await ask(h, email)).status).toBe(202);
    expect(mailsTo(h, email)).toHaveLength(0);
  });

  it('AC2: DEVICE_SIGNUP closed: the consent ask is a plain sign-in ask, mails an unknown address nothing, answers 202', async () => {
    const h = harness({ deviceSignup: false });
    const email = address();
    expect((await ask(h, email, { consent: consent(true) })).status).toBe(202);
    expect(mailsTo(h, email)).toHaveLength(0);
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });

  it('AC3: with the captcha on, a self sign-up ask needs a passing token (403 CHECK_FAILED, nothing sent)', async () => {
    const h = harness({ captcha: true });
    const email = address();
    expect((await ask(h, email, { consent: consent(true) })).status).toBe(403);
    expect((await ask(h, email, { consent: consent(true), turnstileToken: 'nope' })).status).toBe(403);
    expect(mailsTo(h, email)).toHaveLength(0);
    expect((await ask(h, email, { consent: consent(true), turnstileToken: 'ok' })).status).toBe(202);
    expect(mailsTo(h, email)).toHaveLength(1);
  });

  it('AC3: the network’s create budget answers as for the partner ask (429 CREATE_LIMIT)', async () => {
    const h = harness({ deviceSignupAskLimiter: new SlidingWindowRateLimiter(1) });
    expect((await ask(h, address(), { consent: consent(true) })).status).toBe(202);
    const refused = await ask(h, address(), { consent: consent(true) });
    expect(refused.status).toBe(429);
    expect((await read(refused)).error.details.reason).toBe('CREATE_LIMIT');
  });

  it('AC3: the domain screen refuses a throwaway address (400 EMAIL_NOT_ACCEPTED), as for the partner ask', async () => {
    const h = harness();
    const res = await ask(h, address('mailinator.com'), { consent: consent(true) });
    expect(res.status).toBe(400);
    expect((await read(res)).error.code).toBe('EMAIL_NOT_ACCEPTED');
  });

  it('AC3: the per-domain and server-wide mail caps send nothing past them, and still answer 202', async () => {
    const domainCapped = harness({ deviceSignupDomainLimiters: { webmail: new SlidingWindowRateLimiter(0), other: new SlidingWindowRateLimiter(0) } });
    const a = address();
    expect((await ask(domainCapped, a, { consent: consent(true) })).status).toBe(202);
    expect(mailsTo(domainCapped, a)).toHaveLength(0);
    const globalCapped = harness({ deviceSignupMailLimiter: new SlidingWindowRateLimiter(0) });
    const b = address();
    expect((await ask(globalCapped, b, { consent: consent(true) })).status).toBe(202);
    expect(mailsTo(globalCapped, b)).toHaveLength(0);
  });

  it('AC4: a stale terms version is 409 TERMS_VERSION_STALE before anything, whatever the address', async () => {
    const h = harness();
    const unknown = address();
    const stale = await ask(h, unknown, { consent: consent(true, '2020-01-01') });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error).toMatchObject({ code: 'TERMS_VERSION_STALE', details: { current: CURRENT_TERMS.version } });
    expect(mailsTo(h, unknown)).toHaveLength(0);
  });

  it('AC6: a known address with consent gets its ordinary code; signing in records nothing', async () => {
    const h = harness();
    const email = address();
    const created = (await provisionUser(h.app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })) as Loose;
    h.outbox.clear();
    const termsBefore = await h.store.users.latestTermsAcceptance(created.user.id);
    expect((await ask(h, email, { consent: consent(true) })).status).toBe(202);
    expect((await signInApp(h, email, codeFor(h, email))).status).toBe(201);
    expect(await marketing(h, created.user.id)).toBeNull();
    expect(await h.store.users.latestTermsAcceptance(created.user.id)).toEqual(termsBefore);
    expect(changed(h)).toEqual([]);
  });
});
