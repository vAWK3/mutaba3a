import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS } from '../legal.js';
import { setupTokenOf } from './helpers/provision.js';
import { ADMIN, challengeOf, identityApp, json, PASSWORD, provisionPerson, read, SAME_ORIGIN, totpNow, type IdentityApp, type TestPerson } from './helpers/identity-app.js';

/** MUT-2584 (ADR-782): the person is told when a Barmajiyat account is connected, and a password reset ends a connection made with the password. */
const NEW_PASSWORD = 'a-brand-new-password-77';
const byPassword = (p: TestPerson) => ({ email: p.email, password: PASSWORD });
const notices = (h: IdentityApp, p: TestPerson) => h.outbox.list({ to: p.email }).filter((m) => m.template === 'security-alert' && /Barmajiyat/.test(m.subject));
const linesOf = async (h: IdentityApp, p: TestPerson) => (await h.store.security.unseenAlerts(p.id, 10)).filter((a) => a.kind === 'identity_linked');
const auditsOf = (h: IdentityApp, userId: string, action: string) => (h.store as unknown as { events: Array<{ action: string; entityId: string; metadata?: unknown }> }).events.filter((e) => e.entityId === userId && e.action === action);
const kinds = (h: IdentityApp, kind: string) => h.authEvents().filter((e) => e.kind === kind);

async function resetPassword(h: IdentityApp, p: TestPerson, how: 'mailed' | 'operator' = 'mailed'): Promise<Response> {
  let url: string;
  if (how === 'mailed') {
    expect((await h.app.request('/v1/account-recovery', json({ email: p.email, turnstileToken: 'ok' }, SAME_ORIGIN))).status).toBe(202);
    url = /https:\/\/\S+\/setup#\S+/.exec(h.outbox.list({ to: p.email }).at(-1)!.text)![0];
  } else {
    const res = await h.app.request(`/admin/v1/users/${p.id}/setup-link`, json({}, ADMIN));
    expect(res.status).toBe(200);
    url = (await read(res)).setupLink.url;
  }
  const token = setupTokenOf(url);
  return h.app.request('/v1/account-setup', json({ token, password: NEW_PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version }, SAME_ORIGIN));
}

describe('AC1: the person is told', () => {
  it.each([
    ['en', 'A Barmajiyat account was connected to MTB3A'],
    ['ar', 'رُبط حساب Barmajiyat بحسابك في متابعة'],
    ['he', 'חשבון Barmajiyat חובר לחשבון ב-MTB3A'],
  ] as const)('one mail in %s to the MTB3A address with a button to set a new password, and one in-app line', async (locale, subject) => {
    const h = identityApp();
    const p = await provisionPerson(h, null, locale);
    expect((await h.link(h.token('uid-1'), byPassword(p))).status).toBe(200);
    const mails = notices(h, p);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toBe(subject);
    expect(mails[0]!.html).toContain('/recover');
    expect(mails[0]!.text).not.toContain('uid-1');
    expect(await linesOf(h, p)).toHaveLength(1);
  });

  it('by mailed code too; with two-step only once the step passes', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'totp');
    const challenge = await challengeOf(await h.link(h.token('uid-1', { email: p.email, emailVerified: true }), { email: p.email, code: '123456' }));
    expect(notices(h, p)).toHaveLength(0);
    expect((await h.post('/v1/sessions/two-factor', { challengeToken: challenge, code: totpNow(h, p) })).status).toBe(201);
    expect(notices(h, p)).toHaveLength(1);
    expect(await linesOf(h, p)).toHaveLength(1);
  });

  it('the in-app line reaches GET /v1/me', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    const body = await read(await h.link(h.token('uid-1'), byPassword(p)));
    expect(body.me.securityAlerts.map((a: { kind: string }) => a.kind)).toContain('identity_linked');
  });
});

describe('AC2: no notice', () => {
  it('for an account that starts from Barmajiyat', async () => {
    const h = identityApp();
    expect((await h.signup(h.token('uid-1', { email: 'new@studio.example', emailVerified: true }))).status).toBe(200);
    const user = (await h.store.users.findByEmail('new@studio.example'))!;
    expect(await linesOf(h, { id: user.id, email: user.email, secret: '' })).toHaveLength(0);
    expect(notices(h, { id: user.id, email: user.email, secret: '' })).toHaveLength(0);
  });

  it('for the same pair again, or a plain sign-in through Barmajiyat', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    await h.link(h.token('uid-1'), byPassword(p));
    h.advance(120);
    expect((await h.link(h.token('uid-1'), byPassword(p))).status).toBe(200);
    expect((await h.signIn(h.token('uid-1'))).status).toBe(200);
    expect(notices(h, p)).toHaveLength(1);
    expect(await linesOf(h, p)).toHaveLength(1);
    expect(auditsOf(h, p.id, 'user.identity_linked')).toHaveLength(1);
    expect(kinds(h, 'identity.linked')).toHaveLength(1);
  });

  it('for the operator’s own connection', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    await h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: p.id, proof: 'OPERATOR', at: h.now(), audit: [] });
    expect((await h.signIn(h.token('uid-1'))).status).toBe(200);
    expect(await linesOf(h, p)).toHaveLength(0);
  });
});

describe('AC3 and AC5: a reset ends a connection made with the password', () => {
  it.each([['mailed'], ['operator']] as const)('a %s reset link removes it, signs everyone out, and the same account can be connected again', async (how) => {
    const h = identityApp();
    const p = await provisionPerson(h);
    expect((await h.link(h.token('uid-1'), byPassword(p))).status).toBe(200);
    h.advance(5);
    expect((await resetPassword(h, p, how)).status).toBe(200);
    expect(await h.linkOf(p.id)).toBeNull();
    expect(await h.liveSessions(p.id)).toBe(0);
    const audits = auditsOf(h, p.id, 'user.identity_unlinked');
    expect(audits.length).toBeGreaterThan(0);
    expect(audits[0]!.metadata).toEqual({ reason: 'password_reset' });
    expect((await read(await h.signIn(h.token('uid-1')))).state).toBe('needs_link');
    // Connecting again takes proof: the old password no longer is one.
    expect((await h.link(h.token('uid-1'), byPassword(p))).status).toBe(401);
    expect((await h.link(h.token('uid-1'), { email: p.email, password: NEW_PASSWORD })).status).toBe(200);
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1' });
  });

  it('an attempt waiting for its second step dies with the reset', async () => {
    const h = identityApp();
    const p = await provisionPerson(h, 'totp');
    const challenge = await challengeOf(await h.link(h.token('uid-1'), byPassword(p)));
    h.advance(1);
    await h.store.users.setPassword(p.id, 'reset-hash', h.now());
    expect((await h.post('/v1/sessions/two-factor', { challengeToken: challenge, code: totpNow(h, p) })).status).toBe(403);
    expect(await h.linkOf(p.id)).toBeNull();
  });
});

describe('AC4: what a new password leaves alone', () => {
  it.each([['EMAIL'], ['OPERATOR']] as const)('a connection proved by %s stays after a reset', async (proof) => {
    const h = identityApp();
    const p = await provisionPerson(h);
    await h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: p.id, proof, at: h.now(), audit: [] });
    expect((await resetPassword(h, p)).status).toBe(200);
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1', proof });
    expect(auditsOf(h, p.id, 'user.identity_unlinked')).toHaveLength(0);
    expect(kinds(h, 'identity.unlinked')).toHaveLength(0);
  });

  it('a connection made with the password stays when the signed-in person changes the password in settings', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    const res = await h.link(h.token('uid-1'), byPassword(p));
    const cookie = /mut_session=[^;]+/.exec(res.headers.get('set-cookie')!)![0];
    const changed = await h.app.request('/v1/me/password', json({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD }, { ...SAME_ORIGIN, cookie }));
    expect(changed.status).toBeLessThan(300);
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1', proof: 'PASSWORD' });
  });
});

describe('AC8: the authentication log', () => {
  it('has identity.linked and identity.unlinked with the person and how, and no address or Barmajiyat id', async () => {
    const h = identityApp();
    const p = await provisionPerson(h);
    await h.link(h.token('uid-secret-1'), byPassword(p));
    await resetPassword(h, p);
    const q = await provisionPerson(h);
    await h.link(h.token('uid-secret-2', { email: q.email, emailVerified: true }), { email: q.email, code: '123456' });
    await h.signup(h.token('uid-secret-3', { email: 'new@studio.example', emailVerified: true }));
    expect(kinds(h, 'identity.linked').map((e) => [e.userId === p.id || e.userId === q.id, e.method])).toEqual([[true, 'password'], [true, 'email'], [false, 'signup']]);
    expect(kinds(h, 'identity.unlinked')).toMatchObject([{ userId: p.id, method: 'password', outcome: 'password_reset' }]);
    const text = JSON.stringify([...kinds(h, 'identity.linked'), ...kinds(h, 'identity.unlinked')]);
    expect(text).not.toContain('uid-secret');
    expect(text).not.toContain('@');
  });
});
