import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, ADMIN, businessOf, DAY, idem, json, person, read, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-834 (ADR-387 amendment, Q2 = B): the main owner hands a co-owned profile over. Over HTTP: the request, its cancel,
 * the co-owner's answer in the app or from the mailed link, the caps at accept, and the operator's immediate handover.
 */

const on = (extra: Parameters<typeof accountantHarness>[0] = {}) => accountantHarness({ ownerInvites: true, ...extra });

const inviteOwner = (h: AccountantHarness, by: Person, profileId: string, email: string) => h.app.request(`/v1/profiles/${profileId}/owner-invites`, json({ email }, { ...by.auth, ...idem() }));
const acceptToken = (h: AccountantHarness, by: Person, token: string, headers: Record<string, string> = idem()) => h.app.request('/v1/owner-invites/accept', json({ token }, { ...by.auth, ...headers }));
const handover = (h: AccountantHarness, by: Person, profileId: string, toUserId: string, headers: Record<string, string> = idem()) =>
  h.app.request(`/v1/profiles/${profileId}/handover`, json({ toUserId }, { ...by.auth, ...headers }));
const cancelHandover = (h: AccountantHarness, by: Person, profileId: string) => h.app.request(`/v1/profiles/${profileId}/handover`, { method: 'DELETE', headers: { ...by.auth, ...idem() } });
const answer = (h: AccountantHarness, by: Person, inviteId: string, verdict: 'accept' | 'decline') => h.app.request(`/v1/owner-invites/${inviteId}/${verdict}-handover`, json({}, { ...by.auth, ...idem() }));
const leave = (h: AccountantHarness, by: Person, profileId: string, userId: string) => h.app.request(`/v1/profiles/${profileId}/owners/${userId}`, { method: 'DELETE', headers: { ...by.auth, ...idem() } });
const me = async (h: AccountantHarness, p: Person): Promise<Loose> => read(await h.app.request('/v1/me', { headers: p.auth }));
const profileIn = async (h: AccountantHarness, p: Person, id: string): Promise<Loose> => (await me(h, p)).profiles.find((x: Loose) => x.id === id);
const mailsTo = (h: AccountantHarness, email: string, template: string) => h.transport.list({ to: email }).filter((m) => m.template === template);

function tokenIn(h: AccountantHarness, email: string, template: string): string {
  const mail = mailsTo(h, email, template).at(-1);
  if (!mail) throw new Error(`no ${template} mailed to ${email}`);
  const match = /\/owner-invite#([A-Za-z0-9_-]{43})/.exec(mail.text);
  if (!match) throw new Error('no link in the mail');
  return match[1]!;
}

/** Basel's business with Lina as a co-owner (invited and accepted). */
async function coOwned(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Basel Sader' });
  const profileId = await businessOf(h, owner, 'Sader Studio');
  const partner = await person(h, { displayName: 'Lina Haddad' });
  expect((await inviteOwner(h, owner, profileId, partner.email)).status).toBe(201);
  expect((await acceptToken(h, partner, tokenIn(h, partner.email, 'owner-invite'))).status).toBe(200);
  return { owner, partner, profileId };
}

describe('the kill switch (OWNER_INVITES off, AC6)', () => {
  it('answers 404 on every handover route', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const id = '00000000-0000-4000-8000-000000000001';
    const statuses = [
      (await handover(h, owner, profileId, id)).status,
      (await cancelHandover(h, owner, profileId)).status,
      (await answer(h, owner, id, 'accept')).status,
      (await answer(h, owner, id, 'decline')).status,
    ];
    expect(statuses).toEqual([404, 404, 404, 404]);
    expect((await me(h, owner)).handoverOffers).toBeUndefined();
  });
});

describe('POST /v1/profiles/{id}/handover (Q2 = B)', () => {
  it('asks the co-owner: a pending HANDOVER row for every owner, one mail to the co-owner, an offer on their /v1/me', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    const res = await handover(h, owner, profileId, partner.userId);
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body).toMatchObject({ kind: 'HANDOVER', state: 'pending', email: partner.email, targetUserId: partner.userId });
    expect(new Date(body.expiresAt).getTime() - h.now().getTime()).toBe(14 * DAY);
    expect(mailsTo(h, partner.email, 'owner-handover')).toEqual([expect.objectContaining({ subject: expect.stringContaining('Sader Studio') })]);
    expect((await profileIn(h, owner, profileId)).ownerInvites).toEqual([expect.objectContaining({ id: body.id, kind: 'HANDOVER' })]);
    expect((await me(h, partner)).handoverOffers).toEqual([{ inviteId: body.id, profileId, profileName: 'Sader Studio', fromName: 'Basel Sader', fromEmail: owner.email, expiresAt: body.expiresAt }]);
    expect((await me(h, owner)).handoverOffers).toBeUndefined();
    // MUT-2542: it waits on the person asked, under Approve, and on no one else.
    const waiting = async (who: Person) => (await read(await h.app.request('/v1/waiting', { headers: who.on(profileId) }))).groups.filter((g: Loose) => g.source === 'handover');
    expect(await waiting(partner)).toMatchObject([{ filter: 'APPROVE', count: 1, items: [{ action: 'OPEN', party: 'Basel Sader', opens: { kind: 'HANDOVER', id: body.id } }] }]);
    expect(await waiting(owner)).toEqual([]);
    // Basel keeps every right until Lina answers: he is still the main owner.
    expect((await profileIn(h, owner, profileId)).owners.find((o: Loose) => o.creator).userId).toBe(owner.userId);
  });

  it('refuses: a co-owner asking (403 NOT_CREATOR), someone not a co-owner (404 NOT_CO_OWNER), a second request (409 HANDOVER_PENDING) (AC1)', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    const notCreator = await handover(h, partner, profileId, owner.userId);
    expect(notCreator.status).toBe(403);
    expect((await read(notCreator)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { reason: 'NOT_CREATOR' } });
    const stranger = await person(h);
    const notCoOwner = await handover(h, owner, profileId, stranger.userId);
    expect(notCoOwner.status).toBe(404);
    expect((await read(notCoOwner)).error.details).toEqual({ reason: 'NOT_CO_OWNER' });
    expect((await handover(h, owner, profileId, partner.userId)).status).toBe(201);
    const twice = await handover(h, owner, profileId, partner.userId);
    expect(twice.status).toBe(409);
    expect((await read(twice)).error.details).toEqual({ reason: 'HANDOVER_PENDING' });
  });

  it('replays the first answer for the same Idempotency-Key', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    const key = idem();
    const first = await read(await handover(h, owner, profileId, partner.userId, key));
    const second = await handover(h, owner, profileId, partner.userId, key);
    expect(second.status).toBe(201);
    expect((await read(second)).id).toBe(first.id);
    expect(mailsTo(h, partner.email, 'owner-handover')).toHaveLength(1);
  });
});

describe('the co-owner answers', () => {
  it('takes over in the app: main owner, billing follows; the old main owner gets one mail, then may leave (AC3)', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    const { id } = await read(await handover(h, owner, profileId, partner.userId));
    const res = await answer(h, partner, id, 'accept');
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ result: 'accepted', profileId, profileName: 'Sader Studio' });
    const owners = (await profileIn(h, partner, profileId)).owners;
    expect(owners.find((o: Loose) => o.creator).userId).toBe(partner.userId);
    expect(owners.map((o: Loose) => o.userId)).toEqual(expect.arrayContaining([owner.userId, partner.userId]));
    expect(mailsTo(h, owner.email, 'owner-handed-over')).toHaveLength(1);
    expect((await me(h, partner)).handoverOffers).toBeUndefined();
    // The new main owner invites; the old one no longer can, and may now leave.
    expect((await inviteOwner(h, partner, profileId, 'omar@studio.ps')).status).toBe(201);
    expect((await inviteOwner(h, owner, profileId, 'nour@studio.ps')).status).toBe(403);
    expect((await leave(h, owner, profileId, owner.userId)).status).toBe(200);
    const audit = (await h.store.audit.listByOrganization(profileId, 200)).filter((e) => e.action === 'organization.owner_transferred');
    expect(audit).toEqual([expect.objectContaining({ metadata: { fromUserId: owner.userId, toUserId: partner.userId, reason: 'handover' } })]);
  });

  it('takes over from the mailed link (the accept route, signed in as the co-owner); anyone else is told the address', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    expect((await handover(h, owner, profileId, partner.userId)).status).toBe(201);
    const token = tokenIn(h, partner.email, 'owner-handover');
    const check = await read(await h.app.request('/v1/owner-invites/check', json({ token }, { origin: 'http://localhost' })));
    expect(check).toMatchObject({ kind: 'HANDOVER', profileName: 'Sader Studio', inviterName: 'Basel Sader', state: 'open' });
    const wrong = await acceptToken(h, owner, token);
    expect(wrong.status).toBe(403);
    expect((await read(wrong)).error.code).toBe('INVITE_EMAIL_MISMATCH');
    const ok = await acceptToken(h, partner, token);
    expect(ok.status).toBe(200);
    expect((await profileIn(h, partner, profileId)).owners.find((o: Loose) => o.creator).userId).toBe(partner.userId);
  });

  it('declines: the main owner sees it declined and may ask again; a stranger’s answer is 404', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    const { id } = await read(await handover(h, owner, profileId, partner.userId));
    expect((await answer(h, owner, id, 'decline')).status).toBe(404);
    const res = await answer(h, partner, id, 'decline');
    expect(res.status).toBe(200);
    expect((await read(res)).result).toBe('declined');
    expect((await profileIn(h, owner, profileId)).ownerInvites).toEqual([expect.objectContaining({ id, state: 'declined' })]);
    expect((await handover(h, owner, profileId, partner.userId)).status).toBe(201);
  });

  it('the main owner cancels: the link stops working; DELETE with none pending is 404 (AC4)', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    const { id } = await read(await handover(h, owner, profileId, partner.userId));
    expect((await cancelHandover(h, partner, profileId)).status).toBe(403);
    const res = await cancelHandover(h, owner, profileId);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ result: 'cancelled' });
    const late = await answer(h, partner, id, 'accept');
    expect(late.status).toBe(404);
    expect((await read(late)).error.details).toEqual({ reason: 'INVITE_CANCELLED' });
    expect((await cancelHandover(h, owner, profileId)).status).toBe(404);
  });

  it('ends after 14 days (404 INVITE_EXPIRED, shown ended)', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    const { id } = await read(await handover(h, owner, profileId, partner.userId));
    h.setNow(new Date(h.now().getTime() + 15 * DAY));
    const late = await answer(h, partner, id, 'accept');
    expect(late.status).toBe(404);
    expect((await read(late)).error.details).toEqual({ reason: 'INVITE_EXPIRED' });
    expect((await profileIn(h, owner, profileId)).ownerInvites).toEqual([expect.objectContaining({ id, state: 'ended' })]);
  });

  it('removing the co-owner asked ends the request (A4)', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    const { id } = await read(await handover(h, owner, profileId, partner.userId));
    expect((await leave(h, owner, profileId, partner.userId)).status).toBe(200);
    expect((await profileIn(h, owner, profileId)).ownerInvites).toEqual([]);
    expect((await answer(h, partner, id, 'accept')).status).toBe(404);
  });
});

describe('caps at accept (AC2)', () => {
  it('409 PROFILE_LIMIT when the co-owner owns as many profiles as one person can; the request stays open', async () => {
    const h = on({ maxOwnedProfiles: 1 });
    // With a cap of 1 nobody can create a business through the API: the profile is seeded in the store.
    const { owner, partner, profileId } = await coOwnedUnderCap(h);
    const { id } = await read(await handover(h, owner, profileId, partner.userId));
    const res = await answer(h, partner, id, 'accept');
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'PROFILE_LIMIT', limit: 1 } });
    expect((await me(h, partner)).handoverOffers).toHaveLength(1);
  });

  it('409 PLAN_LIMIT on Starter, naming the co-owner’s plan and cap (limit businesses)', async () => {
    const h = on({ store: new MemoryLedgerStore({ starterPlan: true }) });
    const owner = await person(h, { displayName: 'Basel Sader' });
    const profileId = await businessOf(h, owner, 'Sader Studio');
    const partner = await person(h, { displayName: 'Lina Haddad' });
    // Lina already has her one Starter business.
    await businessOf(h, partner, 'Lina Studio');
    await grantOwner(h, partner, profileId);
    const { id } = await read(await handover(h, owner, profileId, partner.userId));
    const res = await answer(h, partner, id, 'accept');
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'businesses', plan: 'starter', cap: 1, used: 1 } });
  });
});

/** A co-owner seeded in the store, for setups the plan caps on inviting would refuse (the caps here are the receiver's). */
async function grantOwner(h: AccountantHarness, p: Person, profileId: string) {
  const result = await h.store.memberships.grantOwner(p.userId, profileId, h.now(), 3, { organizationId: profileId, actorType: 'ADMIN', actorId: null, action: 'membership.granted', entityType: 'user', entityId: p.userId, metadata: { role: 'OWNER' }, requestId: null });
  expect(result.kind).toBe('granted');
}

/** Basel's business and Lina as its co-owner, on a harness whose owned-profile cap is too low to create one: seeded in the store. */
async function coOwnedUnderCap(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Basel Sader' });
  const partner = await person(h, { displayName: 'Lina Haddad' });
  const created = await h.store.organizations.createOwned(owner.userId, { name: 'Sader Studio', slug: `p-${owner.userId}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: h.now() }, 6, { actorId: owner.userId, requestId: null });
  if (created.kind !== 'created') throw new Error('cap');
  await grantOwner(h, partner, created.organization.id);
  return { owner, partner, profileId: created.organization.id };
}

describe('POST /admin/v1/organizations/{id}/handover (the operator, AC5)', () => {
  it('hands over at once, audited reason operator; refuses someone not a co-owner', async () => {
    const h = on();
    const { owner, partner, profileId } = await coOwned(h);
    const stranger = await person(h);
    expect((await h.app.request(`/admin/v1/organizations/${profileId}/handover`, json({ toUserId: stranger.userId }, ADMIN))).status).toBe(404);
    const res = await h.app.request(`/admin/v1/organizations/${profileId}/handover`, json({ toUserId: partner.userId }, ADMIN));
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ organizationId: profileId, fromUserId: owner.userId, toUserId: partner.userId });
    const audit = (await h.store.audit.listByOrganization(profileId, 200)).filter((e) => e.action === 'organization.owner_transferred');
    expect(audit).toEqual([expect.objectContaining({ actorType: 'ADMIN', metadata: { fromUserId: owner.userId, toUserId: partner.userId, reason: 'operator' } })]);
    expect((await h.app.request(`/admin/v1/organizations/${profileId}/handover`, json({ toUserId: partner.userId }))).status).toBe(401);
  });
});
