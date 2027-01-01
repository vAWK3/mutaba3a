import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { TeamProfileDecision, TeamProfilesView } from '../identity/team-profiles.js';
import { accountantHarness, businessOf, person, read } from './helpers/accountants.js';

/**
 * BAR-69: /v1/me with the Team profile list on. The phone app and the portal read the same shape as before (AC5):
 * profiles keep every key, a removed TEAM business leaves the list, and no-access businesses come apart as `teamNoAccess`.
 */
function viewThat(decide: (userId: string, ids: readonly string[]) => TeamProfileDecision | null): TeamProfilesView & { asked: string[][] } {
  const asked: string[][] = [];
  return { asked, decide: async (userId, ids) => { asked.push([...ids]); return decide(userId, ids); } };
}

describe('/v1/me with the Team profile list (BAR-69)', () => {
  it('keeps the profile shape, leaves a removed TEAM business out, lists no-access ones apart', async () => {
    const store = new MemoryLedgerStore();
    let removed = '';
    const view = viewThat(() => ({ hide: new Set([removed]), noAccess: [{ id: 'team-org', name: 'Zeituna Restaurant' }] }));
    const off = accountantHarness({ store });
    const on = accountantHarness({ store, teamProfiles: view });
    const who = await person(off, { sharing: false });
    const kept = await businessOf(off, who, 'Haddad Studio');
    removed = await businessOf(off, who, 'Hadi Carpentry');

    const before = await read(await off.app.request('/v1/me', { headers: who.auth }));
    const after = await read(await on.app.request('/v1/me', { headers: who.auth }));

    expect(before.teamNoAccess).toBeUndefined();
    expect(after.profiles.map((p: { id: string }) => p.id)).toEqual(before.profiles.map((p: { id: string }) => p.id).filter((id: string) => id !== removed));
    expect(after.profiles.find((p: { id: string }) => p.id === kept)).toEqual(before.profiles.find((p: { id: string }) => p.id === kept));
    expect(after.teamNoAccess).toEqual([{ id: 'team-org', name: 'Zeituna Restaurant' }]);
    expect(Object.keys(after).sort()).toEqual([...Object.keys(before), 'teamNoAccess'].sort());
  });

  it('BAR-131: a business the person owns elsewhere is added before the list is read, so the first visit shows it', async () => {
    const store = new MemoryLedgerStore();
    const off = accountantHarness({ store });
    const who = await person(off, { sharing: false });
    const organizationId = '0b9f6a52-6c0e-4c8b-9d3e-5a1f2c7d8e90';
    const ownerUserId = (await read(await off.app.request('/v1/me', { headers: who.auth }))).user.id;
    const h = accountantHarness({
      store,
      addOwnedTeamBusinesses: async (userId) => {
        expect(userId).toBe(ownerUserId);
        await store.partnerProfiles.addFromTeam({ organizationId, ownerUserId, name: 'Olive Press', slug: 'olive-press', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', freeBusinessCap: 1, home: 'makhzan', connection: null, requestId: null, at: new Date() });
      },
    });
    const me = await read(await h.app.request('/v1/me', { headers: who.auth }));
    expect(me.profiles).toEqual(expect.arrayContaining([expect.objectContaining({ id: organizationId, name: 'Olive Press', type: 'BUSINESS' })]));
  });

  it('never asks about the personal profile', async () => {
    const store = new MemoryLedgerStore();
    const view = viewThat(() => null);
    const h = accountantHarness({ store, teamProfiles: view });
    const who = await person(h, { sharing: false });
    const biz = await businessOf(h, who);
    await h.app.request('/v1/me', { headers: who.auth });
    expect(view.asked.at(-1)).toEqual([biz]);
    expect(view.asked.flat()).not.toContain(who.personalId);
  });
});
