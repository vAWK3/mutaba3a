import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { stepOf, totpAt, generateTotpSecret } from '../auth/totp.js';
import { generateRecoveryCodes, TwoFactorKeys } from '../auth/two-factor.js';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { CURRENT_TERMS } from '../legal.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { SETUP_TEST_PASSWORD, setupTokenOf } from './helpers/provision.js';

/**
 * MUT-1151 (ADR-420, SHAAM security appendix §20, §9–11): a person is told at once (mail and Me `securityAlerts`) about
 * a lockout, wrong second steps, a sign-in from a new device and their two-step sign-in being reset; bursts of failed
 * sign-ins per IP and site-wide open incidents and log the operator's alert line; the operator reads and closes them.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const PORTAL = 'https://portal.example.test';
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const KEYS = new TwoFactorKeys('two-factor-seal-key-for-tests-at-least-32');
const START = new Date('2026-12-04T09:00:00Z');
const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const generous = () => new SlidingWindowRateLimiter(100_000);
const read = async (res: Response) => (await res.json()) as Loose;

function harness(thresholds = { ipFailures: 5, siteFailures: 8 }) {
  const clock = { now: START };
  const now = () => clock.now;
  const store = new MemoryLedgerStore();
  const lines: Loose[] = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(JSON.parse(line)) });
  const outbox = new MemoryMailTransport(now);
  const mailer = createMailer({ transport: outbox, store, logger, now, fromAddress: 'no-reply@mail.example.test', replyTo: 'help@example.test', limits: { daily: 500, securityReserve: 50, perRecipient: 50 } });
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
    attackThresholds: thresholds,
    sessions: { pepper: PEPPER, idleMinutes: 120, absoluteHours: 12, secureCookie: false, trustedProxyHops: 1, deviceIdleDays: 30, deviceAbsoluteDays: 180, portalOrigin: PORTAL },
  });
  const advance = (seconds: number) => {
    clock.now = new Date(clock.now.getTime() + seconds * 1000);
  };
  return { app, store, outbox, advance, now, authEvents: () => lines.filter((l) => l.event === 'auth_event'), incidentsLogged: () => lines.filter((l) => l.event === 'security_incident') };
}
type Harness = ReturnType<typeof harness>;

let seq = 0;
async function provision(h: Harness, withTotp = false) {
  const email = `alerts${++seq}@studio.example`;
  const created = await read(await h.app.request('/admin/v1/users', json({ email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' }, ADMIN)));
  const set = await h.app.request('/v1/account-setup', json({ token: setupTokenOf(created.setupLink.url), password: SETUP_TEST_PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version }, { origin: PORTAL }));
  expect(set.status).toBe(200);
  const id = created.user.id as string;
  const secret = generateTotpSecret();
  if (withTotp) {
    const codes = generateRecoveryCodes();
    await h.store.twoFactor.enable({ userId: id, method: 'totp', totpSecretSealed: KEYS.sealSecret(secret), lastUsedStep: null, recoveryDigests: codes.map((c) => KEYS.recoveryDigest(id, c)), at: h.now(), keepSessionId: null, audit: [] });
  }
  h.outbox.clear();
  return { email, id, secret };
}

const signIn = (h: Harness, email: string, userAgent: string, password = SETUP_TEST_PASSWORD, ip = '203.0.113.9') =>
  h.app.request('/v1/sessions', json({ email, password }, { origin: PORTAL, 'user-agent': userAgent, 'x-forwarded-for': ip }));

async function cookieOf(res: Response): Promise<string> {
  expect(res.status).toBe(201);
  return res.headers.get('set-cookie')!.split(';')[0]!;
}

const me = async (h: Harness, cookie: string) => read(await h.app.request('/v1/me', { headers: { cookie } }));
const securityMails = (h: Harness, to: string) => h.outbox.list({ to }).filter((m) => m.template === 'security-alert');

describe('security alerts to the person (MUT-1151, appendix §20)', () => {
  it('a sign-in from a new device is mailed and shown once; the first sign-in and a known device stay quiet', async () => {
    const h = harness();
    const p = await provision(h);
    // The setup link signed them in on no device; this first password sign-in is the first device ever.
    const first = await cookieOf(await signIn(h, p.email, SAFARI_MAC));
    expect(securityMails(h, p.email)).toHaveLength(0);
    expect((await me(h, first)).securityAlerts).toBeUndefined();

    await cookieOf(await signIn(h, p.email, SAFARI_MAC.replace('18.1', '18.2')));
    expect(securityMails(h, p.email)).toHaveLength(0);

    const second = await cookieOf(await signIn(h, p.email, CHROME_WIN));
    const mails = securityMails(h, p.email);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toBe('New sign-in to your MTB3A account');
    expect(mails[0]!.text).toContain('Chrome · Windows');
    expect(mails[0]!.text).toContain(`${PORTAL}/recover`);
    const alerts = (await me(h, first)).securityAlerts;
    expect(alerts).toEqual([{ id: expect.any(String), kind: 'new_device', at: START.toISOString(), device: 'Chrome · Windows', profileId: null, profileName: null }]);

    // "It was me": gone from Me on every session.
    expect((await h.app.request('/v1/me/security-alerts/seen', json({ through: alerts[0].at }, { cookie: second, origin: PORTAL }))).status).toBe(204);
    expect((await me(h, first)).securityAlerts).toBeUndefined();
  });

  it('mails one alert of a kind an hour, but records every one', async () => {
    const h = harness();
    const p = await provision(h);
    const first = await cookieOf(await signIn(h, p.email, SAFARI_MAC));
    await cookieOf(await signIn(h, p.email, CHROME_WIN));
    h.advance(1);
    await cookieOf(await signIn(h, p.email, CHROME_WIN.replace('Windows NT 10.0; Win64; x64', 'X11; Linux x86_64')));
    expect(securityMails(h, p.email)).toHaveLength(1);
    expect((await me(h, first)).securityAlerts.map((a: Loose) => a.device)).toEqual(['Chrome · Linux', 'Chrome · Windows']);
    h.advance(3601);
    await cookieOf(await signIn(h, p.email, 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0'));
    expect(securityMails(h, p.email)).toHaveLength(2);
  });

  it('a lockout after wrong passwords is mailed, shown and opens a low incident', async () => {
    const h = harness({ ipFailures: 1000, siteFailures: 1000 });
    const p = await provision(h);
    let last: Response | null = null;
    for (let i = 0; i < 5; i += 1) last = await signIn(h, p.email, SAFARI_MAC, 'not-the-password');
    expect(last!.status).toBe(401);
    const mails = securityMails(h, p.email);
    expect(mails.map((m) => m.subject)).toEqual(['Your MTB3A account was locked']);
    expect(await h.store.security.unseenAlerts(p.id, 3)).toEqual([expect.objectContaining({ kind: 'locked_out' })]);
    expect(await h.store.security.listIncidents({ open: true, limit: 10 })).toEqual([expect.objectContaining({ kind: 'account_locked', severity: 'low', subjectUserId: p.id })]);
  });

  it('three wrong second steps tell the person; the second-step lockout opens a medium incident', async () => {
    const h = harness();
    const p = await provision(h, true);
    const started = await signIn(h, p.email, SAFARI_MAC);
    expect(started.status).toBe(403);
    const { challengeToken } = (await read(started)).error.details;
    const right = totpAt(p.secret, stepOf(h.now()));
    const wrong = right === '000000' ? '111111' : '000000';
    const finish = () => h.app.request('/v1/sessions/two-factor', json({ challengeToken, code: wrong }, { origin: PORTAL }));
    for (let i = 0; i < 3; i += 1) await finish();
    expect(securityMails(h, p.email).map((m) => m.subject)).toEqual(['Wrong two-step codes on your MTB3A account']);
    for (let i = 0; i < 2; i += 1) await finish();
    const kinds = (await h.store.security.unseenAlerts(p.id, 3)).map((a) => a.kind);
    expect(kinds).toContain('two_factor_failed');
    expect(kinds).toContain('locked_out');
    expect(await h.store.security.listIncidents({ open: true, limit: 10 })).toEqual([expect.objectContaining({ kind: 'second_step_locked', severity: 'medium', subjectUserId: p.id })]);
  });

  it("the operator's two-step reset is an in-app alert (no second mail) and an incident", async () => {
    const h = harness();
    const p = await provision(h, true);
    expect((await h.app.request(`/admin/v1/users/${p.id}/two-factor`, { method: 'DELETE', headers: ADMIN })).status).toBe(200);
    expect(securityMails(h, p.email)).toHaveLength(0);
    expect(h.outbox.list({ to: p.email }).map((m) => m.template)).toEqual(['two-factor-changed']);
    expect(await h.store.security.unseenAlerts(p.id, 3)).toEqual([expect.objectContaining({ kind: 'two_factor_reset' })]);
    expect((await h.store.security.listIncidents({ open: true, limit: 10 })).map((i) => i.kind)).toEqual(['two_factor_reset']);
  });

  it('seen never marks alerts from the future, and is the person’s own', async () => {
    const h = harness();
    const p = await provision(h);
    const cookie = await cookieOf(await signIn(h, p.email, SAFARI_MAC));
    const seen = await h.app.request('/v1/me/security-alerts/seen', json({ through: '2099-01-01T00:00:00.000Z' }, { cookie, origin: PORTAL }));
    expect(seen.status, await seen.clone().text()).toBe(204);
    h.advance(60);
    await cookieOf(await signIn(h, p.email, CHROME_WIN));
    expect((await me(h, cookie)).securityAlerts).toHaveLength(1);
    expect((await h.app.request('/v1/me/security-alerts/seen', json({ through: 'yesterday' }, { cookie, origin: PORTAL }))).status).toBe(422);
    expect((await h.app.request('/v1/me/security-alerts/seen', json({ through: START.toISOString() }, { origin: PORTAL }))).status).toBe(401);
  });
});

describe('bursts and the incident register (MUT-1151, appendix §9–11)', () => {
  it('failures from one IP open one high incident at the threshold and log the operator line once', async () => {
    const h = harness({ ipFailures: 5, siteFailures: 1000 });
    for (let i = 0; i < 7; i += 1) await signIn(h, `nobody${i}@nowhere.example`, SAFARI_MAC, 'guess', '198.51.100.7');
    const attack = h.authEvents().filter((l) => l.kind === 'security.attack_suspected');
    expect(attack).toEqual([expect.objectContaining({ outcome: 'ip:5', ip: '198.51.100.7' })]);
    const incidents = await h.store.security.listIncidents({ open: true, limit: 10 });
    expect(incidents).toEqual([expect.objectContaining({ kind: 'credential_stuffing_ip', severity: 'high', subjectUserId: null })]);
    // An IP is personal data: the record keeps a keyed digest, never the address.
    expect(JSON.stringify(incidents)).not.toContain('198.51.100.7');
    // Another IP counts on its own.
    await signIn(h, 'nobody@nowhere.example', SAFARI_MAC, 'guess', '198.51.100.8');
    expect(await h.store.security.listIncidents({ open: true, limit: 10 })).toHaveLength(1);
  });

  it('failures across many IPs open the site-wide incident', async () => {
    const h = harness({ ipFailures: 1000, siteFailures: 8 });
    for (let i = 0; i < 9; i += 1) await signIn(h, `nobody${i}@nowhere.example`, SAFARI_MAC, 'guess', `198.51.100.${i + 10}`);
    expect(h.authEvents().filter((l) => l.kind === 'security.attack_suspected').map((l) => l.outcome)).toEqual(['site:8']);
    expect((await h.store.security.listIncidents({ open: true, limit: 10 })).map((i) => i.kind)).toEqual(['credential_stuffing_site']);
  });

  it('a new window counts again', async () => {
    const h = harness({ ipFailures: 3, siteFailures: 1000 });
    for (let i = 0; i < 3; i += 1) await signIn(h, `nobody${i}@nowhere.example`, SAFARI_MAC, 'guess', '198.51.100.7');
    h.advance(600);
    for (let i = 0; i < 3; i += 1) await signIn(h, `nobody${i}x@nowhere.example`, SAFARI_MAC, 'guess', '198.51.100.7');
    expect(await h.store.security.listIncidents({ open: true, limit: 10 })).toHaveLength(2);
  });

  it('the operator lists open incidents and closes one with a note', async () => {
    const h = harness({ ipFailures: 2, siteFailures: 1000 });
    for (let i = 0; i < 2; i += 1) await signIn(h, `nobody${i}@nowhere.example`, SAFARI_MAC, 'guess', '198.51.100.7');
    const { incidents } = await read(await h.app.request('/admin/v1/security-incidents?open=true', { headers: ADMIN }));
    expect(incidents).toEqual([expect.objectContaining({ kind: 'credential_stuffing_ip', severity: 'high', closedAt: null })]);
    const closed = await read(await h.app.request(`/admin/v1/security-incidents/${incidents[0].id}/close`, json({ note: 'One IP, unknown addresses; no account reached.' }, ADMIN)));
    expect(closed).toMatchObject({ closedAt: START.toISOString(), closedNote: 'One IP, unknown addresses; no account reached.' });
    expect((await read(await h.app.request('/admin/v1/security-incidents?open=true', { headers: ADMIN }))).incidents).toEqual([]);
    expect((await h.app.request('/admin/v1/security-incidents', { headers: {} })).status).toBe(401);
    expect((await h.app.request('/admin/v1/security-incidents/00000000-0000-4000-8000-000000000000/close', json({ note: 'x' }, ADMIN))).status).toBe(404);
  });

  it('lists owners of issuing profiles who have two-step sign-in off', async () => {
    const h = harness();
    const off = await provision(h);
    const on = await provision(h, true);
    for (const p of [off, on]) {
      const [m] = await h.store.memberships.listByUser(p.id);
      await h.store.issuing.putTaxConnection({ organizationId: m!.organizationId, environment: 'sandbox', accessTokenSealed: 'x', accessExpiresAt: h.now(), refreshTokenSealed: null, refreshExpiresAt: h.now(), connectedByUserId: p.id, connectedAt: h.now() });
    }
    const { people } = await read(await h.app.request('/admin/v1/two-factor/coverage', { headers: ADMIN }));
    expect(people).toEqual([{ userId: off.id, email: off.email }]);
  });
});
