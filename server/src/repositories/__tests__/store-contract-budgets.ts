import { describe, expect, it } from 'vitest';
import type { BudgetActor, BudgetLineRecord, LedgerStore, NewBudgetLine } from '../ports.js';

/** MUT-1515 (ADR-743) storage contract: budgets, their lines, the transfer both profiles read, and a line's history. */
export function describeLedgerStoreBudgetsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2027, 2, 10, 10, 0, 0, ms));
  const line = (over: Partial<NewBudgetLine> = {}): NewBudgetLine => ({ direction: 'OUT', name: null, currency: 'ILS', amounts: { '2027-03': 110_000n, '2027-04': 110_000n }, categoryId: null, customerId: null, projectId: null, transferProfileId: null, source: 'TYPED', ...over });

  async function world() {
    const store = await makeStore();
    const org = (label: string) => store.organizations.create({ name: label, slug: `${label}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const [a, b] = [await org('studio'), await org('home')];
    const { user } = await store.users.create({ email: `p-${unique()}@studio.ps`, displayName: 'Rana', passwordHash: 'x', locale: 'ar', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const fuel = await store.expenseCategories.create(a.id, { name: 'Fuel', color: null }, at(0));
    const rent = await store.expenseCategories.create(a.id, { name: 'Rent', color: null }, at(0));
    const actor: BudgetActor = { userId: user.id, office: false };
    const create = async (lines: NewBudgetLine[] = [], over: { fiscalYear?: number; cap?: number | null; startMonth?: number; organizationId?: string } = {}) => store.budgets.create({ organizationId: a.id, fiscalYear: 2027, startMonth: 1, preparedByUserId: null, lines, actor, cap: null, ...over }, at(1));
    const created = async (lines: NewBudgetLine[] = [], over = {}) => {
      const r = await create(lines, over);
      if (r.kind !== 'created') throw new Error(r.kind);
      return r;
    };
    return { store, a, b, user, fuel, rent, actor, create, created };
  }

  describe(`${name} LedgerStore budgets contract (MUT-1515)`, () => {
    it('creates one draft per year with its lines in order, and reads it inside its profile only', async () => {
      const w = await world();
      const { budget, lines } = await w.created([line({ categoryId: w.fuel.id, name: 'Petrol', amounts: { '2027-04': 1n, '2027-03': 10n ** 15n - 1n, '2027-05': 0n } }), line({ categoryId: w.rent.id, currency: 'USD' })]);
      expect(budget).toMatchObject({ organizationId: w.a.id, fiscalYear: 2027, startMonth: 1, status: 'DRAFT', approvedAt: null, version: 1 });
      expect(lines[0]).toMatchObject({ name: 'Petrol', amounts: { '2027-03': 10n ** 15n - 1n, '2027-04': 1n }, createdByUserId: w.user.id, createdByOffice: false, changedAt: null, version: 1 });
      expect((await w.store.budgets.linesOf(budget)).map((l) => l.categoryId)).toEqual([w.fuel.id, w.rent.id]);
      expect(await w.create()).toMatchObject({ kind: 'exists', budget: { id: budget.id } });
      await w.created([], { fiscalYear: 2026 });
      expect((await w.store.budgets.list(w.a.id)).map((b) => b.fiscalYear)).toEqual([2026, 2027]);
      expect(await w.store.budgets.getById(w.b.id, budget.id)).toBeNull();
      expect(await w.store.budgets.getLine(w.b.id, lines[0]!.id)).toBeNull();
    });

    it('refuses a second line for the same thing, and lines past the cap; nothing is written', async () => {
      const w = await world();
      expect(await w.create([line({ categoryId: w.fuel.id }), line({ categoryId: w.fuel.id })])).toMatchObject({ kind: 'duplicate', line: { categoryId: w.fuel.id } });
      expect(await w.create([line(), line({ currency: 'USD' })], { cap: 1 })).toEqual({ kind: 'cap', used: 0 });
      expect(await w.store.budgets.list(w.a.id)).toEqual([]);
      const { budget } = await w.created([line({ categoryId: w.fuel.id })]);
      const add = (lines: NewBudgetLine[], cap: number | null) => w.store.budgets.addLines({ organizationId: w.a.id, budgetId: budget.id, lines, actor: w.actor, cap }, at(2));
      expect(await add([line({ categoryId: w.rent.id }), line({ categoryId: w.fuel.id })], null)).toMatchObject({ kind: 'duplicate' });
      expect(await add([line({ categoryId: w.rent.id })], 1)).toEqual({ kind: 'cap', used: 1 });
      expect(await add([line({ categoryId: w.fuel.id, currency: 'USD' })], 2)).toMatchObject({ kind: 'added' });
      expect(await w.store.budgets.linesOf(budget)).toHaveLength(2);
    });

    it('changes a line at its version and keeps what changed, month by month', async () => {
      const w = await world();
      const { budget, lines } = await w.created([line({ categoryId: w.fuel.id }), line({ categoryId: w.rent.id })]);
      const id = lines[0]!.id;
      expect(await w.store.budgets.updateLine(w.a.id, id, 9, { name: 'x' }, w.actor, at(2))).toMatchObject({ kind: 'stale', record: { version: 1 } });
      expect(await w.store.budgets.updateLine(w.a.id, id, 1, { categoryId: w.rent.id }, w.actor, at(2))).toMatchObject({ kind: 'duplicate' });
      expect(await w.store.budgets.updateLine(w.a.id, id, 1, { name: 'Petrol' }, w.actor, at(2))).toMatchObject({ kind: 'updated', record: { name: 'Petrol', version: 2 } });
      expect(await w.store.budgets.changesOf(w.a.id, id)).toEqual([]);
      await w.store.budgets.updateLine(w.a.id, id, 2, { amounts: { '2027-03': 110_000n, '2027-04': 130_000n } }, { ...w.actor, office: true }, at(3));
      await w.store.budgets.updateLine(w.a.id, id, 3, { amounts: { '2027-04': 130_000n } }, w.actor, at(4));
      expect(await w.store.budgets.changesOf(w.a.id, id)).toMatchObject([
        { byOffice: false, before: { '2027-03': 110_000n }, after: { '2027-03': 0n } },
        { byOffice: true, userId: w.user.id, before: { '2027-04': 110_000n }, after: { '2027-04': 130_000n } },
      ]);
      expect((await w.store.budgets.linesOf(budget))[0]).toMatchObject({ changedByOffice: false, changedAt: at(4), version: 4 });
    });

    it('approves at the version and goes back to draft; only a draft is deleted, with its lines and history', async () => {
      const w = await world();
      const { budget, lines } = await w.created([line()]);
      expect(await w.store.budgets.setStatus(w.a.id, budget.id, 5, 'APPROVED', w.user.id, at(2))).toMatchObject({ kind: 'stale' });
      expect(await w.store.budgets.setStatus(w.b.id, budget.id, 1, 'APPROVED', w.user.id, at(2))).toEqual({ kind: 'not_found' });
      expect(await w.store.budgets.setStatus(w.a.id, budget.id, 1, 'APPROVED', w.user.id, at(2))).toMatchObject({ kind: 'updated', record: { status: 'APPROVED', approvedAt: at(2), approvedByUserId: w.user.id, version: 2 } });
      expect(await w.store.budgets.deleteDraft(w.a.id, budget.id)).toBe(false);
      expect(await w.store.budgets.setStatus(w.a.id, budget.id, 2, 'DRAFT', w.user.id, at(3))).toMatchObject({ kind: 'updated', record: { status: 'DRAFT', approvedAt: null, approvedByUserId: null } });
      await w.store.budgets.updateLine(w.a.id, lines[0]!.id, 1, { amounts: { '2027-03': 1n } }, w.actor, at(4));
      expect(await w.store.budgets.deleteDraft(w.a.id, budget.id)).toBe(true);
      expect(await w.store.budgets.getLine(w.a.id, lines[0]!.id)).toBeNull();
      expect(await w.store.budgets.deleteDraft(w.a.id, budget.id)).toBe(false);
    });

    it('removes and restores; an ended line stays readable, a deleted one doesn’t', async () => {
      const w = await world();
      const { budget, lines } = await w.created([line({ categoryId: w.fuel.id }), line({ categoryId: w.rent.id })]);
      const [fuel, rent] = lines as [BudgetLineRecord, BudgetLineRecord];
      expect((await w.store.budgets.removeLines(w.a.id, [fuel.id], '2027-04', w.actor, at(2))).map((l) => l.endedFrom)).toEqual(['2027-04']);
      expect(await w.store.budgets.removeLines(w.a.id, [rent.id, fuel.id], null, w.actor, at(2))).toHaveLength(1);
      expect((await w.store.budgets.linesOf(budget)).map((l) => l.id)).toEqual([fuel.id]);
      expect(await w.store.budgets.updateLine(w.a.id, fuel.id, 2, { name: 'x' }, w.actor, at(3))).toEqual({ kind: 'not_found' });
      expect(await w.store.budgets.restoreLines(w.a.id, [fuel.id, rent.id], 1, at(3))).toEqual({ kind: 'cap', used: 0 });
      expect(await w.store.budgets.restoreLines(w.a.id, [fuel.id, rent.id], null, at(3))).toMatchObject({ kind: 'added', lines: [{ deletedAt: null, endedFrom: null }, { deletedAt: null }] });
      expect(await w.store.budgets.restoreLines(w.a.id, [fuel.id], null, at(3))).toEqual({ kind: 'not_found' });
      await w.store.budgets.removeLines(w.a.id, [fuel.id], null, w.actor, at(4));
      await w.store.budgets.addLines({ organizationId: w.a.id, budgetId: budget.id, lines: [line({ categoryId: w.fuel.id })], actor: w.actor, cap: null }, at(5));
      expect(await w.store.budgets.restoreLines(w.a.id, [fuel.id], null, at(6))).toMatchObject({ kind: 'duplicate' });
    });

    it('a transfer is one line both profiles read and change, on the other’s own year', async () => {
      const w = await world();
      const { budget, lines } = await w.created([line({ direction: 'TRANSFER', transferProfileId: w.b.id })]);
      const other = { id: '00000000-0000-4000-8000-00000000000b', organizationId: w.b.id, startMonth: 4 };
      expect((await w.store.budgets.linesOf({ ...other, fiscalYear: 2027 })).map((l) => l.id)).toEqual([lines[0]!.id]);
      expect((await w.store.budgets.linesOf({ ...other, fiscalYear: 2026 })).map((l) => l.id)).toEqual([lines[0]!.id]);
      expect(await w.store.budgets.linesOf({ ...other, fiscalYear: 2025 })).toEqual([]);
      expect(await w.store.budgets.updateLine(w.b.id, lines[0]!.id, 1, { amounts: { '2027-03': 5n } }, w.actor, at(2))).toMatchObject({ kind: 'updated' });
      expect((await w.store.budgets.linesOf(budget))[0]!.amounts).toEqual({ '2027-03': 5n });
      expect(await w.store.budgets.changesOf(w.b.id, lines[0]!.id)).toHaveLength(1);
      expect(await w.store.budgets.removeLines(w.b.id, [lines[0]!.id], null, w.actor, at(3))).toHaveLength(1);
      expect(await w.store.budgets.linesOf(budget)).toEqual([]);
    });

    it('moving the financial year moves drafts by calendar month and leaves approved budgets alone', async () => {
      const w = await world();
      expect(await w.store.budgets.fiscalStartOf(w.a.id)).toBe(1);
      const draft = await w.created([line({ amounts: { '2027-01': 3n, '2027-06': 6n } })]);
      const approved = await w.created([line({ amounts: { '2026-01': 3n } })], { fiscalYear: 2026 });
      await w.store.budgets.setStatus(w.a.id, approved.budget.id, 1, 'APPROVED', w.user.id, at(2));
      await w.store.budgets.setFiscalStart(w.a.id, 4, at(3));
      expect(await w.store.budgets.fiscalStartOf(w.a.id)).toBe(4);
      expect(await w.store.budgets.fiscalStartOf(w.b.id)).toBe(1);
      const [kept, moved] = await w.store.budgets.list(w.a.id);
      expect([kept!.startMonth, moved!.startMonth]).toEqual([1, 4]);
      expect((await w.store.budgets.linesOf(moved!))[0]!.amounts).toEqual({ '2027-06': 6n, '2028-01': 3n });
      expect((await w.store.budgets.linesOf(kept!))[0]!.amounts).toEqual({ '2026-01': 3n });
      await w.store.budgets.setFiscalStart(w.a.id, 1, at(4));
      expect((await w.store.budgets.getLine(w.a.id, draft.lines[0]!.id))!.amounts).toEqual({ '2027-01': 3n, '2027-06': 6n });
    });
  });
}
