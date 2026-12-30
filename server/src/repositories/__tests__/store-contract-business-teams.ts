import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/** BAR-46 storage contract: what MTB3A knows of each business's team in the Team service. */
export function describeLedgerStoreBusinessTeamsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (s: number) => new Date(Date.UTC(2026, 11, 26, 10, 0, s));

  describe(`${name} LedgerStore business teams contract (BAR-46)`, () => {
    it('keeps one record per business, replaced whole, and lists only the TEAM ones', async () => {
      const store = await makeStore();
      const org = async () => (await store.organizations.create({ name: 'b', slug: `b-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
      const [a, b] = [await org(), await org()];
      expect(await store.businessTeams.get(a)).toBeNull();
      await store.businessTeams.record({ organizationId: a, source: 'MIRROR', mirroredMemberIds: ['uid-1', 'invite:x'], at: at(1) });
      await store.businessTeams.record({ organizationId: b, source: 'TEAM', mirroredMemberIds: [], at: at(1) });
      expect(await store.businessTeams.get(a)).toEqual({ organizationId: a, source: 'MIRROR', mirroredMemberIds: ['uid-1', 'invite:x'], updatedAt: at(1) });
      const listed = await store.businessTeams.listTeamSourced();
      expect(listed).toContain(b);
      expect(listed).not.toContain(a);
      await store.businessTeams.record({ organizationId: a, source: 'TEAM', mirroredMemberIds: ['uid-1'], at: at(2) });
      expect(await store.businessTeams.get(a)).toEqual({ organizationId: a, source: 'TEAM', mirroredMemberIds: ['uid-1'], updatedAt: at(2) });
      expect(await store.businessTeams.listTeamSourced()).toEqual(expect.arrayContaining([a, b]));
    });

    it('adds ids to a MIRROR record without losing any written at the same time, and never to a TEAM one', async () => {
      const store = await makeStore();
      const organizationId = (await store.organizations.create({ name: 'b', slug: `b-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
      expect(await store.businessTeams.addMirrored({ organizationId, memberIds: ['uid-1'], at: at(1) })).toBe(false);
      await store.businessTeams.record({ organizationId, source: 'MIRROR', mirroredMemberIds: ['person-1'], at: at(1) });
      const added = await Promise.all(['uid-1', 'uid-2', 'uid-3', 'uid-4', 'person-1'].map((id) => store.businessTeams.addMirrored({ organizationId, memberIds: [id], at: at(2) })));
      expect(added).toEqual([true, true, true, true, true]);
      expect(await store.businessTeams.get(organizationId)).toEqual({ organizationId, source: 'MIRROR', mirroredMemberIds: ['person-1', 'uid-1', 'uid-2', 'uid-3', 'uid-4'], updatedAt: at(2) });
      await store.businessTeams.record({ organizationId, source: 'TEAM', mirroredMemberIds: [], at: at(3) });
      expect(await store.businessTeams.addMirrored({ organizationId, memberIds: ['uid-1'], at: at(4) })).toBe(false);
      expect((await store.businessTeams.get(organizationId))!.mirroredMemberIds).toEqual([]);
    });

    it('writes down a removal the team already made, where MTB3A alone may not remove, but never the creator', async () => {
      const store = await makeStore();
      const person = async () => {
        const tag = unique();
        const { user } = await store.users.create({ email: `${tag}@studio.example`, displayName: tag, passwordHash: 'h', locale: 'en', personal: { name: 'P', slug: `p-${tag}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(1) });
        return user.id;
      };
      const [owner, member] = [await person(), await person()];
      const made = await store.organizations.createOwned(owner, { name: 'B', slug: `b-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(1) }, 6, { actorId: owner, requestId: null });
      if (made.kind !== 'created') throw new Error(made.kind);
      const organizationId = made.organization.id;
      await store.memberships.grant(member, organizationId, at(2));
      const remove = (userId: string, byTeam?: true) =>
        store.memberships.removeMember({ organizationId, userId, at: at(3), ...(byTeam ? { byTeam } : {}), audit: { organizationId, actorType: 'ADMIN', actorId: null, action: 'member.removed', entityType: 'user', entityId: userId, requestId: null } });
      expect(await remove(member)).toEqual({ kind: 'not_firm' });
      expect(await remove(member, true)).toMatchObject({ kind: 'removed' });
      expect(await store.memberships.find(member, organizationId)).toBeNull();
      expect(await remove(member, true)).toEqual({ kind: 'not_found' });
      expect(await remove(owner, true)).toEqual({ kind: 'creator' });
    });
  });
}
