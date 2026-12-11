import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import type { ProjectRecord } from '../../../../server/src/repositories/ports.js';
import { addProjectFields, migrate, type StoredSnapshot } from '../migrations/index.js';

/** MUT-1456 (ADR-475), 29 → 30: a device's projects gain dates and notes (null). Its groups stay groups until projects_v2. */

const AT = new Date('2026-12-08T08:00:00.000Z');

async function formatTwentyNine(): Promise<{ snapshot: StoredSnapshot; matterId: string; groupId: string }> {
  const store = new MemoryLedgerStore();
  const { user, personalOrganization: p } = await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
  const customer = await store.customers.create({ organizationId: p.id, name: 'Orbit', email: null, phone: null, notes: null }, AT);
  const matter = await store.projects.create({ organizationId: p.id, customerId: customer.id, name: 'Website', currency: 'ILS' }, AT);
  const group = await store.expenseGroups.create({ organizationId: p.id, name: 'Trip', startOn: '2026-10-01', endOn: '2026-10-10', notes: null, createdByUserId: user.id }, AT);
  const { maps } = store.snapshot();
  const projs = new Map([...maps.projs].map(([id, project]) => [id, Object.fromEntries(Object.entries(project).filter(([f]) => !['startOn', 'endOn', 'notes'].includes(f)))]));
  return { snapshot: { formatVersion: 29, stateVersion: 4, savedAt: AT, maps: { ...maps, projs } as unknown as StoredSnapshot['maps'] }, matterId: matter.id, groupId: group.id };
}

describe('29 → 30 (MUT-1456): project dates and notes', () => {
  it('adds null dates and notes, changes nothing else, and leaves groups alone', async () => {
    const { snapshot, matterId, groupId } = await formatTwentyNine();
    const after = addProjectFields(snapshot);
    expect((after.maps.projs as Map<string, ProjectRecord>).get(matterId)).toMatchObject({ name: 'Website', customerId: expect.any(String), currency: 'ILS', startOn: null, endOn: null, notes: null });
    expect(after.maps.expGroups.has(groupId)).toBe(true);
    expect(after.maps.exps).toBe(snapshot.maps.exps);
  });

  it('is reached by migrate()', async () => {
    const { snapshot } = await formatTwentyNine();
    // MUT-1472: then on to 31 (payment accounts), 32 (MUT-1606, transfer details) 33 (MUT-1621, customer kind) and 34 (MUT-1443, cheques) and 35 (MUT-1639, issuer), the current format.
    const migrated = migrate(snapshot);
    expect(migrated.formatVersion).toBe(37);
    expect((migrated.maps.projs as Map<string, ProjectRecord>).size).toBeGreaterThan(0);
  });
});
