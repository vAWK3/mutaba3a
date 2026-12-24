import { describe, expect, it } from 'vitest';
import { COUNTED } from '../../expenses/approval.js';
import { groupFilter } from '../../expenses/groups.js';
import { InsufficientCapacity, UniqueViolation } from '../memory.js';
import type { CreateExpenseInput, LedgerStore, Organization } from '../ports.js';

/**
 * MUT-1456 (ADR-475) storage contract: projects with no customer, dates and notes, the no-customer name index and
 * cap, the list's `kind`, bring back, delete when empty, and moving entries in one call, on memory and Postgres alike.
 */
export function describeLedgerStoreProjectsV2Contract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 8, 10, 0, 0, ms));
  const org = (store: LedgerStore, label: string): Promise<Organization> =>
    store.organizations.create({ name: label, slug: `${label.toLowerCase()}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });

  async function world(store: LedgerStore) {
    const a = await org(store, 'A');
    const b = await org(store, 'B');
    const { user } = await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const customer = await store.customers.create({ organizationId: a.id, name: 'Orbit', email: null, phone: null, notes: null }, at(0));
    const other = await store.customers.create({ organizationId: a.id, name: 'Nadia', email: null, phone: null, notes: null }, at(0));
    const expense = (over: Partial<CreateExpenseInput> = {}) =>
      store.expenses.create(
        { organizationId: a.id, occurredOn: '2026-12-05', amountMinor: 1_000n, currency: 'JOD', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id, ...over },
        at(1),
      );
    const project = (over: Partial<{ customerId: string | null; name: string; currency: string | null; startOn: string | null; endOn: string | null; notes: string | null }> = {}, capacity?: { noCustomerCap: number }) =>
      store.projects.create({ organizationId: a.id, customerId: null, name: 'Jordan trip', currency: null, ...over }, at(2), undefined, capacity);
    return { a, b, user, customer, other, expense, project };
  }

  const none = { expenseIds: [], receivableIds: [], paymentIds: [] };

  describe(`${name} LedgerStore projects v2 contract (MUT-1456)`, () => {
    it('creates a project with no customer, currency, dates or notes, and changes them with a version', async () => {
      const store = await makeStore();
      const w = await world(store);
      const p = await w.project({ startOn: '2026-12-01', endOn: '2026-12-10', notes: 'Amman' });
      expect(p).toMatchObject({ organizationId: w.a.id, customerId: null, currency: null, name: 'Jordan trip', startOn: '2026-12-01', endOn: '2026-12-10', notes: 'Amman', status: 'ACTIVE', archivedAt: null, version: 1 });
      expect(await store.projects.getById(w.b.id, p.id)).toBeNull();
      const updated = await store.projects.update(w.a.id, p.id, 1, { endOn: null, notes: null, currency: 'USD' }, at(3));
      expect(updated).toMatchObject({ kind: 'updated', record: { startOn: '2026-12-01', endOn: null, notes: null, currency: 'USD', version: 2 } });
      const plain = await w.project({ name: 'Plain' });
      expect(plain).toMatchObject({ startOn: null, endOn: null, notes: null });
    });

    it('keeps active no-customer names unique per profile, case-insensitive, while matters of two customers may share one', async () => {
      const store = await makeStore();
      const w = await world(store);
      const trip = await w.project();
      await expect(w.project({ name: 'JORDAN TRIP' })).rejects.toBeInstanceOf(UniqueViolation);
      await w.project({ customerId: w.customer.id, name: 'Jordan trip', currency: 'ILS' });
      await w.project({ customerId: w.other.id, name: 'Jordan trip', currency: 'ILS' });
      await store.projects.create({ organizationId: w.b.id, customerId: null, name: 'Jordan trip', currency: null }, at(3));
      const other = await w.project({ name: 'Other' });
      await expect(store.projects.update(w.a.id, other.id, 1, { name: 'jordan trip' }, at(4))).rejects.toBeInstanceOf(UniqueViolation);
      expect(await store.projects.findActiveByName(w.a.id, null, 'JORDAN trip')).toMatchObject({ id: trip.id });
      expect(await store.projects.findActiveByName(w.a.id, null, 'jordan trip', trip.id)).toBeNull();
      expect(await store.projects.findActiveByName(w.a.id, w.customer.id, 'jordan TRIP')).toMatchObject({ customerId: w.customer.id });
      // Archived, the name is free again; bringing the first back while the name is taken is refused.
      await store.projects.archive(w.a.id, trip.id, at(5));
      const again = await w.project();
      expect(again.name).toBe('Jordan trip');
      await expect(store.projects.unarchive(w.a.id, trip.id, at(6), { noCustomerCap: 200 })).rejects.toBeInstanceOf(UniqueViolation);
    });

    it('caps active no-customer projects only, and bring back counts toward the cap', async () => {
      const store = await makeStore();
      const w = await world(store);
      const first = await w.project({ name: 'One' }, { noCustomerCap: 2 });
      await w.project({ name: 'Two' }, { noCustomerCap: 2 });
      await expect(w.project({ name: 'Three' }, { noCustomerCap: 2 })).rejects.toBeInstanceOf(InsufficientCapacity);
      await w.project({ customerId: w.customer.id, name: 'Matter', currency: 'ILS' }, { noCustomerCap: 2 });
      await store.projects.archive(w.a.id, first.id, at(3));
      await w.project({ name: 'Three' }, { noCustomerCap: 2 });
      expect(await store.projects.unarchive(w.a.id, first.id, at(4), { noCustomerCap: 2 })).toBeNull();
      expect(await store.projects.unarchive(w.a.id, first.id, at(4), { noCustomerCap: 3 })).toMatchObject({ status: 'ACTIVE', archivedAt: null, version: 3 });
      expect(await store.projects.unarchive(w.a.id, first.id, at(5), { noCustomerCap: 3 })).toMatchObject({ status: 'ACTIVE', version: 3 });
    });

    it('lists matters by default, every project with kind all, and only no-customer ones with kind no-customer', async () => {
      const store = await makeStore();
      const w = await world(store);
      const trip = await w.project();
      const matter = await w.project({ customerId: w.customer.id, name: 'Website', currency: 'ILS' });
      const unpriced = await w.project({ customerId: w.customer.id, name: 'Unpriced' });
      const page = { limit: 50, cursor: null };
      expect((await store.projects.list(w.a.id, {}, page)).items.map((p) => p.id)).toEqual([matter.id]);
      expect((await store.projects.list(w.a.id, { kind: 'all' }, page)).items.map((p) => p.id).sort()).toEqual([trip.id, matter.id, unpriced.id].sort());
      expect((await store.projects.list(w.a.id, { kind: 'no-customer' }, page)).items.map((p) => p.id)).toEqual([trip.id]);
      expect((await store.projects.list(w.a.id, { kind: 'all', customerId: w.customer.id }, page)).items.map((p) => p.id).sort()).toEqual([matter.id, unpriced.id].sort());
    });

    it('moves expenses and a Received in one call, fills an empty customer, answers what moved, and undoes', async () => {
      const store = await makeStore();
      const w = await world(store);
      const trip = await w.project();
      const matter = await w.project({ customerId: w.customer.id, name: 'Website', currency: 'ILS' });
      const loose = await w.expense();
      const onTrip = await w.expense({ projectId: trip.id });
      const { payment: received } = await store.payments.create(
        { organizationId: w.a.id, customerId: null, projectId: null, currency: 'ILS', amountMinor: 5_000n, receivedOn: '2026-12-05', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: w.user.id, origin: 'CAPTURE', captureSource: null, allocations: [] },
        at(3),
      );

      const changes = await store.projects.setEntries(w.a.id, matter.id, { expenseIds: [loose.id, onTrip.id], receivableIds: [], paymentIds: [received.id] }, w.customer.id, at(4));
      expect(changes).toEqual(
        expect.arrayContaining([
          { kind: 'expense', id: loose.id, fromProjectId: null },
          { kind: 'expense', id: onTrip.id, fromProjectId: trip.id },
          { kind: 'payment', id: received.id, fromProjectId: null },
        ]),
      );
      expect(changes).toHaveLength(3);
      expect(await store.expenses.getById(w.a.id, loose.id)).toMatchObject({ projectId: matter.id, customerId: w.customer.id, version: 2 });
      expect(await store.payments.getById(w.a.id, received.id)).toMatchObject({ projectId: matter.id, customerId: w.customer.id, version: 2 });
      // Already there: nothing written.
      expect(await store.projects.setEntries(w.a.id, matter.id, { ...none, expenseIds: [loose.id] }, w.customer.id, at(5))).toEqual([]);
      expect(await store.expenses.getById(w.a.id, loose.id)).toMatchObject({ version: 2 });
      // Undo: the moved one goes back, the other comes off.
      await store.projects.setEntries(w.a.id, trip.id, { ...none, expenseIds: [onTrip.id] }, null, at(6));
      await store.projects.setEntries(w.a.id, null, { ...none, expenseIds: [loose.id] }, null, at(6));
      expect(await store.expenses.getById(w.a.id, onTrip.id)).toMatchObject({ projectId: trip.id });
      expect(await store.expenses.getById(w.a.id, loose.id)).toMatchObject({ projectId: null, customerId: w.customer.id });
    });

    it('refuses the whole call when one id is not the profile\'s', async () => {
      const store = await makeStore();
      const w = await world(store);
      const trip = await w.project();
      const mine = await w.expense();
      const theirs = await store.expenses.create(
        { organizationId: w.b.id, occurredOn: '2026-12-05', amountMinor: 1_000n, currency: 'JOD', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: w.user.id },
        at(1),
      );
      await expect(store.projects.setEntries(w.a.id, trip.id, { ...none, expenseIds: [mine.id, theirs.id] }, null, at(2))).rejects.toThrow();
      expect(await store.expenses.getById(w.a.id, mine.id)).toMatchObject({ projectId: null, version: 1 });
    });

    it('counts entries, and removes an empty project after taking it off its trashed expenses', async () => {
      const store = await makeStore();
      const w = await world(store);
      const trip = await w.project();
      const e = await w.expense({ projectId: trip.id });
      expect(await store.projects.entryCounts(w.a.id, trip.id)).toEqual({ expenses: 1, receivables: 0, payments: 0, agreements: 0, feeProposals: 0, attachments: 0, externalReferences: 0 });
      await store.expenses.softDelete(w.a.id, e.id, at(3), 'unlink');
      expect((await store.projects.entryCounts(w.a.id, trip.id)).expenses).toBe(0);
      expect(await store.projects.remove(w.b.id, trip.id)).toBe(false);
      expect(await store.projects.remove(w.a.id, trip.id)).toBe(true);
      expect(await store.projects.getById(w.a.id, trip.id)).toBeNull();
      expect(await store.projects.remove(w.a.id, trip.id)).toBe(false);
    });

    it('MUT-2470: an expense on a project dated inside an event is listed and counted by both', async () => {
      const store = await makeStore();
      const w = await world(store);
      const trip = await w.project();
      const event = await store.expenseGroups.create({ organizationId: w.a.id, name: 'Fair', startOn: '2026-12-01', endOn: '2026-12-07', notes: null, createdByUserId: w.user.id }, at(2));
      const both = await w.expense({ projectId: trip.id });
      const eventOnly = await w.expense({ occurredOn: '2026-12-02' });
      await w.expense({ occurredOn: '2026-12-20', projectId: trip.id });
      const page = { limit: 50, cursor: null };
      const inEvent = await store.expenses.list(w.a.id, { group: groupFilter(event), ...COUNTED }, page);
      expect(inEvent.items.map((e) => e.id).sort()).toEqual([both.id, eventOnly.id].sort());
      const onProject = await store.expenses.list(w.a.id, { projectId: trip.id }, page);
      expect(onProject.items.map((e) => e.id)).toContain(both.id);
      expect(await store.expenses.totalsByCurrency(w.a.id, { group: groupFilter(event), ...COUNTED })).toEqual([expect.objectContaining({ currency: 'JOD', totalMinor: 2_000n })]);
      expect(await store.expenses.totalsByCurrency(w.a.id, { projectId: trip.id, ...COUNTED })).toEqual([expect.objectContaining({ currency: 'JOD', totalMinor: 2_000n })]);
    });
  
    it('MUT-1461: two people naming the same project for one customer at once end with one project; Malafat names may repeat', async () => {
      const store = await makeStore();
      const w = await world(store);
      const make = (nameUnique: boolean, name = 'Website') => store.projects.create({ organizationId: w.a.id, customerId: w.customer.id, name, currency: 'ILS', nameUnique }, at(3));
      const race = await Promise.allSettled([make(true), make(true, 'WEBSITE'), make(true, 'website')]);
      expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      for (const r of race) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(UniqueViolation);
      // A rename and a bring back ask the same; a synced matter does not.
      const other = await make(true, 'Logo');
      await expect(store.projects.update(w.a.id, other.id, other.version, { name: 'Website', nameUnique: true }, at(3))).rejects.toBeInstanceOf(UniqueViolation);
      expect(await store.projects.getById(w.a.id, other.id)).toMatchObject({ name: 'Logo', version: other.version });
      const synced = await make(false);
      await store.projects.archive(w.a.id, synced.id, at(3));
      await expect(store.projects.unarchive(w.a.id, synced.id, at(5), { noCustomerCap: 200 })).rejects.toBeInstanceOf(UniqueViolation);
    });

    it('MUT-1780: an office keeps one matter per client, customer and currency, outside the projects list', async () => {
      const store = await makeStore();
      const w = await world(store);
      const client = w.b.id;
      const matter = (over: Partial<{ customerId: string; currency: string }> = {}, ms = 3) =>
        store.projects.officeMatter({ organizationId: w.a.id, officeClientId: client, customerId: w.customer.id, currency: 'ILS', name: 'Fees', ...over }, at(ms));
      // Two first uses at once make one matter.
      const [one, two] = await Promise.all([matter(), matter()]);
      expect(two.id).toBe(one.id);
      expect(one).toMatchObject({ organizationId: w.a.id, customerId: w.customer.id, currency: 'ILS', name: 'Fees', status: 'ACTIVE' });
      // Found by its column: renaming changes nothing.
      await store.projects.update(w.a.id, one.id, one.version, { name: 'Renamed' }, at(4));
      expect((await matter()).id).toBe(one.id);
      // Another currency, and another customer (the client relinked), are matters of their own.
      const usd = await matter({ currency: 'USD' });
      const relinked = await matter({ customerId: w.other.id });
      expect(new Set([one.id, usd.id, relinked.id]).size).toBe(3);
      // Archived, it is brought back rather than made again.
      await store.projects.archive(w.a.id, one.id, at(5));
      expect(await matter({}, 6)).toMatchObject({ id: one.id, status: 'ACTIVE', archivedAt: null });
      // Never in the list; still read by id, so its charges keep their project.
      const own = await w.project({ customerId: w.customer.id, name: 'Menu', currency: 'ILS' });
      for (const filter of [{}, { kind: 'all' as const }, { customerId: w.customer.id }, { currency: 'ILS' }]) {
        expect((await store.projects.list(w.a.id, filter, { limit: 50, cursor: null })).items.map((p) => p.id)).toEqual([own.id]);
      }
      expect(await store.projects.getById(w.a.id, one.id)).toMatchObject({ id: one.id });
      // A hidden matter holds no name: the office may have a project of its own called that (MUT-1461).
      expect(await store.projects.create({ organizationId: w.a.id, customerId: w.customer.id, name: 'Renamed', currency: 'ILS', nameUnique: true }, at(8))).toMatchObject({ name: 'Renamed' });
      // Another organization's customer is refused.
      await expect(store.projects.officeMatter({ organizationId: w.b.id, officeClientId: client, customerId: w.customer.id, currency: 'ILS', name: 'Fees' }, at(7))).rejects.toThrow();
    });
  });
}
