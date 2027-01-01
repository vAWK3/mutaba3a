import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { webauthnConfigOf } from '../auth/webauthn.js';
import type { PasskeyServiceClient } from '../identity/passkey-client.js';
import type { IdentityClaims, IdentityVerifier } from '../identity/token.js';
import { harness, json, person, read, SAME_ORIGIN } from './helpers/oauth-agent.js';

/**
 * BAR-77 (ADR-720, ADR-721): the passkey offer follows the Barmajiyat passkey count, the door follows the passkey
 * service's kill switch, and sign-ins and passkey ceremonies reach analytics as enums only.
 */
const WEBAUTHN = webauthnConfigOf({ rpId: 'localhost', origins: 'http://localhost:5173' });
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

function setup(service: { count?: number | null; door?: boolean } | null = { count: 0 }) {
  const tokens = new Map<string, IdentityClaims>();
  const verifier: IdentityVerifier = { verify: async (t) => tokens.get(t) ?? null };
  const sink = memoryServerEvents();
  const asked: string[] = [];
  const passkeyService: PasskeyServiceClient | null = service
    ? { count: async (uid) => { asked.push(uid); return service.count === undefined ? 0 : service.count; }, door: async () => service.door ?? true }
    : null;
  const h = harness({ app: { identityVerifier: verifier, webauthn: WEBAUTHN, passkeyService, serverEvents: sink } });
  const token = (uid: string, extra: Partial<IdentityClaims> = {}) => {
    const t = `token-for-${uid}-`.padEnd(24, 'x');
    tokens.set(t, { uid, email: null, emailVerified: false, authTime: h.now(), ...extra });
    return t;
  };
  return { h, token, sink, asked };
}
type Setup = ReturnType<typeof setup>;

async function linkedPerson(t: Setup, uid = 'uid-1') {
  const p = await person(t.h, { flag: false });
  const linked = await t.h.store.barmajiyatIdentities.link({ uid, userId: p.userId, proof: 'PASSWORD', at: t.h.now(), audit: [] });
  expect(linked.linked).toBe(true);
  return p;
}
const meOf = async (t: Setup, p: { cookie: Record<string, string> }) => (await read(await t.h.app.request('/v1/me', { headers: p.cookie }))).user;

describe('/v1/me: the passkey offer and the door', () => {
  it('says nothing about identity for a person with no Barmajiyat link, and never asks the service', async () => {
    const t = setup({ count: 0 });
    const p = await person(t.h, { flag: false });
    const user = await meOf(t, p);
    expect(user.identity).toBeUndefined();
    expect(user.passkeyPrompt.due).toBe(true);
    expect(t.asked).toEqual([]);
  });

  it('MUT-1784: names the verified Barmajiyat address once a sign-in showed it, and never an unverified one', async () => {
    const t = setup();
    const p = await linkedPerson(t);
    const signIn = (extra: Partial<IdentityClaims>) => t.h.app.request('/v1/auth/identity', json({ idToken: t.token('uid-1', extra), client: 'app' }));
    expect((await meOf(t, p)).identity.email).toBeUndefined();
    await signIn({ email: 'other@example.com', emailVerified: false });
    expect((await meOf(t, p)).identity.email).toBeUndefined();
    await signIn({ email: 'Me@Example.com', emailVerified: true });
    expect((await meOf(t, p)).identity.email).toBe('me@example.com');
  });

  it('a linked person with no Barmajiyat passkey keeps the offer and sees the count and the door', async () => {
    const t = setup({ count: 0, door: true });
    const p = await linkedPerson(t);
    const user = await meOf(t, p);
    expect(user.identity).toEqual({ passkeys: 0, passkeyDoor: true });
    expect(user.passkeyPrompt.due).toBe(true);
    expect(t.asked).toEqual(['uid-1']);
  });

  it('never offers when the account already has a Barmajiyat passkey', async () => {
    const t = setup({ count: 1 });
    const user = await meOf(t, await linkedPerson(t));
    expect(user.identity.passkeys).toBe(1);
    expect(user.passkeyPrompt.due).toBe(false);
  });

  it('an unknown count (the service is down) hides the offer and keeps the door on', async () => {
    const t = setup({ count: null });
    const user = await meOf(t, await linkedPerson(t));
    expect(user.identity).toEqual({ passkeys: null, passkeyDoor: true });
    expect(user.passkeyPrompt.due).toBe(false);
  });

  it('carries the kill switch', async () => {
    const t = setup({ count: 0, door: false });
    expect((await meOf(t, await linkedPerson(t))).identity.passkeyDoor).toBe(false);
  });

  it('a server with no passkey service hides the offer for a linked account: the count is unknown', async () => {
    const t = setup(null);
    const user = await meOf(t, await linkedPerson(t));
    expect(user.identity).toEqual({ passkeys: null, passkeyDoor: true });
    expect(user.passkeyPrompt.due).toBe(false);
  });

  it('a server with no passkey service keeps the offer for a person with no link', async () => {
    const t = setup(null);
    const user = await meOf(t, await person(t.h, { flag: false }));
    expect(user.identity).toBeUndefined();
    expect(user.passkeyPrompt.due).toBe(true);
  });
});

describe('GET /v1/self-service: the door switch', () => {
  const doors = async (t: Setup) => read(await t.h.app.request('/v1/self-service'));
  it('is present with the switch and false when the service turns the door off', async () => {
    expect((await doors(setup({ door: true }))).barmajiyatPasskeyDoor).toBe(true);
    expect((await doors(setup({ door: false }))).barmajiyatPasskeyDoor).toBe(false);
  });
  it('is absent without a passkey service', async () => {
    expect((await doors(setup(null))).barmajiyatPasskeyDoor).toBeUndefined();
  });
});

describe('signed_in', () => {
  it('a password sign-in on the web says method password, client web, and nothing else', async () => {
    const t = setup();
    await person(t.h, { flag: false });
    expect(t.sink.events.filter((e) => e.name === 'signed_in')).toEqual([{ name: 'signed_in', properties: { method: 'password', platform: 'web' } }]);
    expect(t.sink.events.some((e) => e.name === 'passkey_sign_in_success')).toBe(false);
  });

  it('a Barmajiyat sign-in says barmajiyat, or barmajiyat_passkey when the token came from a passkey, and counts the passkey success', async () => {
    const t = setup();
    const p = await linkedPerson(t);
    const before = t.sink.events.length;
    const plain = await t.h.app.request('/v1/auth/identity', json({ idToken: t.token('uid-1') }, { ...SAME_ORIGIN, 'user-agent': SAFARI }));
    expect(plain.status).toBe(200);
    const viaPasskey = await t.h.app.request('/v1/auth/identity', json({ idToken: t.token('uid-1', { authMethod: 'passkey' }), client: 'app' }, { 'user-agent': CHROME }));
    expect(viaPasskey.status).toBe(200);
    expect(t.sink.events.slice(before)).toEqual([
      { name: 'signed_in', properties: { method: 'barmajiyat', platform: 'web' } },
      { name: 'signed_in', properties: { method: 'barmajiyat_passkey', platform: 'app' } },
      { name: 'passkey_sign_in_success', properties: { method: 'barmajiyat_passkey', platform: 'app', browser_family: 'chrome' } },
    ]);
    expect(p.userId).toBeTruthy();
  });

  it('a phone sign-in names its os from X-App-Platform (MUT-1918)', async () => {
    const t = setup();
    await linkedPerson(t);
    const before = t.sink.events.length;
    const android = await t.h.app.request('/v1/auth/identity', json({ idToken: t.token('uid-1', { authMethod: 'passkey' }), client: 'app' }, { 'user-agent': CHROME, 'x-app-platform': 'android', 'x-app-build': '999' }));
    expect(android.status).toBe(200);
    expect(t.sink.events.slice(before)).toEqual([
      { name: 'signed_in', properties: { method: 'barmajiyat_passkey', platform: 'app', os: 'android' } },
      { name: 'passkey_sign_in_success', properties: { method: 'barmajiyat_passkey', platform: 'app', os: 'android', browser_family: 'chrome' } },
    ]);
  });

  it('a refused or two-step-pending sign-in sends no signed_in', async () => {
    const t = setup();
    const before = t.sink.events.length;
    expect((await t.h.app.request('/v1/auth/identity', json({ idToken: 'forged-token-'.padEnd(30, 'x') }, SAME_ORIGIN))).status).toBe(401);
    expect(t.sink.events.length).toBe(before);
  });
});

describe('POST /v1/auth/identity/passkey-ceremony', () => {
  const report = (t: Setup, body: unknown, headers: Record<string, string> = { ...SAME_ORIGIN, 'user-agent': CHROME }) => t.h.app.request('/v1/auth/identity/passkey-ceremony', json(body, headers));

  it('turns a cancel, a failure and a fallback into enum-only events with the browser family', async () => {
    const t = setup();
    expect((await report(t, { outcome: 'cancelled' })).status).toBe(204);
    expect((await report(t, { outcome: 'failed', reason: 'refused' })).status).toBe(204);
    expect((await report(t, { outcome: 'fallback_used', reason: 'related_origins' }, { ...SAME_ORIGIN, 'user-agent': SAFARI })).status).toBe(204);
    expect(t.sink.events).toEqual([
      { name: 'passkey_sign_in_cancelled', properties: { browser_family: 'chrome' } },
      { name: 'passkey_sign_in_unfinished', properties: { reason: 'refused', browser_family: 'chrome' } },
      { name: 'passkey_fallback_used', properties: { reason: 'related_origins', browser_family: 'safari' } },
    ]);
  });

  it('BAR-55: the phone reports its own, with its platform and which phone, and no portal origin', async () => {
    const t = setup();
    expect((await report(t, { outcome: 'cancelled', client: 'app' }, { 'x-app-platform': 'ios' })).status).toBe(204);
    expect((await report(t, { outcome: 'failed', reason: 'network', client: 'app' }, { 'x-app-platform': 'android' })).status).toBe(204);
    expect(t.sink.events).toEqual([
      { name: 'passkey_sign_in_cancelled', properties: { browser_family: 'other', platform: 'app', os: 'ios' } },
      { name: 'passkey_sign_in_unfinished', properties: { reason: 'network', browser_family: 'other', platform: 'app', os: 'android' } },
    ]);
    expect((await report(t, { outcome: 'cancelled', client: 'web' }, {})).status).toBe(403);
  });

  it('takes nothing but the contract: an unknown reason or an extra field is refused', async () => {
    const t = setup();
    expect((await report(t, { outcome: 'failed', reason: 'free text' })).status).toBe(422);
    expect((await report(t, { outcome: 'cancelled', email: 'a@b.ps' })).status).toBe(422);
    expect(t.sink.events).toEqual([]);
  });

  it('is for the portal itself, and off with Sign in with Barmajiyat', async () => {
    const t = setup();
    expect((await report(t, { outcome: 'cancelled' }, {})).status).toBe(403);
    const off = harness();
    expect((await off.app.request('/v1/auth/identity/passkey-ceremony', json({ outcome: 'cancelled' }, SAME_ORIGIN))).status).toBe(404);
  });
});

