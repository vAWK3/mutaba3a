import { describe, expect, it } from 'vitest';
import { webauthnConfigOf } from '../auth/webauthn.js';
import { challengeOf, identityApp, json, PASSWORD, PORTAL, provisionPerson, read, refusal, SAME_ORIGIN, totpNow, type IdentityApp, type TestPerson } from './helpers/identity-app.js';
import { SoftAuthenticator } from './helpers/soft-authenticator.js';

/** MUT-2586: "Confirm it's you" on the Barmajiyat page in place of the MTB3A password. */
type Headers = Record<string, string>;
const UID = 'rana-uid';
const cookieOf = (res: Response) => `mut_session=${/mut_session=([^;]*)/.exec(res.headers.get('set-cookie') ?? '')?.[1] ?? ''}`;
const close = (h: IdentityApp, headers: Headers, body: Record<string, unknown> = {}) => h.app.request('/v1/me/closure', json(body, headers));
const confirm = (h: IdentityApp, headers: Headers, idToken: string) => h.app.request('/v1/sessions/current/confirm', json({ idToken }, headers));

async function linked(h: IdentityApp): Promise<{ p: TestPerson; web: Headers; phone: Headers }> {
  const p = await provisionPerson(h);
  await h.store.barmajiyatIdentities.link({ uid: UID, userId: p.id, proof: 'PASSWORD', at: h.now(), audit: [] });
  const web = { cookie: cookieOf(await h.signIn(h.token(UID))), ...SAME_ORIGIN };
  const phone = { authorization: `Bearer ${(await read(await h.signIn(h.token(UID), { client: 'app' }))).token}` };
  h.advance(11);
  return { p, web, phone };
}

describe('POST /v1/sessions/current/confirm', () => {
  it('closes an account that started from Barmajiyat and never had a password', async () => {
    const h = identityApp();
    const made = await h.signup(h.token(UID, { email: 'rana@studio.example', emailVerified: true }));
    const web = { cookie: cookieOf(made), ...SAME_ORIGIN };
    h.advance(1);
    expect(await refusal(await close(h, web), 403)).toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED' });
    const res = await confirm(h, web, h.token(UID, { ageMinutes: 0 }));
    expect(res.status).toBe(200);
    expect((await read(res)).confirmedUntil).toBe(new Date(h.now().getTime() + 600_000).toISOString());
    expect((await close(h, web)).status).toBe(200);
  });

  it.each(['web', 'phone'] as const)('works for the %s session, for 10 minutes, and only for that session', async (surface) => {
    const h = identityApp();
    const s = await linked(h);
    const mine = s[surface], other = s[surface === 'web' ? 'phone' : 'web'];
    expect((await confirm(h, mine, h.token(UID))).status).toBe(200);
    expect(await refusal(await close(h, other), 403)).toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED' });
    h.advance(11);
    expect(await refusal(await close(h, mine), 403)).toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED' });
  });

  const passkeyApp = () => identityApp({ app: { webauthn: webauthnConfigOf({ rpId: new URL(PORTAL).hostname, origins: PORTAL }) } });
  const addPasskey = async (h: IdentityApp, headers: Headers) => {
    const options = await h.app.request('/v1/passkeys/creation-options', json({}, headers));
    if (options.status !== 200) return options;
    const { challengeId, publicKey } = await read(options);
    return h.app.request('/v1/passkeys', json({ challengeId, response: new SoftAuthenticator().create(publicKey, PORTAL) }, headers));
  };
  const remove = (h: IdentityApp, headers: Headers, id: string) => h.app.request(`/v1/passkeys/${id}`, { method: 'DELETE', headers });

  it('MUT-2586: a confirmation lets a passkey be added and removed with no password, and adding is refused again after 10 minutes', async () => {
    const h = passkeyApp();
    const { web } = await linked(h);
    expect(await refusal(await addPasskey(h, web), 403)).toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED' });
    expect((await confirm(h, web, h.token(UID))).status).toBe(200);
    const added = await addPasskey(h, web);
    expect(added.status).toBe(201);
    expect((await remove(h, web, (await read(added)).id)).status).toBe(204);
    h.advance(11);
    expect(await refusal(await addPasskey(h, web), 403)).toMatchObject({ code: 'RECENT_SIGN_IN_REQUIRED' });
  });

  it('refuses another Barmajiyat account, an old sign-in, an unreadable token and a person who is not connected; nothing changes', async () => {
    const h = identityApp();
    const { web } = await linked(h);
    expect(await refusal(await confirm(h, web, h.token('someone-else')), 409)).toMatchObject({ reason: 'OTHER_ACCOUNT' });
    expect(await refusal(await confirm(h, web, h.token(UID, { ageMinutes: 12 })), 422)).toMatchObject({ reason: 'TOKEN_STALE' });
    expect(await refusal(await confirm(h, web, 'x'.repeat(40)), 422)).toMatchObject({ reason: 'TOKEN_INVALID' });
    expect((await close(h, web)).status).toBe(403);
    const q = await provisionPerson(h);
    const plain = { cookie: cookieOf(await h.post('/v1/sessions', { email: q.email, password: PASSWORD })), ...SAME_ORIGIN };
    expect(await refusal(await confirm(h, plain, h.token('nobody')), 409)).toMatchObject({ reason: 'NOT_LINKED' });
  });

  it('a call from another site is refused; the password goes on working, and a wrong one is still wrong after a confirmation', async () => {
    const h = identityApp();
    const { web } = await linked(h);
    expect(await refusal(await confirm(h, { ...web, origin: 'https://evil.example' }, h.token(UID)), 403)).toMatchObject({ code: 'CROSS_SITE_REQUEST' });
    await confirm(h, web, h.token(UID));
    expect(await refusal(await close(h, web, { password: 'not the password' }), 403)).toMatchObject({ code: 'CURRENT_PASSWORD_WRONG' });
    expect((await close(h, web, { password: PASSWORD })).status).toBe(200);
  });

  it('never opens anything for an operator, and a removed connection ends it', async () => {
    const h = identityApp();
    const { p, web } = await linked(h);
    await confirm(h, web, h.token(UID));
    await h.store.barmajiyatIdentities.unlink({ userId: p.id, at: h.now(), audit: [] });
    expect((await close(h, web)).status).toBe(403);
    await h.store.barmajiyatIdentities.link({ uid: UID, userId: p.id, proof: 'PASSWORD', at: new Date(h.now().getTime() + 1), audit: [] });
    expect((await close(h, web)).status).toBe(403);
    h.patch(p.id, { operatorAt: h.now() });
    expect(await refusal(await confirm(h, web, h.token(UID)), 403)).toMatchObject({ reason: 'OPERATOR' });
  });

  it('is never the second step: two-step stays asked for, and a password change ends the confirmation', async () => {
    const h = identityApp();
    const { web } = await linked(h);
    await confirm(h, web, h.token(UID));
    expect((await h.app.request('/v1/me/two-factor/enrolment', json({ method: 'totp' }, web))).status).toBe(201);
    const changed = await h.app.request('/v1/me/password', json({ currentPassword: PASSWORD, newPassword: 'another long password 42' }, web));
    expect(changed.status).toBe(204);
    expect((await close(h, { cookie: cookieOf(changed), ...SAME_ORIGIN })).status).toBe(403);

    const t = identityApp();
    const q = await provisionPerson(t, 'totp');
    await t.store.barmajiyatIdentities.link({ uid: UID, userId: q.id, proof: 'PASSWORD', at: t.now(), audit: [] });
    const challenge = await challengeOf(await t.signIn(t.token(UID)));
    const open = { cookie: cookieOf(await t.post('/v1/sessions/two-factor', { challengeToken: challenge, code: totpNow(t, q) })), ...SAME_ORIGIN };
    await confirm(t, open, t.token(UID));
    expect(await refusal(await t.app.request('/v1/me/two-factor', { ...json({}, open), method: 'DELETE' }), 403)).toMatchObject({ code: 'TWO_FACTOR_REQUIRED' });
  });

  it('is audited once per profile, with the method', async () => {
    const h = identityApp();
    const { p, web } = await linked(h);
    await confirm(h, web, h.token(UID));
    const org = (await h.store.memberships.listByUser(p.id))[0]!.organizationId;
    const rows = (await h.store.audit.listByOrganization(org, 100)).filter((e) => e.action === 'user.confirmed');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.metadata).toEqual({ method: 'barmajiyat' });
    expect(h.authEvents().some((e) => e.kind === 'identity.confirmed')).toBe(true);
  });
});
