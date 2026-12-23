import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { deviceSignupLinkDigest } from '../auth/sign-in-code.js';
import type { TurnstileVerifier } from '../auth/turnstile.js';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { CURRENT_TERMS } from '../legal.js';
import { CURRENT_PARTNER_TERMS } from '../partners/terms.js';
import { PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';
import { SlidingWindowRateLimiter, type RateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';
import { makePartnerTermsFinal } from './helpers/partner-terms.js';

/**
 * MUT-1044 (ADR-378, epic MUT-579): the phone's Create an account. A create ask (POST /v1/device-sign-in-codes with a
 * `partnerCode`) mails an address with no account a code; POST /v1/device-sessions/code with it creates the account and
 * signs it in, carrying the partner's referral. Behind DEVICE_SIGNUP (with signup, OPEN_SIGNUP and mail); no Turnstile,
 * so the budgets, the domain screen and the mailbox proof are tested here as the abuse controls.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const PORTAL = 'http://localhost';
const SAME_ORIGIN = { origin: PORTAL };
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const START = new Date('2026-12-02T09:00:00Z');
const FLOORS = { signupMs: 30, recoveryMs: 30, screenMs: 20 };
const ON: PartnerProgramConfig = { on: true, attributeProvisioned: true, attributePilot: true };
const OK_ONLY: TurnstileVerifier = { mode: 'test', verify: async (token) => token === 'ok' };
const generous = () => new SlidingWindowRateLimiter(1000);
const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const read = async (res: Response) => (await res.json()) as Loose;

interface HarnessOptions {
  deviceSignup?: boolean;
  openSignup?: boolean;
  partnerProgram?: PartnerProgramConfig;
  ipLimiter?: RateLimiter;
  addressMinuteLimiter?: RateLimiter;
  addressDayLimiter?: RateLimiter;
  deviceSignupAskLimiter?: RateLimiter;
  deviceSignupMailLimiter?: RateLimiter;
  deviceSignupCreateLimiter?: RateLimiter;
  deviceSignupDomainLimiters?: { webmail: RateLimiter; other: RateLimiter };
  onCreateMailCap?: (scope: 'global' | 'domain', domain?: string) => void;
}

function harness(options: HarnessOptions = {}) {
  const clock = { now: START };
  const now = () => clock.now;
  const store = new MemoryLedgerStore({ starterPlan: true });
  const logger = pino({ level: 'silent' });
  const outbox = new MemoryMailTransport(now);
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
    signInIpLimiter: generous(),
    sessions: { pepper: PEPPER, idleMinutes: 120, absoluteHours: 12, secureCookie: false, trustedProxyHops: 1, deviceIdleDays: 30, deviceAbsoluteDays: 180 },
    selfService: {
      signupEnabled: true,
      openSignup: options.openSignup ?? true,
      mailsLinks: true,
      deviceSignup: options.deviceSignup ?? true,
      turnstile: OK_ONLY,
      ipLimiter: options.ipLimiter ?? generous(),
      addressMinuteLimiter: options.addressMinuteLimiter ?? generous(),
      addressDayLimiter: options.addressDayLimiter ?? generous(),
      deviceSignupAskLimiter: options.deviceSignupAskLimiter ?? generous(),
      deviceSignupMailLimiter: options.deviceSignupMailLimiter ?? generous(),
      deviceSignupCreateLimiter: options.deviceSignupCreateLimiter ?? generous(),
      ...(options.deviceSignupDomainLimiters ? { deviceSignupDomainLimiters: options.deviceSignupDomainLimiters } : {}),
      ...(options.onCreateMailCap ? { onCreateMailCap: options.onCreateMailCap } : {}),
      floors: FLOORS,
    },
    partnerProgram: options.partnerProgram ?? ON,
  });
  const advance = (minutes: number) => {
    clock.now = new Date(clock.now.getTime() + minutes * 60_000);
  };
  return { app, store, outbox, advance };
}
type Harness = ReturnType<typeof harness>;

let seq = 0;
const address = (domain = 'studio.example') => `new${++seq}@${domain}`;

const askCreate = (h: Harness, email: string, partnerCode = 'NOSUCHCODE', extra: Record<string, unknown> = {}) =>
  h.app.request('/v1/device-sign-in-codes', json({ email, locale: 'ar', partnerCode, ...extra }));
const askPlain = (h: Harness, email: string) => h.app.request('/v1/device-sign-in-codes', json({ email, locale: 'ar' }));
const signInApp = (h: Harness, email: string, code: string, extra: Record<string, unknown> = {}) => h.app.request('/v1/device-sessions/code', json({ email, code, ...extra }));

/** The code in the newest mail to `to`. */
function codeFor(h: Harness, to: string): string {
  const mails = h.outbox.list({ to });
  const code = mails[mails.length - 1]?.text.match(/^\d{6}$/m)?.[0];
  if (!code) throw new Error(`no code mailed to ${to}`);
  return code;
}

/** An active partner with his link's code (MUT-580: the feature, then MUT-585's partner terms). */
async function partner(h: Harness) {
  const email = `partner${++seq}@firm.example`;
  const created = (await provisionUser(h.app, { email, displayName: 'Sami Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })) as Loose;
  expect((await h.app.request(`/admin/v1/users/${created.user.id}/features/partner_program`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const signIn = await h.app.request('/v1/device-sessions', json({ email, password: created.password }));
  const token = (await read(signIn)).token as string;
  const auth = { authorization: `Bearer ${token}` };
  await makePartnerTermsFinal(h.store);
  expect((await h.app.request('/v1/partner/terms', json({ termsVersion: CURRENT_PARTNER_TERMS.version }, auth))).status).toBe(200);
  const view = await read(await h.app.request('/v1/partner', { headers: auth }));
  return { id: created.user.id as string, email, code: view.link.code as string };
}

/** An existing account with its own password (operator-created, setup link redeemed). */
async function existing(h: Harness) {
  const email = address();
  const created = (await provisionUser(h.app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })) as Loose;
  h.outbox.clear();
  return { id: created.user.id as string, email };
}

async function createAccount(h: Harness, email: string, partnerCode?: string, extra: Record<string, unknown> = {}) {
  expect((await askCreate(h, email, partnerCode)).status).toBe(202);
  const res = await signInApp(h, email, codeFor(h, email), extra);
  return { res, body: await read(res) };
}

describe('creating an account from the phone (MUT-1044)', () => {
  it('a create ask mails an address with no account a code; signing in with it creates the account and returns a session', async () => {
    const h = harness();
    const email = address();
    const { res, body } = await createAccount(h, email);
    expect(res.status).toBe(201);
    expect(body.token).toEqual(expect.any(String));
    expect(body.user.email).toBe(email);
    const user = await h.store.users.findByEmail(email);
    expect(user).toMatchObject({ status: 'ACTIVE', passwordChosen: false, signedUpVia: 'DEVICE_CODE' });
    expect(user!.emailVerifiedAt).toEqual(START);
    expect(user!.passwordHash).not.toBeNull();
    // The token works.
    expect((await h.app.request('/v1/me', { headers: { authorization: `Bearer ${body.token}` } })).status).toBe(200);
  });

  it('the account opens on Starter with its personal profile, in the phone\'s currency and timezone when sent (ILS, Asia/Jerusalem otherwise)', async () => {
    const h = harness();
    const withDefaults = address();
    await createAccount(h, withDefaults);
    const sent = address();
    await createAccount(h, sent, undefined, { defaultCurrency: 'USD', timezone: 'Europe/London' });
    const profileOf = async (email: string) => {
      const user = (await h.store.users.findByEmail(email))!;
      const [membership] = await h.store.memberships.listByUser(user.id);
      return h.store.organizations.getById(membership!.organizationId);
    };
    expect(await profileOf(withDefaults)).toMatchObject({ defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'PERSONAL' });
    expect(await profileOf(sent)).toMatchObject({ defaultCurrency: 'USD', timezone: 'Europe/London' });
  });

  it('records no terms: Me says they are due, so the phone asks on first sign-in', async () => {
    const h = harness();
    const { body } = await createAccount(h, address());
    expect(body.terms).toEqual({ version: CURRENT_TERMS.version, accepted: false });
    const accepted = await h.app.request('/v1/me/terms-acceptance', json({ version: CURRENT_TERMS.version, locale: 'ar' }, { authorization: `Bearer ${body.token}` }));
    expect(accepted.status).toBeLessThan(300);
  });

  it('audits the sign-up as made on the phone', async () => {
    const h = harness();
    const email = address();
    await createAccount(h, email);
    const user = (await h.store.users.findByEmail(email))!;
    const [membership] = await h.store.memberships.listByUser(user.id);
    const events = await h.store.audit.listByOrganization(membership!.organizationId, 50);
    const signedUp = events.find((e) => e.action === 'user.signed_up');
    expect(signedUp?.metadata).toMatchObject({ via: 'device-code', status: 'ACTIVE' });
    expect(events.map((e) => e.action)).not.toContain('user.terms_accepted');
  });

  it('later codes reach the account; Me says the code is its own way in, and that it has no password of its own yet', async () => {
    const h = harness();
    const email = address();
    await createAccount(h, email);
    h.advance(11);
    expect((await askPlain(h, email)).status).toBe(202);
    const again = await signInApp(h, email, codeFor(h, email));
    expect(again.status).toBe(201);
    const me = await read(again);
    expect(me.user).toMatchObject({ ownSignIn: true, ownPassword: false });
    expect(me).not.toHaveProperty('referred');
  });
});

describe('the partner code (MUT-1044 + ADR-374)', () => {
  it('an active partner\'s code makes the new account his referral and answers referred: true', async () => {
    const h = harness();
    const p = await partner(h);
    const email = address();
    const { res, body } = await createAccount(h, email, p.code);
    expect(res.status).toBe(201);
    expect(body.referred).toBe(true);
    const user = (await h.store.users.findByEmail(email))!;
    expect(await h.store.partners.referralOf(user.id)).toMatchObject({ partnerUserId: p.id, source: 'PARTNER_LINK', status: 'SIGNED_UP' });
  });

  it('an unknown code still creates the account, attributes nothing, and answers referred: false', async () => {
    const h = harness();
    const email = address();
    const { res, body } = await createAccount(h, email, 'ZZZZZZZZZZ');
    expect(res.status).toBe(201);
    expect(body.referred).toBe(false);
    const user = (await h.store.users.findByEmail(email))!;
    expect(await h.store.partners.referralOf(user.id)).toBeNull();
  });

  it('a colleague on the partner\'s own domain is a VOID referral, so referred: false', async () => {
    const h = harness();
    const p = await partner(h);
    const { body } = await createAccount(h, address(p.email.split('@')[1]), p.code);
    expect(body.referred).toBe(false);
  });

  it('a rotated code attributes nothing', async () => {
    const h = harness();
    const p = await partner(h);
    await h.store.partners.rotate({ partnerUserId: p.id, code: 'ROTATED000', at: START, audit: [] });
    const email = address();
    const { body } = await createAccount(h, email, p.code);
    expect(body.referred).toBe(false);
  });

  it('referred is absent while the program is off; the account is still created', async () => {
    const h = harness({ partnerProgram: PARTNER_PROGRAM_OFF });
    const email = address();
    const { res, body } = await createAccount(h, email, 'ANYCODE123');
    expect(res.status).toBe(201);
    expect(body).not.toHaveProperty('referred');
  });

  it('an existing account is never attributed: its ordinary code signs it in, with no referred flag', async () => {
    const h = harness();
    const p = await partner(h);
    const person = await existing(h);
    expect((await askCreate(h, person.email, p.code)).status).toBe(202);
    const res = await signInApp(h, person.email, codeFor(h, person.email));
    expect(res.status).toBe(201);
    expect(await read(res)).not.toHaveProperty('referred');
    expect(await h.store.partners.referralOf(person.id)).toBeNull();
  });

  it('the answer never carries the partner or the code', async () => {
    const h = harness();
    const p = await partner(h);
    const { body } = await createAccount(h, address(), p.code);
    const text = JSON.stringify(body);
    expect(text).not.toContain(p.code);
    expect(text).not.toContain(p.email);
    expect(text).not.toContain(p.id);
  });
});

describe('the old rule where the switch is off (replaces MUT-37/ADR-256 "no self-registration" for the phone)', () => {
  it('DEVICE_SIGNUP off: a create ask mails nothing to an unknown address, and no code creates an account', async () => {
    const h = harness({ deviceSignup: false });
    const email = address();
    expect((await askCreate(h, email)).status).toBe(202);
    expect(h.outbox.list({ to: email })).toHaveLength(0);
    for (const guess of ['000000', '123456']) expect((await signInApp(h, email, guess)).status).toBe(401);
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });

  it('OPEN_SIGNUP off: the phone never creates (no review path from the phone)', async () => {
    const h = harness({ openSignup: false });
    const email = address();
    expect((await askCreate(h, email)).status).toBe(202);
    expect(h.outbox.list({ to: email })).toHaveLength(0);
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });

  it('without partnerCode an unknown address still gets no mail and no account (ADR-256 D3)', async () => {
    const h = harness();
    const email = address();
    expect((await askPlain(h, email)).status).toBe(202);
    expect(h.outbox.list({ to: email })).toHaveLength(0);
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });
});

describe('abuse controls (MUT-1044)', () => {
  it('a create ask answers the same for a known and an unknown address, no earlier than the floor plus the screen budget', async () => {
    const h = harness();
    const person = await existing(h);
    for (const email of [person.email, address()]) {
      const started = performance.now();
      const res = await askCreate(h, email);
      const elapsed = performance.now() - started;
      expect(res.status).toBe(202);
      expect(await read(res)).toEqual({ status: 'sent' });
      expect(elapsed).toBeGreaterThanOrEqual(FLOORS.recoveryMs + FLOORS.screenMs - 2);
    }
  });

  it('refuses a disposable address at once, before anything is issued (depends only on the address)', async () => {
    const h = harness();
    const email = address('mailinator.com');
    const res = await askCreate(h, email);
    expect(res.status).toBe(400);
    expect((await read(res)).error.code).toBe('EMAIL_NOT_ACCEPTED');
    expect(h.outbox.list({ to: email })).toHaveLength(0);
  });

  it('create asks per client address per day: the sixth answers 429 at once, whatever the address', async () => {
    const h = harness({ deviceSignupAskLimiter: new SlidingWindowRateLimiter(5, 24 * 3_600_000) });
    for (let i = 0; i < 5; i++) expect((await askCreate(h, address())).status).toBe(202);
    const sixth = await askCreate(h, address());
    expect(sixth.status).toBe(429);
    const sixthBody = await read(sixth);
    expect(sixthBody.error.details.retryAfterSeconds).toBeGreaterThan(0);
    expect(sixthBody.error.details.reason).toBe('CREATE_LIMIT');
    // The plain sign-in ask keeps its own budget.
    expect((await askPlain(h, address())).status).toBe(202);
  });

  it('keeps the shared per-address budget: one a minute, the plain and the create ask together', async () => {
    const h = harness({ addressMinuteLimiter: new SlidingWindowRateLimiter(1) });
    const email = address();
    expect((await askCreate(h, email)).status).toBe(202);
    expect((await askPlain(h, email)).status).toBe(429);
    const waiting = await askCreate(h, email);
    expect(waiting.status).toBe(429);
    expect((await read(waiting)).error.details.reason).toBeUndefined(); // the per-address wait stays the plain RATE_LIMITED
  });

  it('keeps the shared per-client-address budget (10 an hour with the plain ask)', async () => {
    const h = harness({ ipLimiter: new SlidingWindowRateLimiter(1, 3_600_000) });
    expect((await askCreate(h, address())).status).toBe(202);
    expect((await askCreate(h, address())).status).toBe(429);
  });

  it('accounts created per client address per day: past the budget the code sign-in answers 429 and creates nothing', async () => {
    const h = harness({ deviceSignupCreateLimiter: new SlidingWindowRateLimiter(1, 24 * 3_600_000) });
    expect((await createAccount(h, address())).res.status).toBe(201);
    const email = address();
    const { res, body } = await createAccount(h, email);
    expect(res.status).toBe(429);
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(body.error.details.reason).toBe('CREATE_LIMIT');
    expect(res.headers.get('retry-after')).toBeTruthy();
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });

  it('the server-wide create-mail cap: past it, a create ask still answers 202 but mails nothing', async () => {
    const h = harness({ deviceSignupMailLimiter: new SlidingWindowRateLimiter(1, 24 * 3_600_000) });
    const first = address();
    expect((await askCreate(h, first)).status).toBe(202);
    expect(h.outbox.list({ to: first })).toHaveLength(1);
    const second = address();
    expect((await askCreate(h, second)).status).toBe(202);
    expect(h.outbox.list({ to: second })).toHaveLength(0);
    // An existing account's code is not a create mail and never spends the cap.
    const person = await existing(h);
    expect((await askCreate(h, person.email)).status).toBe(202);
    expect(h.outbox.list({ to: person.email })).toHaveLength(1);
  });

  it('MUT-2234: one domain cannot use more than its share of the day\'s create mails, and the alert fires once', async () => {
    const alerts: Array<[string, string | undefined]> = [];
    const day = 24 * 3_600_000;
    const h = harness({ deviceSignupDomainLimiters: { webmail: new SlidingWindowRateLimiter(3, day), other: new SlidingWindowRateLimiter(2, day) }, onCreateMailCap: (scope, domain) => alerts.push([scope, domain]) });
    const a = address('corp.example');
    const b = address('corp.example');
    const c = address('corp.example');
    const d = address('corp.example');
    for (const email of [a, b, c, d]) expect((await askCreate(h, email)).status).toBe(202);
    expect(h.outbox.list({ to: a })).toHaveLength(1);
    expect(h.outbox.list({ to: b })).toHaveLength(1);
    expect(h.outbox.list({ to: c })).toHaveLength(0);
    expect(h.outbox.list({ to: d })).toHaveLength(0);
    expect(alerts).toEqual([['domain', 'corp.example']]);
    // Another domain still gets its own share.
    const other = address('another.example');
    expect((await askCreate(h, other)).status).toBe(202);
    expect(h.outbox.list({ to: other })).toHaveLength(1);
  });

  it('MUT-2234: the server-wide breaker raises the alert once', async () => {
    const alerts: string[] = [];
    const h = harness({ deviceSignupMailLimiter: new SlidingWindowRateLimiter(1, 24 * 3_600_000), onCreateMailCap: (scope) => alerts.push(scope) });
    for (let i = 0; i < 3; i++) await askCreate(h, address(`d${i}.example`));
    expect(alerts).toEqual(['global']);
  });

  it('the code\'s own limits hold: wrong tries count down, the fifth kills it, and no account is made', async () => {
    const h = harness();
    const email = address();
    expect((await askCreate(h, email)).status).toBe(202);
    const code = codeFor(h, email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) expect((await read(await signInApp(h, email, wrong))).error.code).toBe('SIGN_IN_CODE_WRONG');
    expect((await read(await signInApp(h, email, wrong))).error.code).toBe('SIGN_IN_CODE_TOO_MANY_TRIES');
    expect([401, 429]).toContain((await signInApp(h, email, code)).status); // dead code: refused (401), or held by the per-address limiter (429)
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });

  it('expires with the code (ten minutes)', async () => {
    const h = harness();
    const email = address();
    expect((await askCreate(h, email)).status).toBe(202);
    const code = codeFor(h, email);
    h.advance(11);
    expect((await read(await signInApp(h, email, code))).error.code).toBe('SIGN_IN_CODE_EXPIRED');
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });

  it('works once: the same code can\'t make a second session or account', async () => {
    const h = harness();
    const email = address();
    const { res } = await createAccount(h, email);
    expect(res.status).toBe(201);
    expect((await signInApp(h, email, codeFor(h, email))).status).toBe(401);
  });

  it('a suppressed address gets no create mail', async () => {
    const h = harness();
    const email = address();
    await h.store.email.suppress({ email, reason: 'HARD_BOUNCE', eventId: 'msg_test_1', at: START });
    expect((await askCreate(h, email)).status).toBe(202);
    expect(h.outbox.list({ to: email })).toHaveLength(0);
  });

  it('the create link never leaves the server and can\'t be redeemed at /v1/account-setup', async () => {
    const h = harness();
    const email = address();
    expect((await askCreate(h, email)).status).toBe(202);
    const mail = h.outbox.list({ to: email })[0]!;
    expect(mail.text).not.toMatch(/setup#/);
    expect(mail.template).toBe('sign-in-code');
    // A client that knows the address and the code still can't name the link without the pepper.
    const code = codeFor(h, email);
    for (const token of [`device-signup:${email}:${code}`, code, deviceSignupLinkDigest('wrong-pepper-with-at-least-32-chars!!!', email, code)]) {
      const res = await h.app.request('/v1/account-setup', json({ token, password: 'a brand new long passphrase', acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, SAME_ORIGIN));
      expect(res.status).not.toBe(200);
    }
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });

  it('a lost race: the address got an account another way after the ask, so the code answers the usual 401', async () => {
    const h = harness();
    const email = address();
    expect((await askCreate(h, email)).status).toBe(202);
    const code = codeFor(h, email);
    await provisionUser(h.app, { email, displayName: 'Raced', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const res = await signInApp(h, email, code);
    expect(res.status).toBe(401);
    expect((await read(res)).error.code).toBe('INVALID_CREDENTIALS');
  });

  it('a newer web sign-up ask cancels the phone\'s create link, as two web asks do', async () => {
    const h = harness();
    const email = address();
    expect((await askCreate(h, email)).status).toBe(202);
    const code = codeFor(h, email);
    expect((await h.app.request('/v1/signups', json({ email, locale: 'en', turnstileToken: 'ok' }, SAME_ORIGIN))).status).toBe(202);
    expect((await signInApp(h, email, code)).status).toBe(401);
    expect(await h.store.users.findByEmail(email)).toBeNull();
  });
});
