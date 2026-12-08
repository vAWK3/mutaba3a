import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreProfilesContract } from './store-contract-profiles.js';

describeLedgerStoreProfilesContract('Memory', async () => new MemoryLedgerStore());

describe('Memory LedgerStore: MUT-1296 switch in the local snapshot (T11)', () => {
  const at = new Date(Date.UTC(2026, 11, 6, 9, 0, 0));
  const personal = { name: 'Personal', slug: 'personal-t11', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' };

  async function businessProfile(store: MemoryLedgerStore) {
    const { user } = await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: 'x', locale: 'en', personal, at });
    const created = await store.organizations.createOwned(user.id, { name: 'Shop', slug: 'p-t11', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', issuesInvoicesElsewhere: true, at }, 6, { actorId: user.id, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    return created.organization;
  }

  it('round-trips the switch through snapshot() and restore()', async () => {
    const store = new MemoryLedgerStore();
    const org = await businessProfile(store);
    const copy = structuredClone(store.snapshot());
    const restored = new MemoryLedgerStore();
    restored.restore(copy);
    expect((await restored.organizations.getById(org.id))?.issuesInvoicesElsewhere).toBe(true);
    expect((await restored.issuing.dueInputs(org.id)).issuesElsewhere).toBe(true);
  });

  it('reads an organization stored without the field (an older local file) as off', async () => {
    const store = new MemoryLedgerStore();
    const org = await businessProfile(store);
    const copy = structuredClone(store.snapshot());
    const stored = copy.maps.orgs.get(org.id) as unknown as Record<string, unknown>;
    delete stored.issuesInvoicesElsewhere;
    const restored = new MemoryLedgerStore();
    restored.restore(copy);
    expect((await restored.organizations.getById(org.id))?.issuesInvoicesElsewhere === true).toBe(false);
    expect((await restored.issuing.dueInputs(org.id)).issuesElsewhere).toBe(false);
  });
});
