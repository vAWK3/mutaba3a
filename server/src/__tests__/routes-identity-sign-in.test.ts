import { describe, expect, it } from 'vitest';
import type { CodeSend, CodeVerdict } from '../identity/email-code-client.js';
import type { IdentityClaims, IdentityVerifier } from '../identity/token.js';
import { defaultSelfServiceOptions } from '../routes/self-service.js';
import { COOKIE, harness, json, person, read, SAME_ORIGIN, T0 } from './helpers/oauth-agent.js';

/** BAR-38 (ADR-541, ADR-711 d5): Sign in with Barmajiyat Identity, against a fake Identity (tokens are keys of a map). */

function setup() {
  const tokens = new Map<string, IdentityClaims>();
  const verifier: IdentityVerifier = { verify: async (t) => tokens.get(t) ?? null };
  const h = harness({ app: { identityVerifier: verifier, selfService: { ...defaultSelfServiceOptions(), signupEnabled: true, openSignup: true } } });
  const identity = (uid: string, extra: Partial<IdentityClaims> = {}) => {
    const token = `token-for-${uid}-`.padEnd(24, 'x');
    tokens.set(token, { uid, email: null, emailVerified: false, authTime: T0, ...extra });
    return token;
  };
  const signIn = (idToken: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = SAME_ORIGIN) => h.app.request('/v1/auth/identity', json({ idToken, ...extra }, headers));
  /** As the portal links: a password goes with the verified Barmajiyat address the person confirmed (ADR-810). */
  const link = (idToken: string, body: Record<string, unknown>, headers: Record<string, string> = SAME_ORIGIN) => {
    const claims = tokens.get(idToken);
    const confirmed = body.password !== undefined && body.client !== 'app' && claims ? `${claims.uid}@barmajiyat.example` : null;
    if (claims && confirmed) tokens.set(idToken, { ...claims, email: confirmed, emailVerified: true });
    return h.app.request('/v1/auth/identity/link', json({ idToken, ...(confirmed ? { barmajiyatEmail: confirmed } : {}), ...body }, headers));
  };
  const emailOf = async (userId: string) => (await h.store.users.getById(userId))!.email;
  const verify = (userId: string) => ((h.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people.get(userId)!.emailVerifiedAt = h.now());
  return { h, identity, signIn, link, emailOf, verify };
}

describe('sign in with Barmajiyat Identity', () => {
  it('is off (404) until an Identity verifier is configured', async () => {
    const h = harness();
    expect((await h.app.request('/v1/auth/identity', json({ idToken: 'x'.repeat(30) }, SAME_ORIGIN))).status).toBe(404);
  });

  it('refuses a token Identity does not vouch for', async () => {
    const { signIn } = setup();
    const res = await signIn('forged-token-'.padEnd(30, 'x'));
    expect(res.status).toBe(401);
    expect((await read(res)).error.details).toMatchObject({ reason: 'TOKEN_INVALID' });
  });

  it('an unlinked uid gets needs_link and nothing is created', async () => {
    const { h, identity, signIn } = setup();
    const res = await signIn(identity('uid-1'));
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ state: 'needs_link', email: null, emailVerified: false, accountExists: false });
    expect(await h.store.barmajiyatIdentities.findByUid('uid-1')).toBeNull();
  });

  it('a web call from another origin is refused', async () => {
    const { identity, signIn } = setup();
    expect((await signIn(identity('uid-1'), {}, {})).status).not.toBe(200);
  });
});

describe('linking by proof of control (ADR-711 d5)', () => {
  it('the old account’s password links the uid, signs in, and the next sign-in needs no proof', async () => {
    const { h, identity, signIn, link, emailOf } = setup();
    const p = await person(h, { flag: false });
    const token = identity('uid-1');
    const res = await link(token, { email: await emailOf(p.userId), password: p.password });
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toContain(`${COOKIE}=`);
    expect((await read(res)).state).toBe('signed_in');
    expect(await h.store.barmajiyatIdentities.findByUid('uid-1')).toMatchObject({ userId: p.userId, proof: 'PASSWORD' });
    const again = await signIn(token);
    expect((await read(again)).state).toBe('signed_in');
    expect(again.headers.get('set-cookie')).toContain(`${COOKIE}=`);
  });

  it('the phone gets a device token', async () => {
    const { h, identity, link, emailOf } = setup();
    const p = await person(h, { flag: false });
    const body = await read(await link(identity('uid-1'), { email: await emailOf(p.userId), password: p.password, client: 'app' }, {}));
    expect(body.state).toBe('signed_in');
    expect(body.token).toMatch(/^mds_/);
  });

  it('a wrong password links nothing', async () => {
    const { h, identity, link, emailOf } = setup();
    const p = await person(h, { flag: false });
    const res = await link(identity('uid-1'), { email: await emailOf(p.userId), password: 'not-the-password-123' });
    expect(res.status).toBe(401);
    expect(await h.store.barmajiyatIdentities.findByUid('uid-1')).toBeNull();
  });

  it('an unknown email gets the same refusal as a wrong password', async () => {
    const { identity, link } = setup();
    const res = await link(identity('uid-1'), { email: 'nobody@studio.ps', password: 'whatever-it-is-123' });
    expect(res.status).toBe(401);
  });

  it('one uid belongs to one person: a second account cannot take it', async () => {
    const { h, identity, link, emailOf } = setup();
    const a = await person(h, { flag: false });
    const b = await person(h, { flag: false });
    expect((await link(identity('uid-1'), { email: await emailOf(a.userId), password: a.password })).status).toBe(200);
    const res = await link(identity('uid-1'), { email: await emailOf(b.userId), password: b.password });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'IDENTITY_UID_TAKEN' });
  });

  it('one person has one uid: a second uid cannot attach to the same account', async () => {
    const { h, identity, link, emailOf } = setup();
    const a = await person(h, { flag: false });
    expect((await link(identity('uid-1'), { email: await emailOf(a.userId), password: a.password })).status).toBe(200);
    const res = await link(identity('uid-2'), { email: await emailOf(a.userId), password: a.password });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ACCOUNT_ALREADY_LINKED' });
  });

  it('linking the same pair again is not an error', async () => {
    const { h, identity, link, emailOf } = setup();
    const a = await person(h, { flag: false });
    const token = identity('uid-1');
    expect((await link(token, { email: await emailOf(a.userId), password: a.password })).status).toBe(200);
    expect((await link(token, { email: await emailOf(a.userId), password: a.password })).status).toBe(200);
  });
});

describe('the mailbox proof', () => {
  const fresh = () => new Date(T0.getTime() - 60_000);

  it('works when both sides verified the same address and Identity sign-in is fresh', async () => {
    const { h, identity, link, emailOf, verify } = setup();
    const p = await person(h, { flag: false });
    verify(p.userId);
    const email = await emailOf(p.userId);
    const res = await link(identity('uid-1', { email, emailVerified: true, authTime: fresh() }), { email });
    expect(res.status).toBe(200);
    expect(await h.store.barmajiyatIdentities.findByUid('uid-1')).toMatchObject({ userId: p.userId, proof: 'EMAIL' });
  });

  it.each([
    ['MTB3A never verified the address', { mtb3aVerified: false, claims: { emailVerified: true } }],
    ['Identity did not verify the address', { mtb3aVerified: true, claims: { emailVerified: false } }],
    ['Identity sign-in is older than 10 minutes', { mtb3aVerified: true, claims: { emailVerified: true, authTime: new Date(T0.getTime() - 11 * 60_000) } }],
    ['the token has no sign-in time', { mtb3aVerified: true, claims: { emailVerified: true, authTime: null } }],
    ['the token’s email is a different address', { mtb3aVerified: true, claims: { emailVerified: true, email: 'someone.else@studio.ps' } }],
  ] as const)('is refused when %s', async (_name, o) => {
    const { h, identity, link, emailOf, verify } = setup();
    const p = await person(h, { flag: false });
    if (o.mtb3aVerified) verify(p.userId);
    const email = await emailOf(p.userId);
    const claims = { email, authTime: fresh(), ...o.claims };
    const res = await link(identity('uid-1', claims), { email });
    expect(res.status).toBe(401);
    expect(await h.store.barmajiyatIdentities.findByUid('uid-1')).toBeNull();
  });
});

describe('needs_link facts and the sign-up (ADR-720)', () => {
  it('tells a verified token the address and whether an MTB3A account has it; an unverified one learns nothing', async () => {
    const { h, identity, signIn, emailOf } = setup();
    const p = await person(h, { flag: false });
    const email = await emailOf(p.userId);
    expect(await read(await signIn(identity('u-1', { email, emailVerified: true })))).toEqual({ state: 'needs_link', email, emailVerified: true, accountExists: true });
    expect(await read(await signIn(identity('u-2', { email: 'new.person@studio.ps', emailVerified: true })))).toEqual({ state: 'needs_link', email: 'new.person@studio.ps', emailVerified: true, accountExists: false });
    expect(await read(await signIn(identity('u-3', { email, emailVerified: false })))).toEqual({ state: 'needs_link', email: null, emailVerified: false, accountExists: false });
  });

  const signup = (s: ReturnType<typeof setup>, token: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = SAME_ORIGIN) =>
    s.h.app.request('/v1/auth/identity/signup', json({ idToken: token, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', ...extra }, headers));

  it('makes an ACTIVE account with no chosen password from a verified address, links it and signs in', async () => {
    const s = setup();
    const res = await signup(s, s.identity('uid-new', { email: 'New.Person@Studio.ps', emailVerified: true }));
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toContain(`${COOKIE}=`);
    const user = await s.h.store.users.findByEmail('new.person@studio.ps');
    expect(user).toMatchObject({ status: 'ACTIVE', passwordChosen: false });
    expect(user!.emailVerifiedAt).not.toBeNull();
    expect(await s.h.store.barmajiyatIdentities.findByUid('uid-new')).toMatchObject({ userId: user!.id, proof: 'EMAIL' });
    expect((await s.h.store.memberships.listByUser(user!.id)).length).toBe(1);
    const again = await s.signIn(s.identity('uid-new', { email: 'new.person@studio.ps', emailVerified: true }));
    expect((await read(again)).state).toBe('signed_in');
  });

  it('the phone gets a device token', async () => {
    const s = setup();
    const body = await read(await signup(s, s.identity('uid-new', { email: 'p@studio.ps', emailVerified: true }), { client: 'app' }, {}));
    expect(body.token).toMatch(/^mds_/);
  });

  it('refuses an unverified address', async () => {
    const s = setup();
    const res = await signup(s, s.identity('uid-new', { email: 'p@studio.ps', emailVerified: false }));
    expect(res.status).toBe(401);
    expect((await read(res)).error.details).toMatchObject({ reason: 'EMAIL_NOT_VERIFIED' });
    expect(await s.h.store.users.findByEmail('p@studio.ps')).toBeNull();
  });

  it('refuses when an MTB3A account has the address: link instead', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    const email = await s.emailOf(p.userId);
    const res = await signup(s, s.identity('uid-new', { email, emailVerified: true }));
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ACCOUNT_EXISTS' });
  });

  it('refuses a Barmajiyat account that is already linked', async () => {
    const s = setup();
    const token = s.identity('uid-new', { email: 'p@studio.ps', emailVerified: true });
    expect((await signup(s, token)).status).toBe(200);
    const res = await signup(s, token);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALREADY_LINKED' });
  });

  it('is off (404) without an Identity verifier and refuses another origin', async () => {
    const h = harness();
    expect((await h.app.request('/v1/auth/identity/signup', json({ idToken: 'x'.repeat(30), defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, SAME_ORIGIN))).status).toBe(404);
    const s = setup();
    expect((await signup(s, s.identity('u', { email: 'a@studio.ps', emailVerified: true }), {}, {})).status).not.toBe(200);
  });
});

describe('the email-code link proof', () => {
  function withCode(verdicts: { send?: CodeSend; verify?: (code: string) => CodeVerdict } = {}) {
    const sent: unknown[] = [];
    const emailCode = {
      send: async (uid: string, email: string, locale: string): Promise<CodeSend> => { sent.push({ uid, email, locale }); return verdicts.send ?? { sent: true, expiresAt: 'x', resendAfterSeconds: 60 }; },
      verify: async (_uid: string, code: string): Promise<CodeVerdict> => (verdicts.verify ? verdicts.verify(code) : code === '123456' ? { result: 'OK' } : { result: 'WRONG', attemptsLeft: 4 }),
    };
    const tokens = new Map<string, IdentityClaims>();
    const h = harness({ app: { identityVerifier: { verify: async (t) => tokens.get(t) ?? null }, emailCode } });
    const identity = (uid: string, extra: Partial<IdentityClaims> = {}) => { const t = `token-for-${uid}-`.padEnd(24, 'x'); tokens.set(t, { uid, email: null, emailVerified: false, authTime: T0, ...extra }); return t; };
    const post = (path: string, body: Record<string, unknown>) => h.app.request(path, json(body, SAME_ORIGIN));
    return { h, sent, identity, post };
  }
  async function verifiedPerson(h: ReturnType<typeof withCode>['h']) {
    const p = await person(h, { flag: false });
    (h.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people.get(p.userId)!.emailVerifiedAt = h.now();
    return { p, email: (await h.store.users.getById(p.userId))!.email };
  }

  it('sends a code to the shared verified address, then links on the right code (a sign-in up to 30 minutes old will do)', async () => {
    const c = withCode();
    const { p, email } = await verifiedPerson(c.h);
    const token = c.identity('uid-1', { email, emailVerified: true, authTime: new Date(T0.getTime() - 29 * 60_000) });
    const sent = await c.post('/v1/auth/identity/link/code', { idToken: token, email });
    expect(sent.status).toBe(200);
    expect(await read(sent)).toEqual({ sent: true, resendAfterSeconds: 60 });
    expect(c.sent).toEqual([{ uid: 'uid-1', email, locale: expect.any(String) }]);
    const res = await c.post('/v1/auth/identity/link', { idToken: token, email, code: '123456' });
    expect(res.status).toBe(200);
    expect(await c.h.store.barmajiyatIdentities.findByUid('uid-1')).toMatchObject({ userId: p.userId, proof: 'EMAIL' });
  });

  it('a wrong code links nothing and says so', async () => {
    const c = withCode();
    const { email } = await verifiedPerson(c.h);
    const token = c.identity('uid-1', { email, emailVerified: true, authTime: T0 });
    const res = await c.post('/v1/auth/identity/link', { idToken: token, email, code: '000000' });
    expect(res.status).toBe(401);
    expect((await read(res)).error.details).toMatchObject({ reason: 'CODE_WRONG', attemptsLeft: 4 });
    expect(await c.h.store.barmajiyatIdentities.findByUid('uid-1')).toBeNull();
  });

  it('without a code the mailbox proof is refused while the code door is on', async () => {
    const c = withCode();
    const { email } = await verifiedPerson(c.h);
    const res = await c.post('/v1/auth/identity/link', { idToken: c.identity('uid-1', { email, emailVerified: true, authTime: T0 }), email });
    expect(res.status).toBe(401);
  });

  it('a locked code is a 429', async () => {
    const c = withCode({ verify: () => ({ result: 'LOCKED' }) });
    const { email } = await verifiedPerson(c.h);
    const res = await c.post('/v1/auth/identity/link', { idToken: c.identity('uid-1', { email, emailVerified: true, authTime: T0 }), email, code: '123456' });
    expect(res.status).toBe(429);
  });

  it('the cooldown comes back as 429 with the wait', async () => {
    const c = withCode({ send: { sent: false, reason: 'COOLDOWN', retryAfterSeconds: 40 } });
    const { email } = await verifiedPerson(c.h);
    const res = await c.post('/v1/auth/identity/link/code', { idToken: c.identity('uid-1', { email, emailVerified: true }), email });
    expect(res.status).toBe(429);
    expect((await read(res)).error.details).toMatchObject({ reason: 'COOLDOWN', retryAfterSeconds: 40 });
  });

  it('an address the mail cannot reach is a 409, and one Barmajiyat says is not this account\u2019s is a plain refusal', async () => {
    const unreachable = withCode({ send: { sent: false, reason: 'ADDRESS_UNREACHABLE' } });
    const one = await verifiedPerson(unreachable.h);
    const res = await unreachable.post('/v1/auth/identity/link/code', { idToken: unreachable.identity('uid-1', { email: one.email, emailVerified: true }), email: one.email });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ADDRESS_UNREACHABLE' });
    const notOwned = withCode({ send: { sent: false, reason: 'EMAIL_NOT_OWNED' } });
    const two = await verifiedPerson(notOwned.h);
    expect((await notOwned.post('/v1/auth/identity/link/code', { idToken: notOwned.identity('uid-1', { email: two.email, emailVerified: true }), email: two.email })).status).toBe(401);
  });

  it('too many tries at the code is a 429 with the wait, and links nothing', async () => {
    const c = withCode({ verify: () => ({ result: 'RATE_LIMITED', retryAfterSeconds: 30 }) });
    const { email } = await verifiedPerson(c.h);
    const res = await c.post('/v1/auth/identity/link', { idToken: c.identity('uid-1', { email, emailVerified: true, authTime: T0 }), email, code: '123456' });
    expect(res.status).toBe(429);
    expect(await c.h.store.barmajiyatIdentities.findByUid('uid-1')).toBeNull();
  });

  it('sends nothing for an unverified or different address', async () => {
    const c = withCode();
    const { email } = await verifiedPerson(c.h);
    expect((await c.post('/v1/auth/identity/link/code', { idToken: c.identity('a', { email, emailVerified: false }), email })).status).toBe(401);
    expect((await c.post('/v1/auth/identity/link/code', { idToken: c.identity('b', { email: 'other@studio.ps', emailVerified: true }), email })).status).toBe(401);
    expect(c.sent).toEqual([]);
  });

  it('the code door is 404 without the email-code service', async () => {
    const s = setup();
    const p = await person(s.h, { flag: false });
    s.verify(p.userId);
    const email = await s.emailOf(p.userId);
    expect((await s.h.app.request('/v1/auth/identity/link/code', json({ idToken: s.identity('u', { email, emailVerified: true }), email }, SAME_ORIGIN))).status).toBe(404);
  });
});
