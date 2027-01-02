import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS } from '../legal.js';
import type { TeamAccountantInvite } from '../identity/team-client.js';
import { LINK_SIGN_IN_MS, type IdentityClaims, type IdentityVerifier } from '../identity/token.js';
import { accountantHarness, businessOf, DAY, expenseOn, inviteAccountant, inviteTokenFor, json, person, read, receiptOnExpense, SAME_ORIGIN, T0, type Person } from './helpers/accountants.js';

/**
 * MUT-2892: an accountant invited from the setup page on Barmajiyat (the Team service holds that invitation) reaches
 * exactly that business, at exactly that level, and only from the Barmajiyat account the invitation is for.
 */
const WAITING = '/v1/accountant-invites/waiting';
const MINUTE = 60_000;

async function setup() {
  const tokens = new Map<string, IdentityClaims>();
  const verifier: IdentityVerifier = { verify: async (t) => tokens.get(t) ?? null };
  // The Team service answers by the token's verified address, as /v1/me/accountant-invites does.
  const sent = new Map<string, TeamAccountantInvite[]>();
  const team = { down: false, asked: 0 };
  const h = accountantHarness({
    identityVerifier: verifier,
    teamAccountantInvites: {
      accountantInvitesOf: async (t) => {
        team.asked++;
        if (team.down) throw new Error('down');
        const claims = tokens.get(t)!;
        return claims.emailVerified ? (sent.get(claims.email!) ?? []).map((i) => ({ ...i })) : [];
      },
    },
  });
  const owner = await person(h, { displayName: 'Basel Sader', sharing: false });
  const profileId = await businessOf(h, owner, 'Sader Studio');
  const teamSourced = (organizationId: string) => h.store.businessTeams.record({ organizationId, source: 'TEAM', mirroredMemberIds: [], at: h.now() });
  await teamSourced(profileId);
  const identity = (uid: string, email: string | null, over: Partial<IdentityClaims> = {}) => {
    const token = `token-${uid}-${randomUUID()}`;
    tokens.set(token, { uid, email, emailVerified: email !== null, authTime: h.now(), ...over });
    return token;
  };
  const invite = (email: string, over: Partial<TeamAccountantInvite> = {}): TeamAccountantInvite => {
    const row: TeamAccountantInvite = { id: randomUUID(), orgId: profileId, access: { mtb3a: 'READ' }, invitedBy: 'uid-owner', expiresAt: new Date(h.now().getTime() + 14 * DAY).toISOString(), ...over };
    sent.set(email, [...(sent.get(email) ?? []), row]);
    return row;
  };
  /** `as`: the portal asks with the session it just got. */
  const waiting = async (idToken: string, as?: Person): Promise<string | null> => {
    const res = await h.app.request(WAITING, json({ idToken }, { ...SAME_ORIGIN, ...as?.auth }));
    expect(res.status).toBe(200);
    return (await read(res)).token as string | null;
  };
  const link = (p: Person, uid: string) => h.store.barmajiyatIdentities.link({ uid, userId: p.userId, proof: 'EMAIL', at: h.now(), audit: [] });
  const accept = (p: Person, token: string) => h.app.request('/v1/accountant-invites/accept', json({ token }, p.auth));
  const clientsOf = async (p: Person) => (await read(await h.app.request('/v1/clients', { headers: p.auth }))).items as Array<{ profileId: string; status: string }>;
  const activeOf = async (p: Person) => (await clientsOf(p)).filter((c) => c.status === 'active').map((c) => c.profileId);
  const later = (ms: number) => h.setNow(new Date(h.now().getTime() + ms));
  const accountantsOf = async (p: Person, id: string) => (await read(await h.app.request(`/v1/profiles/${id}/accountants`, { headers: p.auth }))).items as Array<{ id: string; status: string }>;
  return { h, owner, profileId, teamSourced, identity, invite, sent, team, waiting, link, accept, clientsOf, activeOf, later, accountantsOf };
}

describe('an invitation from the setup page (MUT-2892)', () => {
  it('a new person makes the account from it and is in the client’s books at once, reading only when it says so', async () => {
    const s = await setup();
    s.invite('hadi@books.ps');
    const idToken = s.identity('uid-hadi', 'hadi@books.ps');
    const token = (await s.waiting(idToken))!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const check = await read(await s.h.app.request('/v1/accountant-invites/check', json({ token }, SAME_ORIGIN)));
    // The day the invitation ends, not the half hour it is open for.
    expect(check).toMatchObject({ profileName: 'Sader Studio', ownerName: 'Basel Sader', expired: false, expiresAt: new Date(T0.getTime() + 14 * DAY).toISOString() });
    const made = await s.h.app.request('/v1/accountant-invites/signup', json({ token, idToken, turnstileToken: 'ok', acceptedTermsVersion: CURRENT_TERMS.version }, SAME_ORIGIN));
    expect(made.status).toBe(201);
    expect(await read(made)).toMatchObject({ email: 'hadi@books.ps', client: { profileId: s.profileId } });
    const user = (await s.h.store.users.findByEmail('hadi@books.ps'))!;
    expect(await s.h.store.barmajiyatIdentities.findByUser(user.id)).toMatchObject({ uid: 'uid-hadi' });
    expect(await s.h.store.accountantGrants.findActive(user.id, s.profileId)).toMatchObject({ canWrite: false });
    expect(await s.h.store.memberships.find(user.id, s.profileId)).toBeNull();
    // Basel, 2027-01-02: that client's books only, and no office is made. What is theirs is the account's own personal profile.
    const theirs = await s.h.store.memberships.listByUser(user.id);
    expect(theirs).toHaveLength(1);
    expect((await s.h.store.organizations.getById(theirs[0]!.organizationId))!.personalOwnerUserId).toBe(user.id);
    expect((await s.h.store.accountantGrants.findActive(user.id, s.profileId))!.officeOrganizationId ?? null).toBeNull();
    // Still waiting in the Team service, and not asked about again here.
    expect(await s.waiting(s.identity('uid-hadi', 'hadi@books.ps'))).toBeNull();
  });

  it('an existing person with their own business accepts; their own books stay theirs, and no other business opens', async () => {
    const s = await setup();
    const hadi = await person(s.h, { email: 'hadi@books.ps' });
    await s.link(hadi, 'uid-hadi');
    const own = await businessOf(s.h, hadi, 'Hadi Books');
    const other = await businessOf(s.h, s.owner, 'Second Studio');
    await s.teamSourced(other);
    const expense = await expenseOn(s.h, s.owner, s.profileId, 'Paper');
    await receiptOnExpense(s.h, s.owner, s.profileId, expense);
    s.invite('hadi@books.ps', { access: { mtb3a: 'WRITE' } });
    const token = (await s.waiting(s.identity('uid-hadi', 'hadi@books.ps'), hadi))!;
    // Opening it gives nothing yet.
    expect((await s.h.app.request('/v1/expenses', { headers: hadi.on(s.profileId) })).status).toBe(404);
    expect((await s.accept(hadi, token)).status).toBe(200);
    expect(await s.activeOf(hadi)).toEqual([s.profileId]);
    expect((await s.h.app.request('/v1/expenses', { headers: hadi.on(s.profileId) })).status).toBe(200);
    expect((await s.h.app.request('/v1/expenses', { headers: hadi.on(other) })).status).toBe(404);
    expect((await s.h.app.request(`/v1/profiles/${s.profileId}/accountants`, { headers: hadi.auth })).status).toBe(404);
    expect((await s.h.store.memberships.listByUser(hadi.userId)).map((m) => m.organizationId).sort()).toEqual([hadi.personalId, own].sort());
    expect(await s.h.store.accountantGrants.findActive(hadi.userId, s.profileId)).toMatchObject({ canWrite: true });
    // The owner of the client sees nothing of theirs.
    expect((await s.h.app.request('/v1/expenses', { headers: s.owner.on(own) })).status).toBe(404);
  });

  it('an accountant with no office accepts into that client’s books only, and no office is made (Basel, 2027-01-02)', async () => {
    const s = await setup();
    const hadi = await person(s.h, { email: 'hadi@books.ps' });
    await s.link(hadi, 'uid-hadi');
    s.invite('hadi@books.ps');
    const token = (await s.waiting(s.identity('uid-hadi', 'hadi@books.ps'), hadi))!;
    expect((await s.accept(hadi, token)).status).toBe(200);
    expect(await s.activeOf(hadi)).toEqual([s.profileId]);
    expect((await s.h.store.memberships.listByUser(hadi.userId)).map((m) => m.organizationId)).toEqual([hadi.personalId]);
    expect((await s.h.store.accountantGrants.findActive(hadi.userId, s.profileId))!.officeOrganizationId ?? null).toBeNull();
  });

  it('goes by the Barmajiyat account: another address in MTB3A accepts, anyone else holding the token does not', async () => {
    const s = await setup();
    const hadi = await person(s.h, { email: 'hadi@old-mail.ps' });
    await s.link(hadi, 'uid-hadi');
    const colleague = await person(s.h, { email: 'rana@books.ps' });
    await s.link(colleague, 'uid-rana');
    const unlinked = await person(s.h, { email: 'hadi@books.ps' });
    s.invite('hadi@books.ps');
    const token = (await s.waiting(s.identity('uid-hadi', 'hadi@books.ps')))!;
    for (const stranger of [colleague, unlinked]) {
      const res = await s.accept(stranger, token);
      expect(res.status).toBe(403);
      expect((await read(res)).error.code).toBe('INVITE_EMAIL_MISMATCH');
    }
    const grant = (await s.h.store.accountantGrants.findInviteTo({ grantId: (await s.h.store.accountantGrants.listInvitesToEmail({ inviteEmail: 'hadi@books.ps', at: s.h.now(), since: T0, cursor: null, limit: 5 }))[0]!.id, inviteEmail: 'hadi@books.ps', at: s.h.now() }))!;
    expect(grant.status).toBe('PENDING');
    expect((await s.accept(hadi, token)).status).toBe(200);
    expect((await s.accept(hadi, token)).status).toBe(404);
  });

  it.each([
    ['accepted, then removed by the owner', 'removed'],
    ['accepted, then left by the accountant', 'left'],
  ])('is not opened again once it was %s, until it is sent again', async (_name, how) => {
    const s = await setup();
    const hadi = await person(s.h, { email: 'hadi@books.ps' });
    await s.link(hadi, 'uid-hadi');
    const row = s.invite('hadi@books.ps');
    const signIn = () => s.waiting(s.identity('uid-hadi', 'hadi@books.ps'));
    await s.accept(hadi, (await signIn())!);
    s.later(DAY);
    if (how === 'removed') {
      const [grant] = await s.accountantsOf(s.owner, s.profileId);
      expect((await s.h.app.request(`/v1/profiles/${s.profileId}/accountants/${grant!.id}`, { method: 'DELETE', headers: s.owner.auth })).status).toBe(204);
    } else await s.h.store.accountantGrants.leave({ organizationId: s.profileId, accountantUserId: hadi.userId, at: s.h.now(), auditFor: () => [] });
    expect(await signIn()).toBeNull();
    expect(await s.activeOf(hadi)).toEqual([]);
    // Sent again: the same id, a new end.
    s.later(MINUTE);
    s.sent.set('hadi@books.ps', [{ ...row, expiresAt: new Date(s.h.now().getTime() + 14 * DAY).toISOString() }]);
    expect((await s.accept(hadi, (await signIn())!)).status).toBe(200);
    expect(await s.activeOf(hadi)).toEqual([s.profileId]);
  });

  it('one sent from the setup page before MTB3A’s own access was removed does not bring it back', async () => {
    const s = await setup();
    const hadi = await person(s.h, { email: 'hadi@books.ps' });
    await s.link(hadi, 'uid-hadi');
    await s.h.store.features.grant({ userId: s.owner.userId, feature: 'accountant_access', grantedBy: 'test', at: s.h.now(), audit: [] });
    s.invite('hadi@books.ps');
    await inviteAccountant(s.h, s.owner, s.profileId, 'hadi@books.ps');
    // MTB3A's own invitation has a mailed link, which goes on working.
    expect(await s.waiting(s.identity('uid-hadi', 'hadi@books.ps'))).toBeNull();
    expect((await s.accept(hadi, inviteTokenFor(s.h, 'hadi@books.ps'))).status).toBe(200);
    s.later(DAY);
    const [grant] = await s.accountantsOf(s.owner, s.profileId);
    await s.h.app.request(`/v1/profiles/${s.profileId}/accountants/${grant!.id}`, { method: 'DELETE', headers: s.owner.auth });
    expect(await s.waiting(s.identity('uid-hadi', 'hadi@books.ps'))).toBeNull();
  });

  it('closes with the sign-in that opened it; the next sign-in opens it again, and one cancelled meanwhile stays closed', async () => {
    const s = await setup();
    const hadi = await person(s.h, { email: 'hadi@books.ps' });
    await s.link(hadi, 'uid-hadi');
    s.invite('hadi@books.ps');
    const first = (await s.waiting(s.identity('uid-hadi', 'hadi@books.ps')))!;
    s.later(LINK_SIGN_IN_MS);
    expect((await s.accept(hadi, first)).status).toBe(404);
    const second = (await s.waiting(s.identity('uid-hadi', 'hadi@books.ps')))!;
    expect((await s.accept(hadi, first)).status).toBe(404);
    s.later(LINK_SIGN_IN_MS);
    s.sent.clear();
    expect(await s.waiting(s.identity('uid-hadi', 'hadi@books.ps'))).toBeNull();
    expect((await s.accept(hadi, second)).status).toBe(404);
  });

  it('the owner’s list leaves it out until it is accepted, and the owner can still invite that address here', async () => {
    const s = await setup();
    await s.h.store.features.grant({ userId: s.owner.userId, feature: 'accountant_access', grantedBy: 'test', at: s.h.now(), audit: [] });
    s.invite('hadi@books.ps');
    const token = (await s.waiting(s.identity('uid-hadi', 'hadi@books.ps')))!;
    expect(await s.accountantsOf(s.owner, s.profileId)).toEqual([]);
    expect((await inviteAccountant(s.h, s.owner, s.profileId, 'hadi@books.ps')).status).toBe(201);
    expect((await s.h.app.request('/v1/accountant-invites/check', json({ token }, SAME_ORIGIN))).status).toBe(404);
  });

  it('opens nothing for a business it may not: unknown here, run from MTB3A, a person’s own profile, no MTB3A access in it, over, or one they are in', async () => {
    const s = await setup();
    const mirror = await businessOf(s.h, s.owner, 'Mirror Studio');
    await s.h.store.businessTeams.record({ organizationId: mirror, source: 'MIRROR', mirroredMemberIds: [], at: s.h.now() });
    await s.teamSourced(s.owner.personalId);
    await s.link(s.owner, 'uid-owner');
    s.invite(s.owner.email);
    expect(await s.waiting(s.identity('uid-owner', s.owner.email))).toBeNull();
    for (const over of [{ orgId: randomUUID() }, { orgId: 'not-an-id' }, { orgId: mirror }, { orgId: s.owner.personalId }, { access: { malafat: 'WRITE' as const } }, { expiresAt: s.h.now().toISOString() }]) s.invite('hadi@books.ps', over);
    expect(await s.waiting(s.identity('uid-hadi', 'hadi@books.ps'))).toBeNull();
    expect(await s.h.store.accountantGrants.listInvitesToEmail({ inviteEmail: 'hadi@books.ps', at: s.h.now(), since: T0, cursor: null, limit: 5 })).toEqual([]);
  });

  it('opens every one that waits, and answers the first', async () => {
    const s = await setup();
    const second = await businessOf(s.h, s.owner, 'Second Studio');
    await s.teamSourced(second);
    s.invite('hadi@books.ps');
    s.invite('hadi@books.ps', { orgId: second });
    const token = (await s.waiting(s.identity('uid-hadi', 'hadi@books.ps')))!;
    expect((await read(await s.h.app.request('/v1/accountant-invites/check', json({ token }, SAME_ORIGIN)))).profileName).toBe('Sader Studio');
    const open = await s.h.store.accountantGrants.listInvitesToEmail({ inviteEmail: 'hadi@books.ps', at: s.h.now(), since: T0, cursor: null, limit: 5 });
    expect(open.map((g) => g.organizationId).sort()).toEqual([s.profileId, second].sort());
  });

  it('needs the person’s own fresh, verified Barmajiyat sign-in, from the portal or the phone app', async () => {
    const s = await setup();
    s.invite('hadi@books.ps');
    const ask = (idToken: string, headers: Record<string, string> = SAME_ORIGIN) => s.h.app.request(WAITING, json({ idToken }, headers));
    expect((await ask('forged-token-'.padEnd(40, 'x'))).status).toBe(401);
    expect((await ask(s.identity('uid-hadi', 'hadi@books.ps', { authTime: new Date(T0.getTime() - LINK_SIGN_IN_MS - MINUTE) }))).status).toBe(401);
    // Another site, and a page that sends a session's cookie from anywhere else.
    expect((await ask(s.identity('uid-hadi', 'hadi@books.ps'), { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await ask(s.identity('uid-hadi', 'hadi@books.ps'), { cookie: 'x=1' })).status).toBe(403);
    expect(s.team.asked).toBe(0);
    // The app sends none of a browser's headers; the token is as fresh and as much theirs.
    expect((await ask('forged-token-'.padEnd(40, 'x'), {})).status).toBe(401);
    expect((await read(await ask(s.identity('uid-hadi', 'hadi@books.ps'), {}))).token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await s.waiting(s.identity('uid-x', 'hadi@books.ps', { emailVerified: false }))).toBeNull();
  });

  it('answers the one the person came for, and the books they already have from one', async () => {
    const s = await setup();
    const hadi = await person(s.h, { email: 'hadi@books.ps' });
    await s.link(hadi, 'uid-hadi');
    const other = await businessOf(s.h, s.owner, 'Second Studio');
    await s.teamSourced(other);
    const first = s.invite('hadi@books.ps');
    const second = s.invite('hadi@books.ps', { orgId: other });
    const ask = async (inviteId?: string) => read(await s.h.app.request(WAITING, json({ idToken: s.identity('uid-hadi', 'hadi@books.ps'), ...(inviteId ? { inviteId } : {}) }, SAME_ORIGIN)));
    const { token } = await ask(second.id);
    expect(await read(await s.h.app.request('/v1/accountant-invites/check', json({ token }, SAME_ORIGIN)))).toMatchObject({ profileName: 'Second Studio' });
    expect((await s.accept(hadi, token as string)).status).toBe(200);
    expect(await ask(second.id)).toEqual({ token: null, profileId: other });
    // An id that is none of theirs is as no id: cancelled and sent anew, an old mail still leads somewhere.
    expect(await ask(randomUUID())).toMatchObject({ token: expect.any(String) });
    expect(await ask(first.id)).toMatchObject({ token: expect.any(String), profileId: null });
  });

  it('opens nothing while accountant access is switched off for the owner', async () => {
    const s = await setup();
    s.invite('hadi@books.ps');
    await s.h.store.features.grant({ userId: s.owner.userId, feature: 'accountant_access_off', grantedBy: 'test', at: s.h.now(), audit: [] });
    expect(await s.waiting(s.identity('uid-hadi', 'hadi@books.ps'))).toBeNull();
  });

  it('makes an account only with the Barmajiyat account it was opened for, never with a password (MUT-2892)', async () => {
    const s = await setup();
    s.invite('hadi@books.ps');
    const token = (await s.waiting(s.identity('uid-hadi', 'hadi@books.ps')))!;
    const signup = (proof: object) => s.h.app.request('/v1/accountant-invites/signup', json({ token, turnstileToken: 'ok', acceptedTermsVersion: CURRENT_TERMS.version, ...proof }, SAME_ORIGIN));
    const typed = await signup({ password: 'a long enough password' });
    expect([typed.status, (await read(typed)).error.details]).toEqual([409, { reason: 'BARMAJIYAT_REQUIRED' }]);
    // The same address on another Barmajiyat account is not the account it was opened for.
    expect((await signup({ idToken: s.identity('uid-other', 'hadi@books.ps') })).status).toBe(404);
    expect(await s.h.store.users.findByEmail('hadi@books.ps')).toBeNull();
    expect((await signup({ idToken: s.identity('uid-hadi', 'hadi@books.ps') })).status).toBe(201);
  });

  it('says so when the Team service does not answer, never that nothing waits; a server with accountant access off has no such route', async () => {
    const s = await setup();
    s.invite('hadi@books.ps');
    s.team.down = true;
    const res = await s.h.app.request(WAITING, json({ idToken: s.identity('uid-hadi', 'hadi@books.ps') }, SAME_ORIGIN));
    expect([res.status, (await read(res)).error.code]).toEqual([503, 'SERVICE_UNAVAILABLE']);
    const off = accountantHarness({ accountantAccess: false });
    expect((await off.app.request(WAITING, json({ idToken: 'x'.repeat(30) }, SAME_ORIGIN))).status).toBe(404);
  });
});
