import { describe, expect, it } from 'vitest';
import { barmajiyatDoorOf, doorCovers, DOOR_OPEN_ENDPOINTS, type BarmajiyatDoor } from '../auth/barmajiyat-door.js';
import { ADMIN, identityApp, json, PASSWORD, provisionPerson, read, refusal, SAME_ORIGIN, type IdentityApp, type Loose, type TestPerson } from './helpers/identity-app.js';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { connect, harness, initialize, person as agentPerson } from './helpers/oauth-agent.js';

/** Basel, 2026-12-30: nobody uses MTB3A without a Barmajiyat account (BARMAJIYAT_REQUIRED). One test per rule. */
const setup = (over: Partial<BarmajiyatDoor> = {}, app: Loose = {}) => {
  const door: BarmajiyatDoor = { required: true, ...over };
  return { door, h: identityApp({ app: { barmajiyatDoor: door, ...app } }) };
};
type Headers = Record<string, string>;
const cookieOf = (res: Response) => `mut_session=${/mut_session=([^;]*)/.exec(res.headers.get('set-cookie') ?? '')?.[1] ?? ''}`;
async function portal(h: IdentityApp, p: TestPerson): Promise<Headers> {
  const res = await h.post('/v1/sessions', { email: p.email, password: PASSWORD });
  expect(res.status).toBe(201);
  return { cookie: cookieOf(res), ...SAME_ORIGIN };
}
async function phone(h: IdentityApp, p: TestPerson): Promise<Headers> {
  const res = await h.app.request('/v1/device-sessions', json({ email: p.email, password: PASSWORD }));
  expect(res.status).toBe(201);
  return { authorization: `Bearer ${(await read(res)).token}` };
}
const get = (h: IdentityApp, path: string, headers: Headers) => h.app.request(path, { headers });
const linkHere = (h: IdentityApp, headers: Headers, idToken: string, extra: Record<string, unknown> = {}) => h.app.request('/v1/me/barmajiyat-link', json({ idToken, ...extra }, headers));
/** The password, with the Barmajiyat address the person was shown and confirmed. */
const withPassword = (password: string, barmajiyatEmail = elsewhere.email) => ({ password, barmajiyatEmail });
const profilesOf = async (h: IdentityApp, headers: Headers) => ((await read(await get(h, '/v1/me', headers))).profiles as Loose[]).map((x) => x.id as string).sort();
const mine = (p: TestPerson) => ({ email: p.email, emailVerified: true });
const elsewhere = { email: 'someone@else.example', emailVerified: true };
const BOOKS = '/v1/entries';

describe('switch off: nothing changes', () => {
  it.each([['no setting', undefined], ['off', { required: false }], ['off with builds', { required: false, iosFromBuild: 1, androidFromBuild: 1 }]] as const)('%s: an unlinked person reads and writes as before and /v1/me names nothing new', async (_name, door) => {
    const h = identityApp(door ? { app: { barmajiyatDoor: door } } : {});
    const p = await provisionPerson(h);
    for (const headers of [await portal(h, p), { ...(await phone(h, p)), 'x-app-platform': 'ios', 'x-app-build': '99' }]) {
      expect((await get(h, BOOKS, headers)).status).toBe(200);
      expect(await read(await get(h, '/v1/me', headers))).not.toHaveProperty('barmajiyatRequired');
      expect((await h.app.request('/v1/me/locale', { ...json({ locale: 'he' }, headers), method: 'PATCH' })).status).toBe(200);
    }
  });
});

describe('the portal', () => {
  it('a session that was already open is asked on its next request, and works again when the switch goes off', async () => {
    const { h, door } = setup({ required: false });
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    expect((await get(h, BOOKS, open)).status).toBe(200);
    door.required = true;
    expect(await refusal(await get(h, BOOKS, open), 403)).toMatchObject({ code: 'BARMAJIYAT_LINK_REQUIRED' });
    expect((await read(await get(h, '/v1/me', open))).barmajiyatRequired).toBe(true);
    door.required = false;
    expect((await get(h, BOOKS, open)).status).toBe(200);
  });

  it('a linked person never sees it, in Me or in a refusal', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    await h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: p.id, proof: 'EMAIL', at: h.now(), audit: [] });
    const open = await portal(h, p);
    expect((await get(h, BOOKS, open)).status).toBe(200);
    expect(await read(await get(h, '/v1/me', open))).not.toHaveProperty('barmajiyatRequired');
    expect(await read(await h.signIn(h.token('uid-1')))).not.toHaveProperty('me.barmajiyatRequired');
  });

  it('the sign-in’s own answer says it, so the first screen is right', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const res = await h.post('/v1/sessions', { email: p.email, password: PASSWORD });
    expect((await read(res)).barmajiyatRequired).toBe(true);
  });

  it('a portal session can’t pass as an old phone', async () => {
    const { h } = setup();
    const open = { ...(await portal(h, await provisionPerson(h))), 'x-app-platform': 'ios', 'x-app-build': '1' };
    expect((await refusal(await get(h, BOOKS, open), 403)).code).toBe('BARMAJIYAT_LINK_REQUIRED');
  });

  it('open while owed: signing out, downloading the records, closing the account and keeping it', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    const [profile] = await profilesOf(h, open);
    const file = await get(h, '/v1/records-export', { ...open, 'x-mutaba3a-profile': profile! });
    expect(file.status).toBe(200);
    await file.text();
    expect((await h.app.request('/v1/me/closure', json({ password: PASSWORD }, open))).status).toBeLessThan(300);
    expect((await h.app.request('/v1/me/closure', { method: 'DELETE', headers: open })).status).toBeLessThan(300);
    expect((await h.app.request('/v1/sessions/current', { method: 'DELETE', headers: open })).status).toBe(204);
  });

  it('every other route a person can call, their profiles’ included, is refused before it reads anything, on the portal and the phone', async () => {
    const { h } = setup({ iosFromBuild: 60, androidFromBuild: 60 });
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    const [profile] = await profilesOf(h, open);
    const surfaces = { session: open, deviceSession: { ...(await phone(h, p)), 'x-app-platform': 'ios', 'x-app-build': '60' } };
    const doc = await read(await h.app.request('/openapi.json'));
    const passed: Record<string, unknown> = {};
    let asked = 0;
    let hidden = 0;
    for (const [path, item] of Object.entries(doc.paths as Loose)) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
        const security = ((item as Loose)[method]?.security ?? []) as Loose[];
        const endpoint = `${method.toUpperCase()} ${path}`;
        if (DOOR_OPEN_ENDPOINTS.has(endpoint.replace(/\{([^}]+)\}/g, ':$1'))) continue;
        for (const [scheme, headers] of Object.entries(surfaces)) {
          if (!security.some((s) => scheme in s)) continue;
          asked++;
          const sent = { ...headers, 'content-type': 'application/json', 'idempotency-key': 'door-sweep-key', 'if-match': '1', 'x-mutaba3a-profile': profile! };
          const call = (as: Headers) => h.app.request(path.replace(/\{[^}]+\}/g, '0b9a1c5e-5a55-4a3c-9d0e-6f1d2c3b4a5f'), { method: method.toUpperCase(), headers: as, ...(method === 'get' || method === 'delete' ? {} : { body: '{}' }) });
          const res = await call(sent);
          const code = ((await res.json().catch(() => ({}))) as Loose).error?.code;
          if (code === 'BARMAJIYAT_LINK_REQUIRED') continue;
          // A 404 is fine only where the feature's own switch is off here, which answers before anyone is asked who they are: a
          // stranger gets it too. A 404 that only a signed-in person gets would mean the route was reached.
          const stranger: Headers = Object.fromEntries(Object.entries(sent as Headers).filter(([name]) => name !== 'cookie' && name !== 'authorization'));
          if (res.status === 404 && (await call(stranger)).status === 404) hidden++;
          else passed[`${scheme} ${endpoint}`] = { status: res.status, code };
        }
      }
    }
    expect(passed).toEqual({});
    expect(asked - hidden).toBeGreaterThan(400);
  });
});

describe('the phone', () => {
  it.each([
    ['the build that has the screen', { 'x-app-platform': 'ios', 'x-app-build': '60' }, 403],
    ['a newer one', { 'x-app-platform': 'ios', 'x-app-build': '61' }, 403],
    ['an older one', { 'x-app-platform': 'ios', 'x-app-build': '59' }, 200],
    ['a platform with no build set', { 'x-app-platform': 'android', 'x-app-build': '99' }, 200],
    ['a build that is not a number', { 'x-app-platform': 'ios', 'x-app-build': 'dev' }, 200],
    ['a phone that names nothing', {}, 200],
  ] as const)('%s', async (_name, build, status) => {
    const { h } = setup({ iosFromBuild: 60 });
    const headers = { ...(await phone(h, await provisionPerson(h))), ...build };
    expect((await get(h, BOOKS, headers)).status).toBe(status);
    expect((await read(await get(h, '/v1/me', headers))).barmajiyatRequired).toBe(status === 403 ? true : undefined);
  });

  it('can link itself', async () => {
    const { h } = setup({ iosFromBuild: 60 });
    const p = await provisionPerson(h);
    const headers = { ...(await phone(h, p)), 'x-app-platform': 'ios', 'x-app-build': '60' };
    expect((await linkHere(h, headers, h.token('uid-1', mine(p)))).status).toBe(200);
    expect((await get(h, BOOKS, headers)).status).toBe(200);
  });
});

describe('linking the account that is signed in', () => {
  it('A: the same verified address: linked, the same account and businesses, and the door opens', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    const before = await profilesOf(h, open);
    h.advance(90);
    const body = await read(await linkHere(h, open, h.token('uid-1', mine(p))));
    expect(body.user.id).toBe(p.id);
    expect(body).not.toHaveProperty('barmajiyatRequired');
    expect(await profilesOf(h, open)).toEqual(before);
    expect((await get(h, BOOKS, open)).status).toBe(200);
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1', proof: 'EMAIL' });
  });

  it('B: another address: asks for this account’s password, then links the same account', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    const token = h.token('uid-1', elsewhere);
    const asked = await linkHere(h, open, token);
    expect(asked.status).toBe(403);
    expect((await read(asked)).error).toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED', details: { reason: 'PASSWORD_NEEDED', barmajiyatEmail: elsewhere.email } });
    expect((await refusal(await linkHere(h, open, token, withPassword('not it at all')), 403)).code).toBe('CURRENT_PASSWORD_WRONG');
    expect(await h.linkOf(p.id)).toBeNull();
    expect((await read(await linkHere(h, open, token, withPassword(PASSWORD)))).user.id).toBe(p.id);
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1', proof: 'PASSWORD' });
    expect(await h.store.users.findByEmail(elsewhere.email)).toBeNull();
  });

  it('C: signing in later through Barmajiyat lands in this account, never a new one', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    await linkHere(h, await portal(h, p), h.token('uid-1', elsewhere), withPassword(PASSWORD));
    const body = await read(await h.signIn(h.token('uid-1', elsewhere)));
    expect(body).toMatchObject({ state: 'signed_in', me: { user: { id: p.id } } });
  });

  it('an identity that is another account’s: refused, and neither account changes', async () => {
    const { h } = setup();
    const [p, other] = [await provisionPerson(h), await provisionPerson(h)];
    await h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: other.id, proof: 'EMAIL', at: h.now(), audit: [] });
    expect(await refusal(await linkHere(h, await portal(h, p), h.token('uid-1', mine(p))), 409)).toEqual({ code: 'CONFLICT', reason: 'IDENTITY_UID_TAKEN' });
    expect(await h.linkOf(p.id)).toBeNull();
    expect(await h.linkOf(other.id)).toMatchObject({ uid: 'uid-1' });
  });

  it('an account that already has another Barmajiyat account keeps it', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    await h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: p.id, proof: 'EMAIL', at: h.now(), audit: [] });
    expect(await refusal(await linkHere(h, await portal(h, p), h.token('uid-2', mine(p)), { password: PASSWORD }), 409)).toEqual({ code: 'CONFLICT', reason: 'ACCOUNT_ALREADY_LINKED' });
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1' });
  });

  it('the person is told once; the same link again changes nothing', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    for (let i = 0; i < 2; i++) expect((await linkHere(h, open, h.token('uid-1', mine(p)))).status).toBe(200);
    expect(h.outbox.list({ to: p.email }).filter((m) => m.template === 'security-alert' && /Barmajiyat/.test(m.subject))).toHaveLength(1);
    expect(h.authEvents().filter((e) => e.kind === 'identity.linked')).toHaveLength(1);
  });

  it('Barmajiyat out of reach is a 503, and nothing is written; a linked person’s open session still works', async () => {
    const { h } = setup();
    const [p, linked] = [await provisionPerson(h), await provisionPerson(h)];
    await h.store.barmajiyatIdentities.link({ uid: 'uid-9', userId: linked.id, proof: 'EMAIL', at: h.now(), audit: [] });
    const [open, theirs] = [await portal(h, p), await portal(h, linked)];
    const token = h.token('uid-1', mine(p));
    h.keysDown.value = true;
    expect((await refusal(await linkHere(h, open, token), 503)).code).toBe('SERVICE_UNAVAILABLE');
    expect(await h.linkOf(p.id)).toBeNull();
    expect((await get(h, BOOKS, theirs)).status).toBe(200);
  });
});

describe('attacks', () => {
  it.each([['a moment', 0], ['hours', 100]])('a stolen session, %s old, cannot link the thief’s own Barmajiyat account', async (_age, minutes) => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const stolen = await portal(h, p);
    h.advance(minutes);
    expect((await refusal(await linkHere(h, stolen, h.token('uid-thief', elsewhere)), 403)).code).toBe('RECENT_SIGN_IN_REQUIRED');
    expect(await h.linkOf(p.id)).toBeNull();
    expect(h.authEvents().filter((e) => e.kind === 'identity.link_refused').at(-1)).toMatchObject({ outcome: 'password_needed' });
  });

  it('a shared computer: a colleague’s Barmajiyat address nobody confirmed connects nothing, and the password isn’t even checked', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    const colleague = h.token('uid-colleague', { email: 'colleague@studio.example', emailVerified: true });
    for (const extra of [{ password: PASSWORD }, withPassword(PASSWORD), { password: 'wrong' }]) {
      const res = await linkHere(h, open, colleague, extra);
      expect(res.status).toBe(403);
      expect((await read(res)).error.details).toEqual({ reason: 'PASSWORD_NEEDED', barmajiyatEmail: 'colleague@studio.example' });
    }
    expect(await h.linkOf(p.id)).toBeNull();
    expect((await linkHere(h, open, h.token('uid-1', elsewhere), withPassword(PASSWORD, ' Someone@Else.example '))).status).toBe(200);
    expect(await h.linkOf(p.id)).toMatchObject({ uid: 'uid-1' });
  });

  it('one Barmajiyat account gets 10 tries an hour there, whoever asks; the next hour starts over', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    for (let i = 0; i < 10; i++) expect((await linkHere(h, open, h.token('uid-1', elsewhere))).status).toBe(403);
    const refused = await linkHere(h, open, h.token('uid-1', elsewhere), withPassword(PASSWORD));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await h.linkOf(p.id)).toBeNull();
    expect((await linkHere(h, open, h.token('uid-2', elsewhere))).status).toBe(403);
    h.advance(61);
    expect((await linkHere(h, open, h.token('uid-1', elsewhere), withPassword(PASSWORD))).status).toBe(200);
  });

  it('guessing the password there locks the account as sign-in does', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const stolen = await portal(h, p);
    for (let i = 0; i < 12; i++) await linkHere(h, stolen, h.token(`uid-t${i}`, elsewhere), withPassword(`guess number ${i}`));
    expect((await linkHere(h, stolen, h.token('uid-last', elsewhere), withPassword(PASSWORD))).status).toBe(403);
    expect(await h.linkOf(p.id)).toBeNull();
  });

  it('an address Barmajiyat has not confirmed proves nothing, with or without the password', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    for (const extra of [{}, withPassword(PASSWORD, p.email)]) {
      expect(await refusal(await linkHere(h, open, h.token('uid-1', { email: p.email, emailVerified: false }), extra), 422)).toEqual({ code: 'VALIDATION_FAILED', reason: 'EMAIL_NOT_VERIFIED' });
    }
    expect(await h.linkOf(p.id)).toBeNull();
  });

  it('an address MTB3A never confirmed is no mailbox proof', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    h.patch(p.id, { emailVerifiedAt: null });
    expect((await refusal(await linkHere(h, await portal(h, p), h.token('uid-1', mine(p))), 403)).code).toBe('RECENT_SIGN_IN_REQUIRED');
  });

  it('an old or forged Barmajiyat token is refused without ending the session', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    expect(await refusal(await linkHere(h, open, h.token('uid-1', { ...mine(p), ageMinutes: 11 })), 422)).toMatchObject({ reason: 'TOKEN_STALE' });
    expect(await refusal(await linkHere(h, open, h.token('uid-1', { ...elsewhere, ageMinutes: 31 }), withPassword(PASSWORD)), 422)).toMatchObject({ reason: 'TOKEN_STALE' });
    expect(await refusal(await linkHere(h, open, 'x'.repeat(40)), 422)).toMatchObject({ reason: 'TOKEN_INVALID' });
    expect((await get(h, '/v1/me', open)).status).toBe(200);
  });

  it('a request from another site is refused', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const { cookie } = await portal(h, p) as { cookie: string };
    for (const headers of [{ cookie }, { cookie, origin: 'https://evil.example' }]) {
      expect((await refusal(await linkHere(h, headers as Headers, h.token('uid-1', mine(p))), 403)).code).toBe('CROSS_SITE_REQUEST');
    }
    expect(await h.linkOf(p.id)).toBeNull();
  });

  it('two at once: one account takes the identity, one identity takes the account', async () => {
    const { h } = setup();
    const [a, b] = [await provisionPerson(h), await provisionPerson(h)];
    const [as, bs] = [await portal(h, a), await portal(h, b)];
    const one = await Promise.all([linkHere(h, as, h.token('uid-1', elsewhere), withPassword(PASSWORD)), linkHere(h, bs, h.token('uid-1', elsewhere), withPassword(PASSWORD))]);
    expect(one.map((r) => r.status).sort()).toEqual([200, 409]);
    const c = await provisionPerson(h);
    const cs = await portal(h, c);
    const two = await Promise.all([linkHere(h, cs, h.token('uid-2', mine(c))), linkHere(h, cs, h.token('uid-3', mine(c)))]);
    expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('an operator’s own session cannot link, and nobody links for somebody else: no session, no link', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    h.patch(p.id, { operatorAt: h.now() });
    expect(await refusal(await linkHere(h, open, h.token('uid-1', mine(p)), { password: PASSWORD }), 403)).toEqual({ code: 'PRINCIPAL_NOT_ACCEPTED', reason: 'OPERATOR' });
    expect((await linkHere(h, { ...SAME_ORIGIN }, h.token('uid-1', mine(p)))).status).toBe(401);
    expect((await linkHere(h, { ...ADMIN, ...SAME_ORIGIN }, h.token('uid-1', mine(p)))).status).toBe(401);
    expect(await h.linkOf(p.id)).toBeNull();
  });

  it('a session ended, or a password changed, while the link was being checked: nothing is linked', async () => {
    const { h } = setup();
    for (const change of [(p: TestPerson) => h.store.sessions.revokeAllForUser(p.id, 'SIGNED_OUT' as never, h.now()), async (p: TestPerson) => h.patch(p.id, { passwordHash: 'changed' })]) {
      const p = await provisionPerson(h);
      const open = await portal(h, p);
      const find = h.store.barmajiyatIdentities.findByUser;
      let calls = 0;
      h.store.barmajiyatIdentities.findByUser = async (id) => { if (++calls === 1) await change(p); return find(id); };
      expect(await refusal(await linkHere(h, open, h.token(`uid-${p.id}`, mine(p))), 409)).toMatchObject({ reason: 'CREDENTIAL_CHANGED' });
      h.store.barmajiyatIdentities.findByUser = find;
      expect(await h.linkOf(p.id)).toBeNull();
    }
  });
});

describe('operators', () => {
  it('one who is not linked keeps the console and nothing else of the portal', async () => {
    const { h } = setup();
    const p = await provisionPerson(h);
    const open = await portal(h, p);
    expect((await refusal(await get(h, '/v1/operator/accounts', open), 403)).code).toBe('BARMAJIYAT_LINK_REQUIRED');
    h.patch(p.id, { operatorAt: h.now() });
    expect((await get(h, '/v1/operator/accounts', open)).status).toBe(200);
    expect((await refusal(await get(h, BOOKS, open), 403)).code).toBe('BARMAJIYAT_LINK_REQUIRED');
  });
});

describe('an agent on /mcp', () => {
  it('waits for its person’s link; the same connection works again after it', async () => {
    const door: BarmajiyatDoor = { required: false };
    const h = harness({ app: { barmajiyatDoor: door } });
    const p = await agentPerson(h);
    const agent = await connect(h, p);
    expect((await initialize(h, agent.bearer)).status).toBe(200);
    door.required = true;
    expect(await refusal(await initialize(h, agent.bearer), 403)).toMatchObject({ code: 'BARMAJIYAT_LINK_REQUIRED' });
    await h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: p.userId, proof: 'EMAIL', at: h.now(), audit: [] });
    expect((await initialize(h, agent.bearer)).status).toBe(200);
  });
});

describe('never asked', () => {
  it('a firm’s API key and Malafat’s delegated token of an unlinked person; neither can link anyone', async () => {
    const door: BarmajiyatDoor = { required: false };
    const h = await delegatedHarness({ app: { barmajiyatDoor: door, identityVerifier: { verify: async () => ({ uid: 'uid-1', email: null, emailVerified: true, authTime: h.now() }) as never } } });
    const firm = await malafatFirm(h);
    const person = await lawyer(h, firm);
    const conn = await connectDelegated(h, person, firm);
    door.required = true;
    const delegated = { authorization: `Bearer ${conn.access_token}` };
    const key = { authorization: `Bearer ${firm.orgKey}` };
    const me = await h.app.request('/v1/me', { headers: delegated });
    expect(me.status).toBe(200);
    expect(await read(me)).not.toHaveProperty('barmajiyatRequired');
    expect((await h.app.request('/v1/integration', { headers: key })).status).toBe(200);
    for (const headers of [delegated, key]) expect((await refusal(await h.app.request('/v1/me/barmajiyat-link', json({ idToken: 'x'.repeat(40) }, headers)), 403)).code).toBe('PRINCIPAL_NOT_ACCEPTED');
  });
});

describe('the team’s owner after a link', () => {
  it('is moved once, by the door’s link and by the sign-in’s, and never for a link that was there', async () => {
    const moved: Array<{ userId: string; uid: string }> = [];
    const { h } = setup({}, { moveOwnedTeams: async (m: { userId: string; uid: string }) => void moved.push(m) });
    const [p, q] = [await provisionPerson(h), await provisionPerson(h)];
    const open = await portal(h, p);
    for (let i = 0; i < 2; i++) await linkHere(h, open, h.token('uid-1', mine(p)));
    for (let i = 0; i < 2; i++) await h.link(h.token('uid-2'), { email: q.email, password: PASSWORD });
    expect(moved).toEqual([{ userId: p.id, uid: 'uid-1' }, { userId: q.id, uid: 'uid-2' }]);
  });
});

describe('a phone that leaves its build out', () => {
  const settings = { BARMAJIYAT_REQUIRED: true, BARMAJIYAT_REQUIRED_IOS_FROM_BUILD: 60, BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD: 61, MIN_BUILD_CHECK_DISABLED: false };
  it.each([
    ['no minimum version', {}, false],
    ['only the iPhone minimum raised', { IOS_MIN_BUILD: 60 }, false],
    ['a minimum below the screen’s build', { IOS_MIN_BUILD: 60, ANDROID_MIN_BUILD: 60 }, false],
    ['both at the screen’s build', { IOS_MIN_BUILD: 60, ANDROID_MIN_BUILD: 61 }, true],
    ['both, with the minimum check switched off', { IOS_MIN_BUILD: 60, ANDROID_MIN_BUILD: 61, MIN_BUILD_CHECK_DISABLED: true }, false],
  ])('%s', (_name, minimum, owes) => {
    const door = barmajiyatDoorOf({ ...settings, ...minimum });
    expect(doorCovers(door, 'device', () => undefined)).toBe(owes);
    expect(doorCovers(door, 'device', (name) => ({ 'x-app-platform': 'ios', 'x-app-build': 'dev' })[name])).toBe(owes);
    expect(doorCovers(door, 'device', (name) => ({ 'x-app-platform': 'ios', 'x-app-build': '59' })[name])).toBe(false);
  });
});
