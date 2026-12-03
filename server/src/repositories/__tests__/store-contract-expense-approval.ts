import { describe, expect, it } from 'vitest';
import type { CreateExpenseInput, LedgerStore } from '../ports.js';

/**
 * MUT-307 (firm-books §5.2, AC4): money totals exclude waiting and rejected expenses, on the memory store and on
 * Postgres alike; lists filter by state only when asked; a decision is a versioned update; the owner's switch is
 * audited once per change.
 */
export function describeLedgerStoreExpenseApprovalContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 10, 20, 10, 0, 0, ms));

  async function world(store: LedgerStore) {
    const firm = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'Omar', passwordHash: 'x', locale: 'en', organizationId: firm.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const expense = (amountMinor: bigint, over: Partial<CreateExpenseInput> = {}): CreateExpenseInput => ({
      organizationId: firm.id, occurredOn: '2026-11-20', amountMinor, currency: 'ILS', title: 'Taxi', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null,
      vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id, ...over,
    });
    return { firm, user, expense };
  }

  describe(`${name} LedgerStore expense approval contract (MUT-307)`, () => {
    it('an expense without a state is APPROVED (bill postings, statements, every older caller)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense(500n), at(1));
      expect(e.approval ?? 'APPROVED').toBe('APPROVED');
      expect((await store.expenses.list(w.firm.id, { approval: 'APPROVED' }, { limit: 10, cursor: null })).items.map((x) => x.id)).toEqual([e.id]);
    });

    it('totals count APPROVED only; lists and row counts keep every state unless asked', async () => {
      const store = await makeStore();
      const w = await world(store);
      const ok = await store.expenses.create(w.expense(1_000n), at(1));
      const waiting = await store.expenses.create(w.expense(700n, { approval: 'PENDING' }), at(2));
      expect(waiting.approval).toBe('PENDING');
      expect(await store.expenses.totalsByCurrency(w.firm.id, { approval: 'APPROVED' })).toEqual([{ currency: 'ILS', totalMinor: 1_000n, count: 1 }]);
      expect(await store.expenses.totalsByCurrency(w.firm.id, {})).toEqual([{ currency: 'ILS', totalMinor: 1_700n, count: 2 }]);
      expect((await store.expenses.list(w.firm.id, {}, { limit: 10, cursor: null })).items).toHaveLength(2);
      expect((await store.expenses.list(w.firm.id, { approval: 'PENDING' }, { limit: 10, cursor: null })).items.map((x) => x.id)).toEqual([waiting.id]);
      expect((await store.expenses.list(w.firm.id, { approval: 'APPROVED', from: '2026-11-01', to: '2026-11-30' }, { limit: 10, cursor: null })).items.map((x) => x.id)).toEqual([ok.id]);
    });

    it('a rejection carries its reason; a reason without REJECTED (or REJECTED without one) is refused', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense(700n, { approval: 'PENDING' }), at(1));
      const rejected = await store.expenses.update(w.firm.id, e.id, e.version, { approval: 'REJECTED', rejectionReason: 'Unreadable', decidedByUserId: w.user.id, decidedAt: at(2) }, at(2));
      expect(rejected.kind).toBe('updated');
      if (rejected.kind !== 'updated') return;
      expect(rejected.record).toMatchObject({ approval: 'REJECTED', rejectionReason: 'Unreadable', decidedByUserId: w.user.id, decidedAt: at(2) });
      expect(await store.expenses.totalsByCurrency(w.firm.id, { approval: 'APPROVED' })).toEqual([]);
      await expect(store.expenses.update(w.firm.id, e.id, rejected.record.version, { approval: 'PENDING' }, at(3))).rejects.toThrow(/rejection_reason/);
      await expect(store.expenses.create(w.expense(1n, { approval: 'REJECTED' }), at(3))).rejects.toThrow(/rejection_reason/);
      // A second decision on the old version is stale (two approvers at once land once).
      expect((await store.expenses.update(w.firm.id, e.id, e.version, { approval: 'APPROVED' }, at(4))).kind).toBe('stale');
    });

    it('the owner’s switch writes and audits only a change', async () => {
      const store = await makeStore();
      const w = await world(store);
      const audit = { actorId: w.user.id, requestId: null };
      const on = await store.organizations.setRequireApproval(w.firm.id, true, at(1), audit);
      expect(on).toMatchObject({ kind: 'updated', changed: true, organization: { requireApproval: true } });
      expect(await store.organizations.setRequireApproval(w.firm.id, true, at(2), audit)).toMatchObject({ changed: false });
      expect((await store.organizations.getById(w.firm.id))?.requireApproval).toBe(true);
      const events = await store.audit.list(w.firm.id, {}, { limit: 20, cursor: null });
      expect(events.items.filter((e) => e.action === 'firm.approval_changed')).toHaveLength(1);
      expect(await store.organizations.setRequireApproval('00000000-0000-4000-8000-000000000000', true, at(3), audit)).toEqual({ kind: 'not_found' });
    });
  });
}
