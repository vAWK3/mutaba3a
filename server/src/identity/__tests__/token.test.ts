import { exportJWK, generateKeyPair, createLocalJWKSet, createRemoteJWKSet, errors, SignJWT, type JWTVerifyGetKey } from 'jose';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { beforeAll, describe, expect, it } from 'vitest';
import { createIdentityVerifier, IdentityUnavailable, isSignInWithin, LINK_SIGN_IN_MS, FRESH_SIGN_IN_MS, strengthOf } from '../token.js';
import { VECTORS_PATH } from '../../scripts/team-contract.js';

type RsKeys = Awaited<ReturnType<typeof generateKeyPair>>;

/** MUT-1753 AC3, AC4, AC10 (T10): RS256 only, a key set that can't be read is not a bad token, and the authenticator app's claim. */
const PROJECT = 'identity-test';
let rs: RsKeys;
let keys: JWTVerifyGetKey;
beforeAll(async () => {
  rs = (await generateKeyPair('RS256', { extractable: true }));
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(rs.publicKey)), kid: 'k1' }] });
});
const sign = (claims: Record<string, unknown> = {}, o: { alg?: string; key?: RsKeys['privateKey'] | Uint8Array; issuer?: string; audience?: string; kid?: string; exp?: string } = {}) =>
  new SignJWT({ email: 'a@studio.example', email_verified: true, auth_time: Math.floor(Date.now() / 1000), ...claims })
    .setProtectedHeader({ alg: o.alg ?? 'RS256', kid: o.kid ?? 'k1' }).setSubject('uid-1').setIssuedAt()
    .setIssuer(o.issuer ?? `https://securetoken.google.com/${PROJECT}`).setAudience(o.audience ?? PROJECT).setExpirationTime(o.exp ?? '1h').sign(o.key ?? rs.privateKey);
const verifier = (k: JWTVerifyGetKey = keys) => createIdentityVerifier({ projectId: PROJECT, keys: k });

describe('a token that was checked', () => {
  it('reads the claims of a good one', async () => {
    expect(await verifier().verify(await sign())).toMatchObject({ uid: 'uid-1', email: 'a@studio.example', emailVerified: true });
  });

  it('is null when forged, foreign, expired or malformed', async () => {
    const other = (await generateKeyPair('RS256'));
    const bad = [await sign({}, { key: other.privateKey }), await sign({}, { issuer: 'https://securetoken.google.com/other' }), await sign({}, { audience: 'other' }), await sign({}, { exp: '-1h' }), await sign({}, { kid: 'unknown' }), 'not-a-token'];
    for (const token of bad) expect(await verifier().verify(token)).toBeNull();
  });

  it('is null for any algorithm but RS256, even with a key the set would give', async () => {
    const secret = new Uint8Array(32).fill(7);
    expect(await verifier(async () => secret).verify(await sign({}, { alg: 'HS256', key: secret }))).toBeNull();
    const es = (await generateKeyPair('ES256'));
    expect(await verifier(async () => es.publicKey).verify(await sign({}, { alg: 'ES256', key: es.privateKey }))).toBeNull();
  });
});

describe('a token that could not be checked', () => {
  it.each([
    ['the network fails', () => new TypeError('fetch failed')],
    ['the fetch times out', () => new errors.JWKSTimeout()],
    ['the key set is not one', () => new errors.JWKSInvalid()],
  ])('throws IdentityUnavailable when %s', async (_name, error) => {
    await expect(verifier(async () => { throw error(); }).verify(await sign())).rejects.toBeInstanceOf(IdentityUnavailable);
  });

  it.each([[500, 'nope'], [200, 'not json'], [200, '{"no":"keys"}']])('throws IdentityUnavailable when the key address answers %i %s', async (status, body) => {
    const server = createServer((_req, res) => { res.statusCode = status; res.end(body); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    try {
      const remote = createRemoteJWKSet(new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`));
      await expect(verifier(remote).verify(await sign())).rejects.toBeInstanceOf(IdentityUnavailable);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe('the second factor claim (G7)', () => {
  it('an authenticator app at Barmajiyat arrives as firebase.sign_in_second_factor', async () => {
    expect((await verifier().verify(await sign({ firebase: { sign_in_second_factor: 'totp' } })))!.secondFactor).toBe('totp');
    expect((await verifier().verify(await sign({ second_factor: 'email' })))!.secondFactor).toBe('email');
    expect((await verifier().verify(await sign({ firebase: { sign_in_second_factor: 'phone' } })))!.secondFactor).toBeUndefined();
    expect((await verifier().verify(await sign({ firebase: 'x' })))!.secondFactor).toBeUndefined();
  });
});

describe('a strong sign-in (BAR-221): the same answers as the Team service', () => {
  const file = JSON.parse(readFileSync(VECTORS_PATH, 'utf8')) as { vectors: Array<{ name: string; claims: Record<string, unknown>; strong: boolean }> };
  it('has all 15 vendored cases', () => {
    expect(file.vectors).toHaveLength(15);
  });
  it.each(file.vectors.map((v) => [v.name, v] as const))('%s', async (_name, { claims, strong }) => {
    const { sub: _sub, ...rest } = claims;
    void _sub;
    const read = await verifier().verify(await sign(rest));
    expect(strengthOf(read!) !== 'none').toBe(strong);
  });
});

describe('how old the sign-in is', () => {
  const now = new Date('2026-12-26T09:00:00Z');
  const claims = (msAgo: number | null) => ({ uid: 'u', email: null, emailVerified: false, authTime: msAgo === null ? null : new Date(now.getTime() - msAgo) });
  it('counts from the real sign-in, with a minute of clock skew, and an undated one is old', () => {
    expect(isSignInWithin(claims(FRESH_SIGN_IN_MS), now, FRESH_SIGN_IN_MS)).toBe(true);
    expect(isSignInWithin(claims(FRESH_SIGN_IN_MS + 1), now, FRESH_SIGN_IN_MS)).toBe(false);
    expect(isSignInWithin(claims(LINK_SIGN_IN_MS), now, LINK_SIGN_IN_MS)).toBe(true);
    expect(isSignInWithin(claims(-60_000), now, FRESH_SIGN_IN_MS)).toBe(true);
    expect(isSignInWithin(claims(-60_001), now, FRESH_SIGN_IN_MS)).toBe(false);
    expect(isSignInWithin(claims(null), now, LINK_SIGN_IN_MS)).toBe(false);
  });
});
