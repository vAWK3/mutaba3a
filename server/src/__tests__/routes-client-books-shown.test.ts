import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, person, read, shared, inviteAccountant, acceptInvite, inviteTokenFor, type AccountantHarness, type Person } from './helpers/accountants.js';
import { coOwnerOf } from './helpers/payroll.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2892 (ADR-363, Basel 2027-01-02, "Yes, accountants only"): `client_books` on `/v1/me` `user.features` shows Client
 * books to an accountant who accepted a business's invitation, while one they accepted is still active. It makes nobody
 * an accountant, and owners, co-owners and team members never get it from their own business.
 */
const meOf = async (h: AccountantHarness, who: Person) => read(await h.app.request('/v1/me', { headers: who.auth }));
const shows = async (h: AccountantHarness, who: Person) => ((await meOf(h, who)).user.features as string[]).includes('client_books');
async function revoke(h: AccountantHarness, owner: Person, profileId: string): Promise<void> {
  const { items } = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
  const grant = (items as Array<{ id: string; status: string }>).find((i) => i.status === 'active')!;
  expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}`, { method: 'DELETE', headers: owner.auth })).status).toBe(204);
}

describe('who sees Client books (MUT-2892)', () => {
  it('an invited accountant, from accepting, with no role and no office', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const studio = await businessOf(h, owner);
    const hadi = await person(h, { email: 'hadi@books.ps', sharing: false });
    expect((await inviteAccountant(h, owner, studio, 'hadi@books.ps')).status).toBe(201);
    expect(await shows(h, hadi)).toBe(false);
    expect((await acceptInvite(h, hadi, inviteTokenFor(h, 'hadi@books.ps'))).status).toBe(200);

    const me = await meOf(h, hadi);
    expect(me.user.features).toContain('client_books');
    expect(me.user.roles.accountant).toBe(false);
    expect(me.office ?? null).toBeNull();
    expect((me.clients as Array<{ profileId: string }>).map((c) => c.profileId)).toEqual([studio]);
    expect(await shows(h, owner)).toBe(false);
  });

  it('stays while one business still gives access, and goes with the last', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const first = await businessOf(h, owner, 'First');
    const second = await businessOf(h, owner, 'Second');
    const hadi = await shared(h, owner, first);
    await shared(h, owner, second, hadi);

    await revoke(h, owner, first);
    expect(await shows(h, hadi)).toBe(true);
    await revoke(h, owner, second);
    // The ended clients are still listed; they don't count.
    expect((await meOf(h, hadi)).clients).toHaveLength(2);
    expect(await shows(h, hadi)).toBe(false);
  });

  it('goes when the accountant leaves the last one', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const studio = await businessOf(h, owner);
    const hadi = await shared(h, owner, studio);
    expect(await shows(h, hadi)).toBe(true);
    expect((await h.app.request(`/v1/clients/${studio}`, { method: 'DELETE', headers: hadi.auth })).status).toBe(204);
    expect(await shows(h, hadi)).toBe(false);
  });

  it('never an owner, a co-owner or a team member of the business', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const studio = await businessOf(h, owner);
    await shared(h, owner, studio);
    const coOwner = await coOwnerOf(h as never, studio);
    const member = await person(h, { sharing: false });
    await h.store.memberships.grant(member.userId, studio, h.now());
    for (const role of ['BOOKKEEPER', 'SUBMITTER'] as const) {
      await reroleMember(h.store, member.userId, studio, role);
      expect(await shows(h, member), role).toBe(false);
    }
    for (const who of [owner, coOwner]) expect(await shows(h, who)).toBe(false);
  });

  it('an accountant who then joins that business’s team no longer has it from there', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const studio = await businessOf(h, owner);
    const hadi = await shared(h, owner, studio);
    await h.store.memberships.grant(hadi.userId, studio, h.now());
    await reroleMember(h.store, hadi.userId, studio, 'BOOKKEEPER');
    expect(await shows(h, hadi)).toBe(false);
  });

  it('the accountant role alone does not add it: that is the other way in', async () => {
    const h = accountantHarness();
    const lina = await person(h, { sharing: false });
    await h.store.provision.setApproval({ userId: lina.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
    const { user } = await meOf(h, lina);
    expect(user.roles.accountant).toBe(true);
    expect(user.features).not.toContain('client_books');
  });
});
