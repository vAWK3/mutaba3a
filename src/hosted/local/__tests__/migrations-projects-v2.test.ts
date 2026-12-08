import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import type { ExpenseRecord, ProjectRecord } from '../../../../server/src/repositories/ports.js';
import { addProjectsV2, migrate, type StoredSnapshot } from '../migrations/index.js';

/** MUT-1456 (ADR-475), 29 → 30: a device's expense groups become projects with no customer, by the server migration's rules. */

const AT = new Date('2026-12-08T08:00:00.000Z');

async function formatTwentyNine(): Promise<{ snapshot: StoredSnapshot; ids: Record<string, string> }> {
  const store = new MemoryLedgerStore();
  const { user, personalOrganization: p } = await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
  const customer = await store.customers.create({ organizationId: p.id, name: 'Orbit', email: null, phone: null, notes: null }, AT);
  const matter = await store.projects.create({ organizationId: p.id, customerId: customer.id, name: 'Website', currency: 'ILS' }, AT);
  const expense = (occurredOn: string, projectId: string | null = null) =>
    store.expenses.create({ organizationId: p.id, occurredOn, amountMinor: 1_000n, currency: 'JOD', title: null, vendor: null, categoryId: null, customerId: null, projectId, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id }, AT);
  const short = await store.expenseGroups.create({ organizationId: p.id, name: 'Trip', startOn: '2026-10-01', endOn: '2026-10-10', notes: 'Amman', createdByUserId: user.id }, new Date('2026-10-01T00:00:00Z'));
  const open = await store.expenseGroups.create({ organizationId: p.id, name: 'trip', startOn: '2026-10-05', endOn: null, notes: null, createdByUserId: user.id }, new Date('2026-10-02T00:00:00Z'));
  const both = await expense('2026-10-07');
  const late = await expense('2026-12-01');
  const onMatter = await expense('2026-10-04', matter.id);
  const leftOut = await expense('2026-11-01');
  await store.expenseGroups.setOverride(p.id, open.id, leftOut.id, 'excluded', AT);
  const { maps } = store.snapshot();
  const projs = new Map([...maps.projs].map(([id, project]) => [id, Object.fromEntries(Object.entries(project).filter(([f]) => !['startOn', 'endOn', 'notes'].includes(f)))]));
  const rest = Object.fromEntries(Object.entries(maps).filter(([name]) => name !== 'groupProjects'));
  return {
    snapshot: { formatVersion: 29, stateVersion: 4, savedAt: AT, maps: { ...rest, projs } as unknown as StoredSnapshot['maps'] },
    ids: { short: short.id, open: open.id, both: both.id, late: late.id, onMatter: onMatter.id, matter: matter.id, leftOut: leftOut.id },
  };
}

describe('29 → 30 (MUT-1456): groups become projects', () => {
  it('makes one no-customer project per group, joins its members, keeps matters, and renames a clash', async () => {
    const { snapshot, ids } = await formatTwentyNine();
    let n = 0;
    const after = addProjectsV2(snapshot, () => `00000000-0000-4000-8000-00000000000${++n}`);
    const projs = after.maps.projs as Map<string, ProjectRecord>;
    const exps = after.maps.exps as Map<string, ExpenseRecord>;
    const map = after.maps.groupProjects;
    const shortProject = projs.get(map.get(ids.short!)!.projectId)!;
    const openProject = projs.get(map.get(ids.open!)!.projectId)!;
    expect(shortProject).toMatchObject({ customerId: null, currency: null, name: 'Trip', startOn: '2026-10-01', endOn: '2026-10-10', notes: 'Amman', status: 'ACTIVE' });
    expect(openProject).toMatchObject({ name: 'trip (2)', endOn: null });
    expect(projs.get(ids.matter!)).toMatchObject({ startOn: null, endOn: null, notes: null });
    expect(exps.get(ids.both!)).toMatchObject({ projectId: shortProject.id, version: 2 });
    expect(exps.get(ids.late!)?.projectId).toBe(openProject.id);
    expect(exps.get(ids.onMatter!)?.projectId).toBe(ids.matter);
    expect(exps.get(ids.leftOut!)?.projectId).toBeNull();
    // The input snapshot is never changed.
    expect((snapshot.maps.exps as Map<string, ExpenseRecord>).get(ids.both!)?.projectId).toBeNull();
  });

  it('is reached by migrate() and restores into a store that lists the projects', async () => {
    const { snapshot } = await formatTwentyNine();
    const migrated = migrate(snapshot);
    expect(migrated.formatVersion).toBe(30);
    const store = new MemoryLedgerStore();
    store.restore({ formatVersion: migrated.formatVersion, maps: migrated.maps });
    const org = [...(migrated.maps.orgs as Map<string, { id: string }>).values()][0]!;
    const page = await store.projects.list(org.id, { kind: 'no-customer' }, { limit: 10, cursor: null });
    expect(page.items.map((p) => p.name).sort()).toEqual(['Trip', 'trip (2)']);
    expect(Object.keys(await store.expenseGroups.projectMap(org.id))).toHaveLength(2);
  });
});
