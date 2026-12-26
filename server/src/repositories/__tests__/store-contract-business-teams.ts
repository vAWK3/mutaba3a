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
  });
}
