import { describe, expect, it } from 'vitest';
import { PeriodClosed } from '../../close/period.js';
import type { CreateExpenseInput, LedgerStore } from '../ports.js';

/**
 * MUT-312 (firm-books §9, D2, DR10): the month close on both stores. The watermark moves one month at a time; every
 * expense write dated in a closed month throws PeriodClosed (create, a change of the old or the new date, an approval
 * decision, delete, move); a close is refused while the month has waiting expenses; only the latest closed month reopens.
 */
export function describeLedgerStoreMonthCloseContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 10, 20, 10, 0, 0, ms));

  async function world(store: LedgerStore) {
    const firm = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const other = await store.organizations.create({ name: 'Other', slug: `other-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'Sami', passwordHash: 'x', locale: 'en', organizationId: firm.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    await store.organizations.setFirm(firm.id, { enabled: true, ownerUserIds: [user.id] }, at(0), { actorId: null, requestId: null });
    const expense = (occurredOn: string, over: Partial<CreateExpenseInput> = {}): CreateExpenseInput => ({
      organizationId: firm.id, occurredOn, amountMinor: 1_000n, currency: 'ILS', title: 'Court fee', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null,
      vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id, ...over,
    });
    const audit = { actorId: user.id, requestId: null };
    return { firm, other, user, expense, audit };
  }

  describe(`${name} LedgerStore month close contract (MUT-312)`, () => {
    it('closes one month at a time, audited, and reopens only the latest with its reason', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.organizations.closeMonth(w.firm.id, '2026-09', null, at(1), w.audit)).toMatchObject({ kind: 'closed', organization: { closedThroughMonth: '2026-09' } });
      expect(await store.organizations.closeMonth(w.firm.id, '2026-10', null, at(2), w.audit)).toEqual({ kind: 'moved', closedThrough: '2026-09' });
      expect(await store.organizations.closeMonth(w.firm.id, '2026-10', '2026-09', at(3), w.audit)).toMatchObject({ kind: 'closed' });
      expect(await store.organizations.reopenMonth(w.firm.id, '2026-09', 'fix', at(4), w.audit)).toEqual({ kind: 'not_latest', closedThrough: '2026-10' });
      expect(await store.organizations.reopenMonth(w.firm.id, '2026-10', 'Wrong date on a fee', at(5), w.audit)).toMatchObject({ kind: 'reopened', organization: { closedThroughMonth: '2026-09' } });
      const events = (await store.audit.list(w.firm.id, {}, { limit: 50, cursor: null })).items;
      expect(events.filter((e) => e.action === 'period.closed')).toHaveLength(2);
      expect(events.find((e) => e.action === 'period.reopened')).toMatchObject({ actorType: 'USER', actorId: w.user.id, metadata: { month: '2026-10', reason: 'Wrong date on a fee' } });
      expect((await store.organizations.getById(w.firm.id))?.closedThroughMonth).toBe('2026-09');
    });

    it('refuses a close while an expense in those months waits for approval (DR10)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const waiting = await store.expenses.create(w.expense('2026-10-05', { approval: 'PENDING' }), at(1));
      await store.expenses.create(w.expense('2026-11-05', { approval: 'PENDING' }), at(1));
      expect(await store.organizations.closeMonth(w.firm.id, '2026-10', null, at(2), w.audit)).toEqual({ kind: 'pending', count: 1, ids: [waiting.id] });
      await store.expenses.update(w.firm.id, waiting.id, waiting.version, { approval: 'APPROVED' }, at(3));
      expect(await store.organizations.closeMonth(w.firm.id, '2026-10', null, at(4), w.audit)).toMatchObject({ kind: 'closed' });
    });

    it('refuses every expense write dated in a closed month, and nothing in an open one', async () => {
      const store = await makeStore();
      const w = await world(store);
      const sep = await store.expenses.create(w.expense('2026-09-10'), at(1));
      const oct = await store.expenses.create(w.expense('2026-10-10', { approval: 'PENDING' }), at(1));
      await store.expenses.update(w.firm.id, oct.id, oct.version, { approval: 'APPROVED' }, at(2));
      await store.organizations.closeMonth(w.firm.id, '2026-09', null, at(3), w.audit);
      await expect(store.expenses.create(w.expense('2026-09-30'), at(4))).rejects.toBeInstanceOf(PeriodClosed);
      await expect(store.expenses.create(w.expense('2026-08-01'), at(4))).rejects.toMatchObject({ month: '2026-08', closedThrough: '2026-09' });
      // The old date closed, or the new one:
      await expect(store.expenses.update(w.firm.id, sep.id, sep.version, { title: 'x' }, at(4))).rejects.toBeInstanceOf(PeriodClosed);
      const octNow = (await store.expenses.getById(w.firm.id, oct.id))!;
      await expect(store.expenses.update(w.firm.id, oct.id, octNow.version, { occurredOn: '2026-09-29' }, at(4))).rejects.toBeInstanceOf(PeriodClosed);
      await expect(store.expenses.softDelete(w.firm.id, sep.id, at(4), 'remove')).rejects.toBeInstanceOf(PeriodClosed);
      await expect(store.expenses.moveToProfile({ organizationId: w.firm.id, expenseId: sep.id, targetOrganizationId: w.other.id, expectedVersion: sep.version, patch: {}, receiptKeys: {}, approvedCategoryId: null, abandonedBefore: at(0), audit: [], at: at(4) })).rejects.toBeInstanceOf(PeriodClosed);
      // October is open: it changes, and it is still there.
      expect((await store.expenses.update(w.firm.id, oct.id, octNow.version, { title: 'Court fee (Oct)' }, at(5))).kind).toBe('updated');
      expect((await store.expenses.create(w.expense('2026-10-01'), at(5))).occurredOn).toBe('2026-10-01');
      expect((await store.expenses.getById(w.firm.id, sep.id))?.deletedAt).toBeNull();
    });

    it('locks nothing on a profile without a close', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense('2020-01-01', { organizationId: w.other.id }), at(1));
      expect(e.occurredOn).toBe('2020-01-01');
    });
  });
}
