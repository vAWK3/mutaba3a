import { describe, expect, it } from 'vitest';
import { isProofKind } from '../../expenses/backing.js';
import { RECEIPT_DOCUMENT_KINDS, type CreateExpenseInput, type LedgerStore } from '../ports.js';

/**
 * MUT-1651 (ADR-497): the storage side of the document-first money pages. Needs receipt has one rule body: a business
 * profile's live, not rejected, not marked, proof-less expenses, whoever made them and whenever (no start date); a
 * personal profile has none. The month waive marks exactly one month's listed rows in one write, the undo clears them,
 * and the Without receipt bucket sums the marked ones per currency and category (never across currencies). Memory and
 * Postgres must agree.
 */
export function describeLedgerStoreDocumentFirstContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2033, 0, 1 + Math.floor(Math.random() * 200), 9, 0, 0));
  const plus = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

  async function profiles(store: LedgerStore) {
    const { user, personalOrganization } = await store.users.create({
      email: `docfirst-${unique()}@shop${unique()}.ps`,
      displayName: 'Rana',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
      locale: 'ar',
      personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: T0,
    });
    const business = await store.organizations.create({ name: 'Shop', slug: `shop-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const other = await store.organizations.create({ name: 'Other', slug: `other-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    return { userId: user.id, personalId: personalOrganization.id, businessId: business.id, otherId: other.id };
  }

  const input = (organizationId: string, userId: string, over: Partial<CreateExpenseInput> = {}): CreateExpenseInput => ({
    organizationId,
    occurredOn: '2033-01-05',
    amountMinor: 1500n,
    currency: 'ILS',
    title: null,
    vendor: null,
    categoryId: null,
    customerId: null,
    projectId: null,
    notes: null,
    createdByUserId: userId,
    vatTreatment: null,
    vatRateBasisPoints: null,
    netMinor: null,
    vatMinor: null,
    allocationNumber: null,
    ...over,
  });

  async function readyReceipt(store: LedgerStore, organizationId: string, userId: string, expenseId: string) {
    const r = await store.expenseReceipts.create({ organizationId, expenseId, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2033-01-05', uploadedByUserId: userId, requestId: null }, T0);
    return (await store.expenseReceipts.complete(organizationId, r.id, T0))!;
  }

  const page = async (store: LedgerStore, organizationId: string) => (await store.expenses.needsReceipt(organizationId, { limit: 100, cursor: null })).items;

  describe(`${name} LedgerStore document-first contract (MUT-1651)`, () => {
    it('D3, D5: Needs receipt lists every business expense with no receipt, whatever its age or who made it, and never a personal profile’s', async () => {
      const store = await makeStore();
      const p = await profiles(store);
      const old = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2031-03-02' }), plus(0));
      const fresh = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2033-01-04' }), plus(1));
      const waived = await store.expenses.create(input(p.businessId, p.userId), plus(2));
      await store.expenses.setReceiptWaived(p.businessId, waived.id, true, plus(3));
      const rejected = await store.expenses.create(input(p.businessId, p.userId), plus(4));
      await store.expenses.update(p.businessId, rejected.id, rejected.version, { approval: 'REJECTED', rejectionReason: 'No', decidedByUserId: p.userId, decidedAt: plus(5) }, plus(5));
      const receipted = await store.expenses.create(input(p.businessId, p.userId), plus(6));
      await readyReceipt(store, p.businessId, p.userId, receipted.id);
      const mine = await store.expenses.create(input(p.personalId, p.userId), plus(7));

      expect((await page(store, p.businessId)).map((x) => x.expense.id)).toEqual([fresh.id, old.id]);
      expect(await store.expenses.needsReceiptCounts(p.businessId)).toEqual([{ currency: 'ILS', count: 2 }]);
      expect(await page(store, p.personalId)).toEqual([]);
      expect(await store.expenses.needsReceiptCounts(p.personalId)).toEqual([]);
      expect(await store.expenses.needsReceiptIds(p.personalId)).toEqual([]);
      expect(await store.expenses.needsReceiptIds(p.businessId)).toEqual([fresh.id, old.id]);
      expect(await store.expenses.needsReceiptIds(p.businessId, { from: '2033-01-01', to: '2033-01-31' })).toEqual([fresh.id]);
      expect(await store.expenses.needsReceiptTotals([p.businessId, p.personalId, p.otherId])).toEqual(new Map([[p.businessId, 2]]));
      expect(await store.expenses.needsReceiptByMonth(p.businessId, { from: '2031-03-01', to: '2033-01-31' })).toEqual(new Map([['2031-03', 1], ['2033-01', 1]]));
      expect(await store.expenses.needsReceiptByMonth(p.businessId, { from: '2031-03-03', to: '2033-01-04' })).toEqual(new Map([['2033-01', 1]]));
      expect(await store.expenses.needsReceiptByMonth(p.personalId, { from: '2031-01-01', to: '2035-12-31' })).toEqual(new Map());
      expect(mine.id).not.toBe(fresh.id);
    });

    it('MUT-2029: a tax invoice alone is not proof (Needs receipt keeps it, TAX_INVOICE_PROVES_PAYMENT off); kindsOf reads each receipt\'s owner and kind', async () => {
      const store = await makeStore();
      const p = await profiles(store);
      const expense = await store.expenses.create(input(p.businessId, p.userId), plus(0));
      const loose = await store.expenseReceipts.create({ organizationId: p.businessId, expenseId: null, filename: 'ti.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2033-01-05', uploadedByUserId: p.userId, requestId: null }, T0);
      const ti = (await store.expenseReceipts.complete(p.businessId, loose.id, T0))!;
      expect((await store.expenseReceipts.setSuggested(p.businessId, ti.id, ti.version, { readerVersion: 't', documentKind: { value: 'TAX_INVOICE', source: 'ocr', confidence: 0.9 } } as never)).kind).toBe('updated');
      expect((await store.expenseReceipts.fileOntoExpense({ organizationId: p.businessId, receiptId: ti.id, expenseId: expense.id, maxReceipts: 10 })).kind).toBe('filed');
      expect(await store.expenses.needsReceiptIds(p.businessId)).toEqual([expense.id]);
      expect(await store.expenseReceipts.kindsOf(p.businessId, { expenseIds: [expense.id], billIds: [] })).toEqual([{ id: ti.id, expenseId: expense.id, billId: null, kind: 'TAX_INVOICE' }]);
      const proof = await readyReceipt(store, p.businessId, p.userId, expense.id);
      expect(await page(store, p.businessId)).toEqual([]);
      expect((await store.expenseReceipts.kindsOf(p.businessId, { expenseIds: [expense.id], billIds: [] })).map((r) => [r.id, r.kind])).toEqual(expect.arrayContaining([[ti.id, 'TAX_INVOICE'], [proof.id, null]]));
      expect(await store.expenseReceipts.kindsOf(p.otherId, { expenseIds: [expense.id], billIds: [] })).toEqual([]);
      expect(await store.expenseReceipts.kindsOf(p.businessId, { expenseIds: [], billIds: [] })).toEqual([]);
    });

    it('MUT-1799: a credit note (and a bill) filed on an expense is a document on it, never proof: it stays in Needs receipt until a proof of payment is filed', async () => {
      const store = await makeStore();
      const p = await profiles(store);
      const expense = await store.expenses.create(input(p.businessId, p.userId), plus(0));
      const loose = await store.expenseReceipts.create({ organizationId: p.businessId, expenseId: null, filename: 'cn.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2033-01-05', uploadedByUserId: p.userId, requestId: null }, T0);
      const note = (await store.expenseReceipts.complete(p.businessId, loose.id, T0))!;
      const set = await store.expenseReceipts.setSuggested(p.businessId, note.id, note.version, { readerVersion: 't', documentKind: { value: 'CREDIT_NOTE', source: 'ocr', confidence: 0.9 } } as never);
      expect(set.kind).toBe('updated');
      expect(await store.expenseReceipts.getById(p.businessId, note.id)).toMatchObject({ documentKind: 'CREDIT_NOTE' });
      const filed = await store.expenseReceipts.fileOntoExpense({ organizationId: p.businessId, receiptId: note.id, expenseId: expense.id, maxReceipts: 10 });
      expect(filed.kind).toBe('filed');
      expect((await page(store, p.businessId)).map((x) => x.expense.id)).toEqual([expense.id]);
      expect(await store.expenses.needsReceiptCounts(p.businessId)).toEqual([{ currency: 'ILS', count: 1 }]);
      expect(await store.expenses.needsReceiptIds(p.businessId)).toEqual([expense.id]);
      expect(await store.expenses.needsReceiptTotals([p.businessId])).toEqual(new Map([[p.businessId, 1]]));
      await readyReceipt(store, p.businessId, p.userId, expense.id);
      expect(await page(store, p.businessId)).toEqual([]);
    });

    it('MUT-2040, MUT-2479: every document kind can be saved, and for each, and an unread one, Needs receipt agrees with isProofKind', async () => {
      const store = await makeStore();
      const p = await profiles(store);
      const unproved: string[] = [];
      for (const [i, kind] of [...RECEIPT_DOCUMENT_KINDS, null].entries()) {
        const expense = await store.expenses.create(input(p.businessId, p.userId), plus(i));
        // The person's kind is set while the file is in To review (the one way to set OTHER), then it is filed onto the expense.
        const loose = await store.expenseReceipts.create({ organizationId: p.businessId, expenseId: null, filename: 'd.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2033-01-05', uploadedByUserId: p.userId, requestId: null }, T0);
        const receipt = (await store.expenseReceipts.complete(p.businessId, loose.id, T0))!;
        if (kind) expect((await store.expenseReceipts.setDocumentKind(p.businessId, receipt.id, receipt.version, kind)).kind).toBe('updated');
        expect((await store.expenseReceipts.fileOntoExpense({ organizationId: p.businessId, receiptId: receipt.id, expenseId: expense.id, maxReceipts: 10 })).kind).toBe('filed');
        if (!isProofKind(kind)) unproved.push(expense.id);
      }
      expect((await store.expenses.needsReceiptIds(p.businessId)).sort()).toEqual(unproved.sort());
    });

    it('D6: the month waive marks exactly the listed rows of that month in one write, bumps each version, and answers their ids', async () => {
      const store = await makeStore();
      const p = await profiles(store);
      const dec1 = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2032-12-30' }), plus(0));
      const dec2 = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2032-12-02', currency: 'USD' }), plus(1));
      const jan = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2033-01-05' }), plus(2));
      const decReceipted = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2032-12-10' }), plus(3));
      await readyReceipt(store, p.businessId, p.userId, decReceipted.id);
      const elsewhere = await store.expenses.create(input(p.otherId, p.userId, { occurredOn: '2032-12-11' }), plus(4));

      const ids = await store.expenses.waiveNeedsReceiptMonth(p.businessId, '2032-12', plus(10));
      expect([...ids].sort()).toEqual([dec1.id, dec2.id].sort());
      expect((await store.expenses.getById(p.businessId, dec1.id))!).toMatchObject({ receiptWaived: true, version: dec1.version + 1 });
      expect((await store.expenses.getById(p.businessId, jan.id))!).toMatchObject({ version: jan.version });
      expect((await store.expenses.getById(p.businessId, jan.id))!.receiptWaived).toBeFalsy();
      expect((await store.expenses.getById(p.otherId, elsewhere.id))!.receiptWaived).toBeFalsy();
      expect((await page(store, p.businessId)).map((x) => x.expense.id)).toEqual([jan.id]);
      // Nothing left of that month: a second call marks nothing, and a personal profile answers none.
      expect(await store.expenses.waiveNeedsReceiptMonth(p.businessId, '2032-12', plus(11))).toEqual([]);
      expect(await store.expenses.waiveNeedsReceiptMonth(p.personalId, '2033-01', plus(11))).toEqual([]);
    });

    it('D6: unwaive clears only the marked, live expenses of the profile and answers what it changed; the rows list again', async () => {
      const store = await makeStore();
      const p = await profiles(store);
      const a = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2033-01-02' }), plus(0));
      const b = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2033-01-03' }), plus(1));
      const plain = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2033-01-04' }), plus(2));
      const foreign = await store.expenses.create(input(p.otherId, p.userId, { occurredOn: '2033-01-04' }), plus(3));
      await store.expenses.setReceiptWaived(p.otherId, foreign.id, true, plus(4));
      const gone = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2033-01-06' }), plus(5));
      await store.expenses.setReceiptWaived(p.businessId, gone.id, true, plus(6));
      await store.expenses.softDelete(p.businessId, gone.id, plus(7), 'unlink');
      const marked = await store.expenses.waiveNeedsReceiptMonth(p.businessId, '2033-01', plus(8));
      expect(marked.sort()).toEqual([a.id, b.id, plain.id].sort());

      const changed = await store.expenses.unwaiveReceipts(p.businessId, [a.id, b.id, foreign.id, gone.id, crypto.randomUUID()], plus(9));
      expect(changed.sort()).toEqual([a.id, b.id].sort());
      expect((await store.expenses.getById(p.businessId, a.id))!).toMatchObject({ version: a.version + 2 });
      expect((await store.expenses.getById(p.businessId, a.id))!.receiptWaived).toBeFalsy();
      expect((await store.expenses.getById(p.otherId, foreign.id))!.receiptWaived).toBe(true);
      expect((await page(store, p.businessId)).map((x) => x.expense.id).sort()).toEqual([a.id, b.id].sort());
      // Clearing what is not marked changes nothing.
      expect(await store.expenses.unwaiveReceipts(p.businessId, [a.id], plus(10))).toEqual([]);
    });

    it('MUT-2767: chosen expenses are marked all or nothing; a marked one is no longer missing from its period, and a refusal names its id', async () => {
      const store = await makeStore();
      const p = await profiles(store);
      const a = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2033-01-02' }), plus(0));
      const b = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2033-01-03' }), plus(1));
      const receipted = await store.expenses.create(input(p.businessId, p.userId, { occurredOn: '2033-01-04' }), plus(2));
      await readyReceipt(store, p.businessId, p.userId, receipted.id);
      const foreign = await store.expenses.create(input(p.otherId, p.userId, { occurredOn: '2033-01-04' }), plus(3));
      const january = async () => (await store.reminders.periodCounts(p.businessId, [{ startDate: '2033-01-01', endDate: '2033-01-31' }]))[0];
      expect(await january()).toEqual({ expenses: 3, withReceipt: 1, waived: 0 });

      expect(await store.expenses.waiveReceipts(p.businessId, [a.id, foreign.id], plus(4))).toEqual({ kind: 'not_found', id: foreign.id });
      expect(await store.expenses.waiveReceipts(p.businessId, [a.id, receipted.id], plus(5))).toEqual({ kind: 'not_listed', id: receipted.id });
      expect((await store.expenses.getById(p.businessId, a.id))!).toMatchObject({ version: a.version });

      expect(await store.expenses.waiveReceipts(p.businessId, [a.id, a.id, b.id], plus(6))).toEqual({ kind: 'done', ids: [a.id, b.id].sort() });
      expect((await store.expenses.getById(p.businessId, a.id))!).toMatchObject({ receiptWaived: true, version: a.version + 1 });
      expect(await store.expenses.waiveReceipts(p.businessId, [a.id, b.id], plus(7))).toEqual({ kind: 'done', ids: [] });
      expect(await january()).toEqual({ expenses: 3, withReceipt: 1, waived: 2 });
      // A receipt that came later counts as one, never twice.
      await readyReceipt(store, p.businessId, p.userId, a.id);
      expect(await january()).toEqual({ expenses: 3, withReceipt: 2, waived: 1 });
    });

    it('D7, D8: the Without receipt bucket sums per currency (never across), largest category first, uncategorised last; business, live, not rejected, no receipt', async () => {
      const store = await makeStore();
      const p = await profiles(store);
      const food = await store.expenseCategories.create(p.businessId, { name: `Food ${unique()}`, color: null }, plus(0));
      const fuel = await store.expenseCategories.create(p.businessId, { name: `Fuel ${unique()}`, color: null }, plus(0));
      const make = async (over: Partial<CreateExpenseInput>, at = 1, waive = true) => {
        const e = await store.expenses.create(input(p.businessId, p.userId, over), plus(at));
        if (waive) await store.expenses.setReceiptWaived(p.businessId, e.id, true, plus(at));
        return e;
      };
      await make({ amountMinor: 1000n, categoryId: food.id, occurredOn: '2033-01-02' });
      await make({ amountMinor: 3000n, categoryId: fuel.id, occurredOn: '2033-01-03' });
      await make({ amountMinor: 9000n, categoryId: null, occurredOn: '2033-01-04' });
      await make({ amountMinor: 2500n, categoryId: food.id, occurredOn: '2033-01-05' });
      const usd = await make({ amountMinor: 700n, currency: 'USD', categoryId: fuel.id, occurredOn: '2033-01-06' });
      const notMarked = await make({ amountMinor: 111n, occurredOn: '2033-01-07' }, 2, false);
      const rejected = await make({ amountMinor: 222n, occurredOn: '2033-01-08' });
      await store.expenses.update(p.businessId, rejected.id, rejected.version + 1, { approval: 'REJECTED', rejectionReason: 'No', decidedByUserId: p.userId, decidedAt: plus(3) }, plus(3));
      const withReceipt = await make({ amountMinor: 333n, occurredOn: '2033-01-09' });
      await readyReceipt(store, p.businessId, p.userId, withReceipt.id);
      const deleted = await make({ amountMinor: 444n, occurredOn: '2033-01-10' });
      await store.expenses.softDelete(p.businessId, deleted.id, plus(4), 'unlink');
      const personal = await store.expenses.create(input(p.personalId, p.userId, { amountMinor: 555n }), plus(5));
      await store.expenses.setReceiptWaived(p.personalId, personal.id, true, plus(5));

      const summaries = await store.expenses.withoutReceiptSummaries([p.businessId, p.personalId]);
      expect([...summaries.keys()]).toEqual([p.businessId]);
      expect(summaries.get(p.businessId)).toEqual([
        { currency: 'ILS', totalMinor: 15500n, count: 4, categories: [{ categoryId: food.id, totalMinor: 3500n, count: 2 }, { categoryId: fuel.id, totalMinor: 3000n, count: 1 }, { categoryId: null, totalMinor: 9000n, count: 1 }] },
        { currency: 'USD', totalMinor: 700n, count: 1, categories: [{ categoryId: fuel.id, totalMinor: 700n, count: 1 }] },
      ]);
      expect(notMarked.id).not.toBe(usd.id);

      // Rows: newest date first, paged by (date, id); the date range bounds both the rows and the totals.
      const first = await store.expenses.withoutReceiptItems(p.businessId, { limit: 3, cursor: null });
      expect(first.items.map((e) => e.occurredOn)).toEqual(['2033-01-06', '2033-01-05', '2033-01-04']);
      const second = await store.expenses.withoutReceiptItems(p.businessId, { limit: 3, cursor: first.nextCursor });
      expect(second.items.map((e) => e.occurredOn)).toEqual(['2033-01-03', '2033-01-02']);
      expect(second.nextCursor).toBeNull();
      expect((await store.expenses.withoutReceiptItems(p.personalId, { limit: 10, cursor: null })).items).toEqual([]);
      const january45 = await store.expenses.withoutReceiptSummaries([p.businessId], { from: '2033-01-04', to: '2033-01-05' });
      expect(january45.get(p.businessId)).toEqual([{ currency: 'ILS', totalMinor: 11500n, count: 2, categories: [{ categoryId: food.id, totalMinor: 2500n, count: 1 }, { categoryId: null, totalMinor: 9000n, count: 1 }] }]);
    });
  });
}
