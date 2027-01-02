import { describe, expect, it } from 'vitest';
import { FEATURES, offKey } from '../features.js';
import { ADMIN, acceptInvite, businessOf, accountantHarness, inviteAccountant, inviteTokenFor, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { createLink, entriesOf, linkOn, listLinks, revokeLink, shareLinkHarness, viewerOf } from './helpers/share-links.js';

/**
 * MUT-577 (ADR-249 addendum) and MUT-2892: every owner invites an accountant, with no grant; making a share link still
 * needs the operator's `accountant_access` feature (else the same 404 as switched off). The operator's off row stops both.
 * The env switches stay the global kill switches. Listing and revoking always work; accountants and link visitors need
 * no feature; what exists keeps working until revoked.
 */
const grant = (h: AccountantHarness, p: Person) => h.app.request(`/admin/v1/users/${p.userId}/features/accountant_access`, { method: 'PUT', headers: ADMIN });
const revoke = (h: AccountantHarness, p: Person) => h.app.request(`/admin/v1/users/${p.userId}/features/accountant_access`, { method: 'DELETE', headers: ADMIN });
const turnOff = (h: AccountantHarness, p: Person) => h.store.features.turnOff({ userId: p.userId, feature: offKey('accountant_access'), by: 'operator', reason: 'Test', at: h.now(), audit: [] });
const accountantsOf = (h: AccountantHarness, owner: Person) => h.app.request(`/v1/profiles/${owner.personalId}/accountants`, { headers: owner.auth });

describe('accountant_access per account (MUT-577)', () => {
  it('is an operator feature next to receipt reading', () => {
    expect(FEATURES).toContain('accountant_access');
  });

  it('no grant (the default): inviting works, a share link still answers the switched-off 404, and /v1/me says so', async () => {
    const h = shareLinkHarness();
    const owner = await person(h, { sharing: false });
    expect((await inviteAccountant(h, owner, owner.personalId, 'hadi@books.ps')).status).toBe(201);
    const link = await createLink(h, owner, owner.personalId);
    expect(link.status).toBe(404);
    expect((await read(link)).error.details).toEqual({ reason: 'SHARE_LINK_UNAVAILABLE' });
    expect((await listLinks(h, owner, owner.personalId)).items).toEqual([]);
    const { features } = (await read(await h.app.request('/v1/me', { headers: owner.auth }))).user;
    expect(features).toContain('accountant_invites');
    expect(features).not.toContain('accountant_access');
  });

  it('turned off for the person: neither, even with the grant; listing works and /v1/me names neither', async () => {
    const h = shareLinkHarness();
    const owner = await person(h);
    await turnOff(h, owner);
    const invite = await inviteAccountant(h, owner, owner.personalId, 'hadi@books.ps');
    expect(invite.status).toBe(404);
    expect((await read(invite)).error.code).toBe('NOT_FOUND');
    expect((await createLink(h, owner, owner.personalId)).status).toBe(404);
    expect((await accountantsOf(h, owner)).status).toBe(200);
    expect(h.transport.list({ to: 'hadi@books.ps' })).toEqual([]);
    const { features } = (await read(await h.app.request('/v1/me', { headers: owner.auth }))).user;
    expect(features).not.toContain('accountant_invites');
    expect(features).not.toContain('accountant_access');
  });

  it('on: sharing works as built, and /v1/me names the feature', async () => {
    const h = shareLinkHarness();
    const owner = await person(h, { sharing: false });
    expect((await grant(h, owner)).status).toBe(200);
    expect((await read(await h.app.request('/v1/me', { headers: owner.auth }))).user.features).toContain('accountant_access');
    expect((await inviteAccountant(h, owner, owner.personalId, 'hadi@books.ps')).status).toBe(201);
    expect((await createLink(h, owner, owner.personalId)).status).toBe(201);
  });

  it('removing the grant stops new links, not invites; the accountant and the link keep working until the owner revokes', async () => {
    const h = shareLinkHarness();
    const owner = await person(h);
    const acc = await shared(h, owner, owner.personalId);
    const link = await linkOn(h, owner, owner.personalId);
    const viewer = await viewerOf(h, link.token);
    expect((await revoke(h, owner)).status).toBe(200);

    expect((await inviteAccountant(h, owner, owner.personalId, 'second@books.ps')).status).toBe(201);
    expect((await createLink(h, owner, owner.personalId)).status).toBe(404);
    // What exists keeps working.
    expect((await h.app.request('/v1/expenses', { headers: acc.on(owner.personalId) })).status).toBe(200);
    expect((await entriesOf(h, viewer)).status).toBe(200);
    // ...and the owner can still see and revoke it.
    const g = ((await read(await accountantsOf(h, owner))).items as Array<{ id: string; status: string }>).find((i) => i.status === 'active')!;
    expect((await h.app.request(`/v1/profiles/${owner.personalId}/accountants/${g.id}`, { method: 'DELETE', headers: owner.auth })).status).toBe(204);
    expect((await revokeLink(h, owner, owner.personalId, link.id)).status).toBe(204);
    expect((await h.app.request('/v1/expenses', { headers: acc.on(owner.personalId) })).status).toBe(404);
  });

  it('is checked for a link on the account that shares, not on the creator; both owners invite', async () => {
    const h = shareLinkHarness();
    const creator = await person(h, { displayName: 'Basel Sader', sharing: false });
    const coOwner = await person(h, { displayName: 'Lina Haddad' });
    const profileId = await businessOf(h, creator, 'Sader & Haddad');
    const added = await h.app.request(`/admin/v1/users/${coOwner.userId}/memberships`, json({ organizationId: profileId, role: 'OWNER' }, ADMIN));
    expect(added.status, await added.clone().text()).toBe(201);
    // The co-owner holds the feature: they share, though the creator doesn't.
    expect((await inviteAccountant(h, coOwner, profileId, 'hadi@books.ps')).status).toBe(201);
    expect((await createLink(h, coOwner, profileId)).status).toBe(201);
    // The creator lacks it: no link on the same profile, but the invite is theirs to send.
    expect((await inviteAccountant(h, creator, profileId, 'rana@books.ps')).status).toBe(201);
    expect((await createLink(h, creator, profileId)).status).toBe(404);
    // Vice versa: the creator gains it and the co-owner loses it.
    expect((await grant(h, creator)).status).toBe(200);
    expect((await revoke(h, coOwner)).status).toBe(200);
    expect((await createLink(h, creator, profileId)).status).toBe(201);
    expect((await createLink(h, coOwner, profileId)).status).toBe(404);
  });

  it('an accountant needs no feature: accept, client books and the client feed work without it', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const acc = await person(h, { sharing: false });
    expect((await inviteAccountant(h, owner, owner.personalId, acc.email)).status).toBe(201);
    expect((await acceptInvite(h, acc, inviteTokenFor(h, acc.email))).status).toBe(200);
    expect((await read(await h.app.request('/v1/me', { headers: acc.auth }))).clients).toHaveLength(1);
    expect((await h.app.request('/v1/clients', { headers: acc.auth })).status).toBe(200);
    expect((await h.app.request('/v1/profile-entries', { headers: acc.on(owner.personalId) })).status).toBe(200);
  });

  it('the env switch still wins: off, even a feature holder gets 404', async () => {
    const h = accountantHarness({ accountantAccess: false, shareLinks: false });
    const owner = await person(h);
    expect((await inviteAccountant(h, owner, owner.personalId, 'hadi@books.ps')).status).toBe(404);
    expect((await h.app.request(`/v1/profiles/${owner.personalId}/share-links`, json({ period: 'LAST_1_MONTH', expiresInDays: 7, pin: '2468' }, owner.auth))).status).toBe(404);
  });
});
