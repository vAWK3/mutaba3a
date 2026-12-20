import { describe, expect, it } from 'vitest';
import type { IdentityClaims, IdentityVerifier } from '../identity/token.js';
import { COOKIE, harness, json, person, read, SAME_ORIGIN, T0 } from './helpers/oauth-agent.js';

/** BAR-38 (ADR-541, ADR-711 d5): Sign in with Barmajiyat Identity, against a fake Identity (tokens are keys of a map). */

function setup() {
  const tokens = new Map<string, IdentityClaims>();
  const verifier: IdentityVerifier = { verify: async (t) => tokens.get(t) ?? null };
  const h = harness({ app: { identityVerifier: verifier } });
  const identity = (uid: string, extra: Partial<IdentityClaims> = {}) => {
    const token = `token-for-${uid}-`.padEnd(24, 'x');
    tokens.set(token, { uid, email: null, emailVerified: false, authTime: null, ...extra });
    return token;
  };
  const signIn = (idToken: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = SAME_ORIGIN) => h.app.request('/v1/auth/identity', json({ idToken, ...extra }, headers));
  const link = (idToken: string, body: Record<string, unknown>, headers: Record<string, string> = SAME_ORIGIN) => h.app.request('/v1/auth/identity/link', json({ idToken, ...body }, headers));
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
    expect(await read(res)).toEqual({ state: 'needs_link' });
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
    const claims = { email, emailVerified: true, authTime: fresh(), ...o.claims };
    const res = await link(identity('uid-1', claims), { email });
    expect(res.status).toBe(401);
    expect(await h.store.barmajiyatIdentities.findByUid('uid-1')).toBeNull();
  });
});
