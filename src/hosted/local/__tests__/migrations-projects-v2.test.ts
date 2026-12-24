import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import type { ProjectRecord } from '../../../../server/src/repositories/ports.js';
import { createLocalApp } from '../createLocalApp.js';
import { LOCAL_PERSON_EMAIL, mintLocalSession } from '../mintLocalSession.js';
import { addProjectFields, LOCAL_FORMAT_VERSION, migrate, type StoredSnapshot } from '../migrations/index.js';

/**
 * MUT-1456 (ADR-475): a device's projects gain dates and notes (29 → 30) and a map of which project each group became
 * (45 → 46). MUT-2470: its groups stay groups (events) with projects on too; the map stays empty.
 */

const AT = new Date('2026-12-08T08:00:00.000Z');

async function formatTwentyNine(email = 'rana@studio.ps') {
  const store = new MemoryLedgerStore();
  const { user, personalOrganization: p } = await store.users.create({ email, displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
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
  const snapshot = { formatVersion: 29, stateVersion: 4, savedAt: AT, maps: { ...rest, projs } } as unknown as StoredSnapshot;
  return { snapshot, orgId: p.id, short: short.id, open: open.id, both: both.id, late: late.id, onMatter: onMatter.id, matter: matter.id, leftOut: leftOut.id };
}

describe('29 → 30 (MUT-1456): project dates and notes', () => {
  it('adds null dates and notes, changes nothing else, and leaves groups alone', async () => {
    const t = await formatTwentyNine();
    const after = addProjectFields(t.snapshot);
    expect((after.maps.projs as Map<string, ProjectRecord>).get(t.matter)).toMatchObject({ name: 'Website', customerId: expect.any(String), currency: 'ILS', startOn: null, endOn: null, notes: null });
    expect(after.maps.expGroups.has(t.short)).toBe(true);
    expect(after.maps.exps).toBe(t.snapshot.maps.exps);
  });
});

describe('groups stay events with projects on (MUT-2470)', () => {
  it('keeps every group and adds no project, whatever the build says about projects', async () => {
    const t = await formatTwentyNine();
    const after = migrate(t.snapshot);
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.expGroups.keys()].sort()).toEqual([t.short, t.open].sort());
    expect(after.maps.projs.size).toBe(1);
    expect(after.maps.groupProjects.size).toBe(0);
    expect(after.maps.exps.get(t.both)?.projectId).toBeNull();
  });

  it('answers the group routes signed out with projects on: the events, their expenses, and a matter expense in both', async () => {
    const t = await formatTwentyNine(LOCAL_PERSON_EMAIL);
    const store = new MemoryLedgerStore();
    store.restore(migrate(t.snapshot));
    const now = () => AT;
    const { token } = await mintLocalSession(store, now, 'ar');
    const app = createLocalApp({ store, now, projectsV2: true });
    const get = (path: string) => app.fetch(new Request(`http://local${path}`, { headers: { Authorization: `Bearer ${token}`, 'X-Mutaba3a-Profile': t.orgId } }));
    const list = await get('/v1/expense-groups');
    expect(list.status).toBe(200);
    const { items } = (await list.json()) as { items: Array<{ id: string }> };
    expect(items.map((g) => g.id).sort()).toEqual([t.short, t.open].sort());
    const inShort = (await (await get(`/v1/expenses?groupId=${t.short}`)).json()) as { items: Array<{ id: string }> };
    expect(inShort.items.map((e) => e.id).sort()).toEqual([t.both, t.onMatter].sort());
    const onMatter = (await (await get(`/v1/expenses?projectId=${t.matter}`)).json()) as { items: Array<{ id: string }> };
    expect(onMatter.items.map((e) => e.id)).toEqual([t.onMatter]);
  });
});
