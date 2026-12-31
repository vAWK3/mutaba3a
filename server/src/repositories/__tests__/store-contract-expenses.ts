import { describe, expect, it } from 'vitest';
import { UniqueViolation } from '../memory.js';
import type { CreateExpenseInput, LedgerStore, Organization, ReceiptDocumentKind } from '../ports.js';

/** MUT-42 storage contract: expenses, expense categories and expense receipts on hosted profiles. */
export function describeLedgerStoreExpensesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 9, 11, 10, 0, 0, ms));
  const org = (store: LedgerStore, label = 'Firm'): Promise<Organization> =>
    store.organizations.create({ name: label, slug: `${label.toLowerCase()}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });

  async function world(store: LedgerStore) {
    const a = await org(store, 'A');
    const b = await org(store, 'B');
    const { user } = await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const customer = await store.customers.create({ organizationId: a.id, name: 'Haddad', email: null, phone: null, notes: null }, at(0));
    const project = await store.projects.create({ organizationId: a.id, customerId: customer.id, name: 'Sale', currency: 'USD' }, at(0));
    const expense = (over: Partial<CreateExpenseInput> = {}): CreateExpenseInput => ({
      organizationId: a.id,
      occurredOn: '2026-10-05',
      amountMinor: 12_345n,
      currency: 'ILS',
      title: 'Court fee',
      vendor: 'Court',
      categoryId: null,
      customerId: null,
      projectId: null,
      notes: null,
      vatTreatment: null,
      vatRateBasisPoints: null,
      netMinor: null,
      vatMinor: null, allocationNumber: null,
      createdByUserId: user.id,
      ...over,
    });
    return { a, b, user, customer, project, expense };
  }

  describe(`${name} LedgerStore expenses contract (MUT-42)`, () => {
    it('creates and reads an expense with every field, inside one organization only', async () => {
      const store = await makeStore();
      const w = await world(store);
      const category = await store.expenseCategories.create(w.a.id, { name: 'Court Filing Fees', color: '#f97316' }, at(0));
      const created = await store.expenses.create(w.expense({ categoryId: category.id, customerId: w.customer.id, projectId: w.project.id, notes: 'Stamp duty', amountMinor: 9_007_199_254_740_993n }), at(1));
      expect(created).toMatchObject({
        organizationId: w.a.id,
        occurredOn: '2026-10-05',
        amountMinor: 9_007_199_254_740_993n,
        currency: 'ILS',
        title: 'Court fee',
        vendor: 'Court',
        categoryId: category.id,
        customerId: w.customer.id,
        projectId: w.project.id,
        notes: 'Stamp duty',
        createdByUserId: w.user.id,
        version: 1,
        createdAt: at(1),
        updatedAt: at(1),
        deletedAt: null,
      });
      expect(await store.expenses.getById(w.a.id, created.id)).toEqual(created);
      expect(await store.expenses.getById(w.b.id, created.id)).toBeNull();
    });

    // MUT-388 removed BHD from the API, but a row written while it was supported must still round-trip untouched.
    it('MUT-280: stores a Gulf currency and its fils exactly, with no migration (VarChar(3))', async () => {
      const store = await makeStore();
      const w = await world(store);
      const created = await store.expenses.create(w.expense({ currency: 'BHD', amountMinor: 12_345n }), at(1));
      expect(await store.expenses.getById(w.a.id, created.id)).toMatchObject({ currency: 'BHD', amountMinor: 12_345n });
    });

    it('counts live expenses per category, leaving out uncategorized, deleted and other profiles’ (MUT-964)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const rent = await store.expenseCategories.create(w.a.id, { name: 'Rent', color: null }, at(0));
      const fuel = await store.expenseCategories.create(w.a.id, { name: 'Fuel', color: null }, at(0));
      await store.expenses.create(w.expense({ categoryId: rent.id }), at(1));
      const gone = await store.expenses.create(w.expense({ categoryId: rent.id }), at(2));
      await store.expenses.create(w.expense({ categoryId: fuel.id }), at(3));
      await store.expenses.create(w.expense({}), at(4));
      await store.expenses.softDelete(w.a.id, gone.id, at(5), 'remove');
      expect(await store.expenses.countsByCategory(w.a.id, {})).toEqual({ [rent.id]: 1, [fuel.id]: 1 });
      expect(await store.expenses.countsByCategory(w.b.id, {})).toEqual({});
    });

    it('lists newest first by (occurredOn, id), paginated without gaps or repeats, with every filter', async () => {
      const store = await makeStore();
      const w = await world(store);
      const cat = await store.expenseCategories.create(w.a.id, { name: 'Rent', color: null }, at(0));
      const dates = ['2026-10-01', '2026-10-03', '2026-10-03', '2026-10-03', '2026-10-07', '2026-09-30'];
      const made = [];
      for (const [i, d] of dates.entries()) made.push(await store.expenses.create(w.expense({ occurredOn: d, ...(i === 1 ? { categoryId: cat.id, customerId: w.customer.id } : {}), ...(i === 2 ? { currency: 'USD', projectId: w.project.id, customerId: w.customer.id } : {}) }), at(i)));
      await store.expenses.create(w.expense({ organizationId: w.b.id }), at(9));

      const seen: string[] = [];
      let cursor = null;
      do {
        const page = await store.expenses.list(w.a.id, {}, { limit: 2, cursor });
        seen.push(...page.items.map((x) => x.id));
        cursor = page.nextCursor;
      } while (cursor);
      const expected = [...made].sort((x, y) => (x.occurredOn === y.occurredOn ? (x.id < y.id ? 1 : -1) : x.occurredOn < y.occurredOn ? 1 : -1)).map((x) => x.id);
      expect(seen).toEqual(expected);

      const ids = async (filter: Parameters<LedgerStore['expenses']['list']>[1]) => (await store.expenses.list(w.a.id, filter, { limit: 50, cursor: null })).items.map((x) => x.id).sort();
      expect(await ids({ from: '2026-10-03', to: '2026-10-03' })).toEqual([made[1]!.id, made[2]!.id, made[3]!.id].sort());
      expect(await ids({ from: '2026-10-04' })).toEqual([made[4]!.id]);
      expect(await ids({ to: '2026-09-30' })).toEqual([made[5]!.id]);
      expect(await ids({ currency: 'USD' })).toEqual([made[2]!.id]);
      expect(await ids({ categoryId: cat.id })).toEqual([made[1]!.id]);
      expect(await ids({ customerId: w.customer.id })).toEqual([made[1]!.id, made[2]!.id].sort());
      expect(await ids({ projectId: w.project.id })).toEqual([made[2]!.id]);
      expect(await ids({ unlinked: true })).toEqual([made[0]!.id, made[3]!.id, made[4]!.id, made[5]!.id].sort());
      // MUT-286: unlinked wins when both are set (memory previously ANDed them, which is never true since a real
      // customerId can never equal null — Prisma's where-object spread already let unlinked win, memory.ts:1639,1641).
      expect(await ids({ unlinked: true, customerId: w.customer.id })).toEqual([made[0]!.id, made[3]!.id, made[4]!.id, made[5]!.id].sort());
    });


    it('an inclusive cursor starts the page at that expense, including it, and continues exclusively (MUT-91 anchor)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const dates = ['2026-10-07', '2026-10-03', '2026-10-03', '2026-10-03', '2026-10-01'];
      const made = [];
      for (const [i, d] of dates.entries()) made.push(await store.expenses.create(w.expense({ occurredOn: d }), at(i)));
      const order = [...made].sort((x, y) => (x.occurredOn === y.occurredOn ? (x.id < y.id ? 1 : -1) : x.occurredOn < y.occurredOn ? 1 : -1));
      // A same-day tie: the anchor sits in the middle of the three 2026-10-03 rows.
      const target = order[2]!;

      const page = await store.expenses.list(w.a.id, {}, { limit: 2, cursor: { occurredOn: target.occurredOn, id: target.id, inclusive: true } });
      expect(page.items.map((x) => x.id)).toEqual([order[2]!.id, order[3]!.id]);
      expect(page.nextCursor).toEqual({ occurredOn: order[3]!.occurredOn, id: order[3]!.id });

      const rest = await store.expenses.list(w.a.id, {}, { limit: 50, cursor: page.nextCursor });
      expect(rest.items.map((x) => x.id)).toEqual([order[4]!.id]);

      // Filters still apply: the anchor's own day only.
      const sameDay = await store.expenses.list(w.a.id, { from: '2026-10-03', to: '2026-10-03' }, { limit: 50, cursor: { occurredOn: target.occurredOn, id: target.id, inclusive: true } });
      expect(sameDay.items.map((x) => x.id)).toEqual([order[2]!.id, order[3]!.id]);
    });
    it('updates optimistically: version bump, stale refused without side effects, null clears, absent keeps', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense({ notes: 'keep me', customerId: w.customer.id }), at(0));
      const updated = await store.expenses.update(w.a.id, e.id, 1, { amountMinor: 500n, vendor: null, occurredOn: '2026-10-09' }, at(1));
      expect(updated.kind).toBe('updated');
      if (updated.kind !== 'updated') return;
      expect(updated.record).toMatchObject({ amountMinor: 500n, vendor: null, occurredOn: '2026-10-09', notes: 'keep me', customerId: w.customer.id, currency: 'ILS', version: 2, updatedAt: at(1), createdAt: at(0) });
      const stale = await store.expenses.update(w.a.id, e.id, 1, { amountMinor: 1n }, at(2));
      expect(stale).toEqual({ kind: 'stale', record: updated.record });
      expect((await store.expenses.getById(w.a.id, e.id))!.amountMinor).toBe(500n);
      expect(await store.expenses.update(w.b.id, e.id, 2, { amountMinor: 1n }, at(2))).toEqual({ kind: 'not_found' });
    });

    it('MUT-557: keeps the allocation number; null clears it, absent keeps it; nine digits only (the CHECK)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense({ allocationNumber: '304512876' }), at(0));
      expect((await store.expenses.getById(w.a.id, e.id))!.allocationNumber).toBe('304512876');
      const kept = await store.expenses.update(w.a.id, e.id, 1, { notes: 'x' }, at(1));
      expect(kept.kind === 'updated' && kept.record.allocationNumber).toBe('304512876');
      const cleared = await store.expenses.update(w.a.id, e.id, 2, { allocationNumber: null }, at(2));
      expect(cleared.kind === 'updated' && cleared.record.allocationNumber).toBeNull();
      await expect(store.expenses.create(w.expense({ allocationNumber: '30451287x' }), at(3))).rejects.toThrow(/expenses_allocation_number_digits/);
    });

    it('MUT-272: moves an expense to another currency together with its amount', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense(), at(0));
      const moved = await store.expenses.update(w.a.id, e.id, 1, { amountMinor: 1234n, currency: 'JOD' }, at(1));
      expect(moved).toMatchObject({ kind: 'updated', record: { amountMinor: 1234n, currency: 'JOD', version: 2 } });
      expect(await store.expenses.getById(w.a.id, e.id)).toMatchObject({ amountMinor: 1234n, currency: 'JOD' });
    });

    it('soft-deletes: hidden from get, list and update; a second delete reports unchanged; unknown is null', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense(), at(0));
      const first = await store.expenses.softDelete(w.a.id, e.id, at(1), 'unlink');
      expect(first).toMatchObject({ changed: true, record: { id: e.id, deletedAt: at(1) } });
      expect(await store.expenses.getById(w.a.id, e.id)).toBeNull();
      expect((await store.expenses.list(w.a.id, {}, { limit: 50, cursor: null })).items).toEqual([]);
      expect(await store.expenses.update(w.a.id, e.id, 1, { amountMinor: 1n }, at(2))).toEqual({ kind: 'not_found' });
      const second = await store.expenses.softDelete(w.a.id, e.id, at(3), 'unlink');
      expect(second).toMatchObject({ changed: false, record: { deletedAt: at(1) } });
      expect(await store.expenses.softDelete(w.b.id, e.id, at(3), 'unlink')).toBeNull();
      expect(await store.expenses.softDelete(w.a.id, '00000000-0000-4000-8000-00000000dead', at(3), 'unlink')).toBeNull();
    });

    it('keeps category names unique per organization regardless of case, lists in creation order, archives', async () => {
      const store = await makeStore();
      const w = await world(store);
      const rent = await store.expenseCategories.create(w.a.id, { name: 'Office Rent', color: '#6366f1' }, at(0));
      const fees = await store.expenseCategories.create(w.a.id, { name: 'Bank Fees', color: null }, at(1));
      await expect(store.expenseCategories.create(w.a.id, { name: '  office RENT ', color: null }, at(2))).rejects.toBeInstanceOf(UniqueViolation);
      await store.expenseCategories.create(w.b.id, { name: 'Office Rent', color: null }, at(2));
      expect((await store.expenseCategories.list(w.a.id, { includeArchived: false })).map((c) => c.name)).toEqual(['Office Rent', 'Bank Fees']);

      const renamed = await store.expenseCategories.update(w.a.id, fees.id, 1, { name: 'Bank Charges', color: '#64748b' }, at(3));
      expect(renamed).toMatchObject({ kind: 'updated', record: { name: 'Bank Charges', color: '#64748b', version: 2 } });
      await expect(store.expenseCategories.update(w.a.id, fees.id, 2, { name: 'office rent' }, at(4))).rejects.toBeInstanceOf(UniqueViolation);
      expect(await store.expenseCategories.update(w.a.id, fees.id, 1, { color: null }, at(4))).toMatchObject({ kind: 'stale' });

      const archived = await store.expenseCategories.update(w.a.id, rent.id, 1, { archived: true }, at(5));
      expect(archived).toMatchObject({ kind: 'updated', record: { archivedAt: at(5) } });
      expect((await store.expenseCategories.list(w.a.id, { includeArchived: false })).map((c) => c.id)).toEqual([fees.id]);
      expect((await store.expenseCategories.list(w.a.id, { includeArchived: true })).map((c) => c.id)).toEqual([rent.id, fees.id]);
      const restored = await store.expenseCategories.update(w.a.id, rent.id, 2, { archived: false }, at(6));
      expect(restored).toMatchObject({ kind: 'updated', record: { archivedAt: null } });
      expect(await store.expenseCategories.getById(w.b.id, rent.id)).toBeNull();
    });

    // MUT-464: a seeded category shows in either language, so its other-language name is taken too.
    it('refuses a category that is an existing preset entry in the other language, even archived', async () => {
      const store = await makeStore();
      const w = await world(store);
      const rent = await store.expenseCategories.create(w.a.id, { name: 'إيجار المكتب', color: null }, at(0));
      const coffee = await store.expenseCategories.create(w.a.id, { name: 'Coffee', color: null }, at(1));
      await expect(store.expenseCategories.create(w.a.id, { name: 'Office Rent', color: null }, at(2))).rejects.toBeInstanceOf(UniqueViolation);
      await expect(store.expenseCategories.update(w.a.id, coffee.id, 1, { name: ' office rent' }, at(2))).rejects.toBeInstanceOf(UniqueViolation);
      // The seeded row itself may switch to its other-language name; another profile is unaffected.
      expect(await store.expenseCategories.update(w.a.id, rent.id, 1, { name: 'Office Rent' }, at(3))).toMatchObject({ kind: 'updated' });
      await store.expenseCategories.create(w.b.id, { name: 'إيجار المكتب', color: null }, at(3));
      await store.expenseCategories.update(w.a.id, rent.id, 2, { archived: true }, at(4));
      await expect(store.expenseCategories.create(w.a.id, { name: 'إيجار المكتب', color: null }, at(5))).rejects.toBeInstanceOf(UniqueViolation);
      expect((await store.expenseCategories.list(w.a.id, { includeArchived: true })).map((c) => c.name)).toEqual(['Office Rent', 'Coffee']);
    });

    // MUT-464 review: a pair from before the check ("Other" beside "أخرى") stays editable; only a NEW twin is refused.
    it('lets a row that already is a preset entry keep or recase its name beside an older twin', async () => {
      const store = await makeStore();
      const w = await world(store);
      // The pair predates the check; seeding writes rows without it, so it stands in for that history.
      await store.expenseCategories.seed(w.a.id, [{ name: 'أخرى', color: null }, { name: 'Other', color: null }], at(0));
      const late = (await store.expenseCategories.list(w.a.id, { includeArchived: true })).find((c) => c.name === 'Other')!;
      expect(await store.expenseCategories.update(w.a.id, late.id, 1, { name: 'Other', color: '#123abc' }, at(2))).toMatchObject({ kind: 'updated' });
      expect(await store.expenseCategories.update(w.a.id, late.id, 2, { name: 'other' }, at(3))).toMatchObject({ kind: 'updated' });
      // Still no new twin: a typed category can't become Other.
      const coffee = await store.expenseCategories.create(w.a.id, { name: 'Coffee', color: null }, at(4));
      await expect(store.expenseCategories.update(w.a.id, coffee.id, 1, { name: 'Other' }, at(5))).rejects.toBeInstanceOf(UniqueViolation);
    });

    it('seeds a preset only into an organization with no categories, once, even when two seeds race', async () => {
      const store = await makeStore();
      const w = await world(store);
      const preset = [
        { name: 'Court Filing Fees', color: '#f97316' },
        { name: 'Expert Witnesses', color: '#ec4899' },
        { name: 'Other', color: '#78716c' },
      ];
      const results = await Promise.all([store.expenseCategories.seed(w.a.id, preset, at(0)), store.expenseCategories.seed(w.a.id, preset, at(0))]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await store.expenseCategories.list(w.a.id, { includeArchived: true })).map((c) => c.name)).toEqual(preset.map((p) => p.name));
      expect(await store.expenseCategories.seed(w.a.id, preset, at(1))).toBe(false);

      await store.expenseCategories.create(w.b.id, { name: 'Mine', color: null }, at(0));
      expect(await store.expenseCategories.seed(w.b.id, preset, at(1))).toBe(false);
      expect((await store.expenseCategories.list(w.b.id, { includeArchived: true })).map((c) => c.name)).toEqual(['Mine']);
    });

    it('MUT-1664: firstReadyByExpenseIds picks the receipt a row shows: proof of payment, then any other, a bill last; unread counts as other; scoped to the profile', async () => {
      const store = await makeStore();
      const w = await world(store);
      const billOnly = await store.expenses.create(w.expense(), at(0));
      const mixed = await store.expenses.create(w.expense(), at(0));
      const bare = await store.expenses.create(w.expense(), at(0));
      const base = { organizationId: w.a.id, expenseId: null, filename: 'd.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-10-11', uploadedByUserId: w.user.id, requestId: 'req' };
      const file = async (expenseId: string, kind: ReceiptDocumentKind | null, n: number) => {
        const r = await store.expenseReceipts.create(base, at(n));
        const done = await store.expenseReceipts.complete(w.a.id, r.id, at(n));
        if (kind) await store.expenseReceipts.setDocumentKind(w.a.id, r.id, done!.version, kind);
        await store.expenseReceipts.fileOntoExpense({ organizationId: w.a.id, receiptId: r.id, expenseId, maxReceipts: 10 });
        return r.id;
      };
      const bill = await file(billOnly.id, 'BILL', 1);
      const mixedBill = await file(mixed.id, 'BILL', 2);
      const unread = await file(mixed.id, null, 3);
      const slip = await file(mixed.id, 'CARD_SLIP', 4);
      const picked = await store.expenseReceipts.firstReadyByExpenseIds(w.a.id, [billOnly.id, mixed.id, bare.id]);
      expect(picked.get(billOnly.id)).toEqual({ id: bill, kind: 'BILL' });
      expect(picked.get(mixed.id)).toEqual({ id: slip, kind: 'CARD_SLIP' });
      expect(picked.has(bare.id)).toBe(false);
      await store.expenseReceipts.softDelete(w.a.id, slip, at(5));
      expect((await store.expenseReceipts.firstReadyByExpenseIds(w.a.id, [mixed.id])).get(mixed.id)).toEqual({ id: unread, kind: null });
      expect(mixedBill).not.toBe(unread);
      expect((await store.expenseReceipts.firstReadyByExpenseIds(w.b.id, [billOnly.id])).size).toBe(0);
      expect((await store.expenseReceipts.firstReadyByExpenseIds(w.a.id, [])).size).toBe(0);
    });

    it('creates receipts pending and FILED, keys and completes them, lists READY ones per expense, soft-deletes one; deleting the expense unlinks READY ones and removes the rest', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense(), at(0));
      const input = { organizationId: w.a.id, expenseId: e.id, filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: 1234, receivedOn: '2026-10-11', uploadedByUserId: w.user.id, requestId: 'req' };
      const r1 = await store.expenseReceipts.create(input, at(1));
      expect(r1).toMatchObject({ status: 'PENDING_UPLOAD', filingStatus: 'FILED', receivedOn: '2026-10-11', suggested: null, approved: null, version: 1, storageKey: '', completedAt: null, deletedAt: null, uploadedByUserId: w.user.id });
      const keyed = await store.expenseReceipts.setKey(w.a.id, r1.id, `org/${w.a.id}/expense-receipts/${r1.id}`);
      expect(keyed!.storageKey).toBe(`org/${w.a.id}/expense-receipts/${r1.id}`);
      expect(await store.expenseReceipts.listByExpense(w.a.id, e.id)).toEqual([]);
      expect(await store.expenseReceipts.complete(w.a.id, r1.id, at(2))).toMatchObject({ status: 'READY', completedAt: at(2) });
      const r2 = await store.expenseReceipts.create({ ...input, filename: 'second.png', mimeType: 'image/png' }, at(3));
      await store.expenseReceipts.complete(w.a.id, r2.id, at(4));
      const pending = await store.expenseReceipts.create({ ...input, filename: 'never.pdf' }, at(5));
      expect((await store.expenseReceipts.listByExpense(w.a.id, e.id)).map((r) => r.id)).toEqual([r1.id, r2.id]);
      expect(await store.expenseReceipts.getById(w.b.id, r1.id)).toBeNull();
      expect(await store.expenseReceipts.setKey(w.b.id, r1.id, 'x')).toBeNull();

      const one = await store.expenseReceipts.softDelete(w.a.id, r1.id, at(6));
      expect(one!.deletedAt).toEqual(at(6));
      expect(await store.expenseReceipts.getById(w.a.id, r1.id)).toBeNull();
      // MUT-255: deleting the expense sends the READY receipt back to the library and removes the unfinished upload.
      const deleted = await store.expenses.softDelete(w.a.id, e.id, at(7), 'unlink');
      expect(deleted!.removedReceipts.map((r) => r.id)).toEqual([pending.id]);
      expect(await store.expenseReceipts.getById(w.a.id, pending.id)).toBeNull();
      expect(await store.expenseReceipts.getById(w.a.id, r2.id)).toMatchObject({ expenseId: null, filingStatus: 'TO_REVIEW', status: 'READY', version: 2 });
      expect(await store.expenseReceipts.listByExpense(w.a.id, e.id)).toEqual([]);
      expect(await store.expenseReceipts.countReadyByExpenseIds([w.a.id], [e.id])).toEqual(new Map());
      expect((await store.expenses.softDelete(w.a.id, e.id, at(8), 'unlink'))!.removedReceipts).toEqual([]);

      // Signed-out local mode has no library ('remove'): every receipt goes with the expense, READY ones included.
      const local = await store.expenses.create(w.expense(), at(9));
      const kept = await store.expenseReceipts.create({ ...input, expenseId: local.id }, at(9));
      await store.expenseReceipts.complete(w.a.id, kept.id, at(9));
      const half = await store.expenseReceipts.create({ ...input, expenseId: local.id }, at(9));
      const removed = await store.expenses.softDelete(w.a.id, local.id, at(10), 'remove');
      expect(removed!.removedReceipts.map((r) => r.id).sort()).toEqual([kept.id, half.id].sort());
      expect(await store.expenseReceipts.getById(w.a.id, kept.id)).toBeNull();
    });
    it('MUT-2764: reads the numbers on expenses’ papers, by number or by expense, only in the profiles asked', async () => {
      const store = await makeStore();
      const w = await world(store);
      const mine = await store.expenses.create(w.expense(), at(0));
      const theirs = await store.expenses.create({ ...w.expense(), organizationId: w.b.id }, at(0));
      const paper = async (organizationId: string, expenseId: string, suggested: Record<string, unknown>, minute: number) => {
        const r = await store.expenseReceipts.create({ organizationId, expenseId, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-10-11', uploadedByUserId: w.user.id, requestId: 'req', suggested: { readerVersion: 't', ...suggested } }, at(minute));
        await store.expenseReceipts.complete(organizationId, r.id, at(minute));
        return r;
      };
      const field = (value: string) => ({ value, source: 'ocr', confidence: 0.9 });
      await paper(w.a.id, mine.id, { documentNumber: field('INV-2026/0042'), paymentNumber: field('٨٨٠٠١٤') }, 1);
      await paper(w.b.id, theirs.id, { orderNumber: field('2026-0042') }, 2);
      const gone = await paper(w.a.id, mine.id, { documentNumber: field('99999') }, 3);
      await store.expenseReceipts.softDelete(w.a.id, gone.id, at(4));

      const ids = async (orgs: string[], keys: string[]) => (await store.expenseReceipts.papersCarrying(orgs, keys)).map((p) => p.expenseId);
      expect(await ids([w.a.id], ['20260042'])).toEqual([mine.id]);
      expect(await ids([w.a.id, w.b.id], ['20260042'])).toEqual([theirs.id, mine.id]);
      expect(await ids([w.a.id], ['880014'])).toEqual([mine.id]);
      expect(await ids([w.a.id], ['99999'])).toEqual([]);
      expect(await ids([w.a.id], ['0042'])).toEqual([]);
      expect(await ids([], ['20260042'])).toEqual([]);
      expect((await store.expenseReceipts.papersOnExpenses([w.a.id], [mine.id, theirs.id])).map((p) => [p.expenseId, p.suggested?.documentNumber?.value])).toEqual([[mine.id, 'INV-2026/0042']]);
    });
    it('MUT-437: filters by exact amount, so a look-alike read returns same-currency, same-amount rows only', async () => {
      const store = await makeStore();
      const w = await world(store);
      const hit = await store.expenses.create(w.expense({ occurredOn: '2026-10-04' }), at(1));
      await store.expenses.create(w.expense({ occurredOn: '2026-10-04', amountMinor: 12_346n }), at(2));
      await store.expenses.create(w.expense({ occurredOn: '2026-10-04', currency: 'USD' }), at(3));
      const page = await store.expenses.list(w.a.id, { from: '2026-10-01', to: '2026-10-07', currency: 'ILS', amountMinor: 12_345n }, { limit: 50, cursor: null });
      expect(page.items.map((e) => e.id)).toEqual([hit.id]);
    });

    // MUT-302 (ADR-231): the four CHECKs on Postgres; the memory store mirrors them (the portal's local mode).
    const VAT17 = { amountMinor: 11_700n, vatTreatment: 'STANDARD_RATED' as const, vatRateBasisPoints: 1700, netMinor: 10_000n, vatMinor: 1_700n };

    it('withReceipt: only expenses with a READY, live receipt, in list, totals, getById, the feed, the period estimate and client activity', async () => {
      const store = await makeStore();
      const w = await world(store);
      const receipted = await store.expenses.create(w.expense({ title: 'Ink', amountMinor: 1_000n }), at(1));
      const bare = await store.expenses.create(w.expense({ title: 'Paper', amountMinor: 2_000n }), at(2));
      const pending = await store.expenses.create(w.expense({ title: 'Toner', amountMinor: 4_000n }), at(3));
      const removed = await store.expenses.create(w.expense({ title: 'Stamps', amountMinor: 8_000n }), at(4));
      const receipt = async (expenseId: string, complete: boolean) => {
        const r = await store.expenseReceipts.create({ organizationId: w.a.id, expenseId, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-10-05', uploadedByUserId: w.user.id, requestId: null }, at(5));
        await store.expenseReceipts.setKey(w.a.id, r.id, `org/${w.a.id}/receipts/${r.id}`);
        if (complete) await store.expenseReceipts.complete(w.a.id, r.id, at(5));
        return r.id;
      };
      await receipt(receipted.id, true);
      await receipt(pending.id, false);
      await store.expenseReceipts.softDelete(w.a.id, await receipt(removed.id, true), at(6));

      const titles = async (withReceipt = false) => (await store.expenses.list(w.a.id, { withReceipt }, { limit: 50, cursor: null })).items.map((e) => e.title).sort();
      expect(await titles()).toEqual(['Ink', 'Paper', 'Stamps', 'Toner']);
      expect(await titles(true)).toEqual(['Ink']);
      expect(await store.expenses.totalsByCurrency(w.a.id, { withReceipt: true })).toEqual([{ currency: 'ILS', totalMinor: 1_000n, count: 1 }]);
      expect(await store.expenses.getById(w.a.id, receipted.id, { withReceipt: true })).toMatchObject({ id: receipted.id });
      for (const e of [bare, pending, removed]) {
        expect(await store.expenses.getById(w.a.id, e.id, { withReceipt: true })).toBeNull();
        expect(await store.expenses.getById(w.a.id, e.id)).not.toBeNull();
      }

      const feed = async (expensesWithReceipt = false) =>
        (await store.entries.list([w.a.id], { limit: 50, cursor: null, kinds: ['expense'], expensesWithReceipt })).items.map((row) => row.record.id);
      expect(await feed()).toHaveLength(4);
      expect(await feed(true)).toEqual([receipted.id]);

      const bounds = { occurredFrom: '2026-10-01', occurredBefore: '2026-11-01' };
      expect(await store.periodPack.estimate(w.a.id, bounds, at(9))).toMatchObject({ expenses: 4, receipts: 1 });
      expect(await store.periodPack.estimate(w.a.id, { ...bounds, expensesWithReceipt: true }, at(9))).toMatchObject({ expenses: 1, receipts: 1 });

      const activity = await store.entries.clientActivity([{ organizationId: w.a.id, from: '2026-10-01', before: '2026-11-01' }]);
      expect(activity.get(w.a.id)).toEqual({ entriesThisMonth: 1, lastActivityAt: at(1) });
    });

    it('MUT-302: stores and reads back a VAT split, and a row with none', async () => {
      const store = await makeStore();
      const w = await world(store);
      const withVat = await store.expenses.create(w.expense(VAT17), at(1));
      expect(await store.expenses.getById(w.a.id, withVat.id)).toMatchObject(VAT17);
      const none = await store.expenses.create(w.expense(), at(2));
      expect(await store.expenses.getById(w.a.id, none.id)).toMatchObject({ vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null });
    });

    it.each([
      ['all or none', { ...VAT17, vatMinor: null, allocationNumber: null }],
      ['adds up', { ...VAT17, vatMinor: 1_800n }],
      ['zero unless standard', { ...VAT17, vatTreatment: 'EXEMPT' as const }],
      ['standard rate in range', { ...VAT17, vatRateBasisPoints: 0, netMinor: 11_700n, vatMinor: 0n }],
    ])('MUT-302: refuses a row that breaks %s', async (_label, over) => {
      const store = await makeStore();
      const w = await world(store);
      await expect(store.expenses.create(w.expense(over), at(1))).rejects.toThrow();
    });

    it('MUT-302: refuses an amount change that leaves the split behind, and takes one that re-splits', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense(VAT17), at(1));
      await expect(store.expenses.update(w.a.id, e.id, 1, { amountMinor: 23_400n }, at(2))).rejects.toThrow();
      const ok = await store.expenses.update(w.a.id, e.id, 1, { amountMinor: 23_400n, netMinor: 20_000n, vatMinor: 3_400n }, at(3));
      expect(ok).toMatchObject({ kind: 'updated', record: { amountMinor: 23_400n, netMinor: 20_000n, vatMinor: 3_400n } });
      const cleared = await store.expenses.update(w.a.id, e.id, 2, { vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(4));
      expect(cleared).toMatchObject({ kind: 'updated', record: { vatTreatment: null, netMinor: null } });
    });

    // MUT-1390: the person's own vendor filings per profile, the profile suggestion's only input.
    it('lists the profiles a person filed a vendor in, by name key: only their own, live, recent filings', async () => {
      const store = await makeStore();
      const w = await world(store);
      const { user: other } = await store.users.create({ email: `o-${unique()}@firm.ps`, displayName: 'Other', passwordHash: 'x', locale: 'en', organizationId: w.a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
      const key = 'carmel print';
      const link = async (organizationId: string, name: string) => (await store.vendors.resolve({ organizationId, name }, at(0)))!;
      const inA = await link(w.a.id, 'Carmel Print');
      const inB = await link(w.b.id, 'Carmel Print');
      const old = await link(w.a.id, 'Old Vendor');
      await store.expenses.create(w.expense({ organizationId: w.a.id, vendor: 'Carmel Print', vendorId: inA.id }), at(1));
      await store.expenses.create(w.expense({ organizationId: w.b.id, vendor: 'Carmel Print', vendorId: inB.id, createdByUserId: other.id }), at(2));
      await store.expenses.create(w.expense({ organizationId: w.a.id, vendor: 'Old Vendor', vendorId: old.id, occurredOn: '2020-01-01' }), at(3));
      const found = await store.expenses.vendorFilingsBy({ userId: w.user.id, profileIds: [w.a.id, w.b.id], vendorKeys: [key, 'old vendor'], since: '2025-01-01' });
      expect(found).toEqual([{ profileId: w.a.id, vendorKey: key }]);
      expect(await store.expenses.vendorFilingsBy({ userId: w.user.id, profileIds: [], vendorKeys: [key], since: '2025-01-01' })).toEqual([]);
    });

    it('MUT-2768: reads back a person’s own charges only, and keeps each person’s vendor names apart', async () => {
      const store = await makeStore();
      const w = await world(store);
      const { user: other } = await store.users.create({ email: `c-${unique()}@firm.ps`, displayName: 'Co', passwordHash: 'x', locale: 'en', organizationId: w.a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
      await store.expenses.create(w.expense({ organizationId: w.a.id, vendor: 'ACME 1', occurredOn: '2026-05-01' }), at(1));
      await store.expenses.create(w.expense({ organizationId: w.b.id, vendor: 'ACME 2', occurredOn: '2026-06-01' }), at(2));
      await store.expenses.create(w.expense({ organizationId: w.a.id, vendor: 'Theirs', createdByUserId: other.id, occurredOn: '2026-06-01' }), at(3));
      const read = (limit: number, profileIds = [w.a.id, w.b.id]) => store.expenses.vendorChargesBy({ userId: w.user.id, profileIds, since: '2025-01-01', limit });
      expect((await read(10)).map((c) => [c.profileId, c.vendor])).toEqual([[w.b.id, 'ACME 2'], [w.a.id, 'ACME 1']]);
      expect(await read(1)).toHaveLength(1);
      expect(await read(10, [w.a.id])).toHaveLength(1);
      expect(await read(10, [])).toEqual([]);

      await store.vendorAliases.learn(w.user.id, { aliasKey: 'msoft', vendorKey: 'my cloud', vendorName: 'My Cloud' }, at(4));
      await store.vendorAliases.learn(other.id, { aliasKey: 'msoft', vendorKey: 'their cloud', vendorName: 'Their Cloud' }, at(5));
      expect(await store.vendorAliases.listOf(w.user.id)).toEqual([{ aliasKey: 'msoft', vendorKey: 'my cloud', vendorName: 'My Cloud' }]);
      // A rename of the vendor moves what pointed at it.
      await store.vendorAliases.learn(w.user.id, { aliasKey: 'my cloud', vendorKey: 'cloudly', vendorName: 'Cloudly' }, at(6));
      expect((await store.vendorAliases.listOf(w.user.id)).map((a) => a.vendorName)).toEqual(['Cloudly', 'Cloudly']);
      expect((await store.vendorAliases.listOf(other.id)).map((a) => a.vendorName)).toEqual(['Their Cloud']);
    });
  });
}
