import { describe, expect, it } from 'vitest';
import { PeriodClosed } from '../../close/period.js';
import type { ApprovedReceiptFields, CreateExpenseInput, CreateExpenseReceiptInput, LedgerStore, Organization, ReceiptSuggestion } from '../ports.js';

/** MUT-255 storage contract: the receipts library — To-review receipts, the library list, approval into an expense, the edit-rate figure. */
export function describeLedgerStoreReceiptsContract(name: string, makeStore: () => Promise<LedgerStore>, options: { concurrent: boolean }): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 9, 22, 10, 0, 0, ms));
  const org = (store: LedgerStore, label = 'Firm'): Promise<Organization> =>
    store.organizations.create({ name: label, slug: `${label.toLowerCase()}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });

  async function world(store: LedgerStore) {
    const a = await org(store, 'A');
    const b = await org(store, 'B');
    const { user } = await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const upload = (over: Partial<CreateExpenseReceiptInput> = {}): CreateExpenseReceiptInput => ({
      organizationId: a.id,
      expenseId: null,
      filename: 'scan.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
      receivedOn: '2026-10-22',
      uploadedByUserId: user.id,
      requestId: null,
      ...over,
    });
    /** A library receipt, uploaded and completed. */
    const ready = async (over: Partial<CreateExpenseReceiptInput> = {}, ms = 1) => {
      const r = await store.expenseReceipts.create(upload(over), at(ms));
      await store.expenseReceipts.setKey(r.organizationId, r.id, `org/${r.organizationId}/expense-receipts/${r.id}`);
      return (await store.expenseReceipts.complete(r.organizationId, r.id, at(ms)))!;
    };
    const expense = (over: Partial<CreateExpenseInput> = {}): CreateExpenseInput => ({
      organizationId: a.id,
      occurredOn: '2026-10-21',
      amountMinor: 1_500n,
      currency: 'ILS',
      title: null,
      vendor: 'Cafe',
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
    const approved = (over: Partial<ApprovedReceiptFields> = {}): ApprovedReceiptFields => ({ occurredOn: '2026-10-21', amountMinor: '1500', currency: 'ILS', vendor: 'Cafe', categoryId: null, ...over });
    return { a, b, user, upload, ready, expense, approved };
  }

  const suggestion: ReceiptSuggestion = {
    readerVersion: 'phone-1.0',
    date: { value: '2026-10-21', source: 'ocr', confidence: 0.92 },
    totalMinor: { value: '1500', source: 'ocr', confidence: 0.88 },
    currency: { value: 'ILS', source: 'ocr', confidence: 0.7 },
  };

  describe(`${name} LedgerStore receipts library contract (MUT-255)`, () => {
    it('forBell says where each receipt is, whether it was deleted and how many of its batch wait (MUT-2606)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const batch = '00000000-0000-4000-8000-0000000026a6';
      const alone = await w.ready({}, 1);
      const first = await w.ready({ uploadBatchId: batch }, 2);
      const second = await w.ready({ uploadBatchId: batch }, 3);
      const gone = await w.ready({ uploadBatchId: batch }, 4);
      await store.expenseReceipts.softDelete(w.a.id, gone.id, at(5));
      const rows = await store.expenseReceipts.forBell([alone.id, first.id, second.id, gone.id, 'not-an-id', '00000000-0000-4000-8000-000000000000']);
      const of = (id: string) => rows.find((r) => r.id === id);
      expect(rows).toHaveLength(4);
      // MUT-2619: what the bell folds rows by and words their money from.
      const bell = { deleted: false, uploadedByUserId: w.user.id, filingStatus: 'TO_REVIEW', expenseId: null, billId: null, supplierCreditId: null, suggested: null, aiReadStatus: 'NONE', unknownAt: null };
      expect(of(alone.id)).toEqual({ ...bell, id: alone.id, organizationId: w.a.id, uploadBatchId: null, waitingInBatch: 0 });
      expect(of(first.id)).toEqual({ ...bell, id: first.id, organizationId: w.a.id, uploadBatchId: batch, waitingInBatch: 2 });
      expect(of(gone.id)).toMatchObject({ deleted: true });
      expect(await store.expenseReceipts.forBell([])).toEqual([]);
    });

    it('a receipt with no expense starts TO_REVIEW, keeps its suggestion, and shows in the library only once READY', async () => {
      const store = await makeStore();
      const w = await world(store);
      const pending = await store.expenseReceipts.create(w.upload({ suggested: suggestion }), at(1));
      expect(pending).toMatchObject({ expenseId: null, filingStatus: 'TO_REVIEW', status: 'PENDING_UPLOAD', receivedOn: '2026-10-22', suggested: suggestion, approved: null, version: 1 });
      expect((await store.expenseReceipts.list(w.a.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
      expect(await store.expenseReceipts.countByFilingStatus(w.a.id)).toEqual({ toReview: 0, filed: 0 });

      await store.expenseReceipts.complete(w.a.id, pending.id, at(2));
      const page = await store.expenseReceipts.list(w.a.id, { filingStatus: 'TO_REVIEW' }, { limit: 10, cursor: null });
      expect(page.items.map((r) => r.id)).toEqual([pending.id]);
      expect(await store.expenseReceipts.countByFilingStatus(w.a.id)).toEqual({ toReview: 1, filed: 0 });
      expect((await store.expenseReceipts.list(w.b.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
    });

    it('lists newest upload first, paged without gaps or repeats, filtered by status and inclusive upload day', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r1 = await w.ready({ receivedOn: '2026-10-20' }, 1);
      const r2 = await w.ready({ receivedOn: '2026-10-21' }, 2);
      const r3 = await w.ready({ receivedOn: '2026-10-22' }, 3);
      const e = await store.expenses.create(w.expense(), at(4));
      const filed = await w.ready({ expenseId: e.id, receivedOn: '2026-10-22' }, 5);

      const first = await store.expenseReceipts.list(w.a.id, {}, { limit: 2, cursor: null });
      const second = await store.expenseReceipts.list(w.a.id, {}, { limit: 2, cursor: first.nextCursor });
      expect([...first.items, ...second.items].map((r) => r.id)).toEqual([filed.id, r3.id, r2.id, r1.id]);
      expect(second.nextCursor).toBeNull();

      expect((await store.expenseReceipts.list(w.a.id, { filingStatus: 'FILED' }, { limit: 10, cursor: null })).items.map((r) => r.id)).toEqual([filed.id]);
      expect((await store.expenseReceipts.list(w.a.id, { from: '2026-10-21', to: '2026-10-21' }, { limit: 10, cursor: null })).items.map((r) => r.id)).toEqual([r2.id]);
      expect((await store.expenseReceipts.list(w.a.id, { filingStatus: 'TO_REVIEW', from: '2026-10-21' }, { limit: 10, cursor: null })).items.map((r) => r.id)).toEqual([r3.id, r2.id]);
      expect(await store.expenseReceipts.countByFilingStatus(w.a.id)).toEqual({ toReview: 3, filed: 1 });
    });

    it('a FILED row carries its expense summary; a To-review one (and one whose expense was deleted) carries none (MUT-258)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense({ vendor: 'Yellow Cab', title: 'Taxi', amountMinor: 4_500n, occurredOn: '2026-10-20' }), at(1));
      const filed = await w.ready({ expenseId: e.id }, 2);
      const waiting = await w.ready({}, 3);

      const items = (await store.expenseReceipts.list(w.a.id, {}, { limit: 10, cursor: null })).items;
      expect(items.find((r) => r.id === filed.id)!.expense).toEqual({ vendor: 'Yellow Cab', title: 'Taxi', amountMinor: 4_500n, currency: 'ILS', occurredOn: '2026-10-20', categoryId: null });
      expect(items.find((r) => r.id === waiting.id)!.expense).toBeNull();

      // Deleting the expense with the library on sends its receipt back To review, with no expense.
      await store.expenses.softDelete(w.a.id, e.id, at(4), 'unlink');
      const after = (await store.expenseReceipts.list(w.a.id, {}, { limit: 10, cursor: null })).items.find((r) => r.id === filed.id)!;
      expect(after).toMatchObject({ filingStatus: 'TO_REVIEW', expense: null });
    });

    it('counts unfinished uploads since a moment, for the per-profile cap', async () => {
      const store = await makeStore();
      const w = await world(store);
      await store.expenseReceipts.create(w.upload(), at(1));
      await store.expenseReceipts.create(w.upload(), at(5));
      await w.ready({}, 6);
      const gone = await store.expenseReceipts.create(w.upload(), at(7));
      await store.expenseReceipts.softDelete(w.a.id, gone.id, at(8));
      expect(await store.expenseReceipts.countPendingSince(w.a.id, at(2))).toBe(1);
      expect(await store.expenseReceipts.countPendingSince(w.a.id, at(0))).toBe(2);
      expect(await store.expenseReceipts.countPendingSince(w.b.id, at(0))).toBe(0);
    });

    it('sets a To-review suggestion optimistically (fill-absent, MUT-441 R7); refuses a stale version and a filed receipt', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.ready();
      const updated = await store.expenseReceipts.setSuggested(w.a.id, r.id, r.version, suggestion);
      expect(updated).toMatchObject({ kind: 'updated', record: { suggested: suggestion, version: r.version + 1 } });
      expect((await store.expenseReceipts.setSuggested(w.a.id, r.id, r.version, { readerVersion: 'x' })).kind).toBe('stale');
      expect((await store.expenseReceipts.setSuggested(w.b.id, r.id, r.version + 1, suggestion)).kind).toBe('not_found');
      await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved: w.approved() }, at(9));
      expect((await store.expenseReceipts.setSuggested(w.a.id, r.id, r.version + 2, suggestion)).kind).toBe('filed');
    });

    it('MUT-2410: files the receipt, its expense and the cheque in one write; a cheque that fails leaves it To review', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.ready();
      const cheque = { number: '000123', bankCode: '12', branch: '600', account: '987654321', maturityOn: '2026-12-15', drawerName: null, payeeName: null, imageFileId: null, readId: null, handedOn: '2026-12-08', recordedOn: '2026-12-08', bundleId: null };
      const file = (number: string) => store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense({ paidWith: 'CHEQUE' }), approved: w.approved(), cheque: { ...cheque, number } }, at(9));
      await expect(file('12ab')).rejects.toThrow();
      expect(await store.expenseReceipts.getById(w.a.id, r.id)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null, version: r.version });
      expect((await store.expenses.list(w.a.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
      const done = await file('000123');
      if (done.kind !== 'filed') throw new Error(done.kind);
      expect((await store.cheques.forExpenses(w.a.id, [done.expense.id])).get(done.expense.id)).toMatchObject({ direction: 'ISSUED', number: '000123', amountMinor: done.expense.amountMinor, currency: done.expense.currency });
    });

    it('approves a READY To-review receipt into exactly one expense, FILED with what was approved; a second approval files nothing', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.ready({ suggested: suggestion });
      const result = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense({ amountMinor: 1_800n }), approved: w.approved({ amountMinor: '1800' }) }, at(9));
      expect(result.kind).toBe('filed');
      if (result.kind !== 'filed') return;
      expect(result.expense).toMatchObject({ organizationId: w.a.id, amountMinor: 1_800n, vendor: 'Cafe' });
      expect(result.receipt).toMatchObject({ expenseId: result.expense.id, filingStatus: 'FILED', suggested: suggestion, approved: w.approved({ amountMinor: '1800' }), approvedAt: at(9), approvedByUserId: w.user.id, version: r.version + 1 });
      expect((await store.expenseReceipts.listByExpense(w.a.id, result.expense.id)).map((x) => x.id)).toEqual([r.id]);

      const again = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved: w.approved() }, at(10));
      expect(again.kind).toBe('already_filed');
      expect((await store.expenses.list(w.a.id, {}, { limit: 10, cursor: null })).items).toHaveLength(1);
    });

    it('MUT-1078: findApprovedByFingerprint returns the profile\'s latest approved live receipt with that sender and layout; setFingerprint never overwrites', async () => {
      const store = await makeStore();
      const w = await world(store);
      const hash = 'c'.repeat(64);
      const first = await w.ready({}, 1);
      const second = await w.ready({}, 2);
      const other = await w.ready({}, 3);
      await store.expenseReceipts.setFingerprint(first.id, { domain: 'shein.com', layoutHash: hash });
      await store.expenseReceipts.setFingerprint(first.id, { domain: 'other.com', layoutHash: 'd'.repeat(64) });
      await store.expenseReceipts.setFingerprint(second.id, { domain: 'shein.com', layoutHash: hash });
      await store.expenseReceipts.setFingerprint(other.id, { domain: 'shein.com', layoutHash: hash });
      expect(await store.expenseReceipts.findApprovedByFingerprint(w.a.id, 'shein.com', hash, other.id)).toBeNull();
      await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: first.id, userId: w.user.id, expense: w.expense(), approved: w.approved({ vendor: 'Shein', categoryId: null }) }, at(9));
      expect(await store.expenseReceipts.findApprovedByFingerprint(w.a.id, 'shein.com', hash, other.id)).toMatchObject({ vendor: 'Shein', currency: 'ILS' });
      expect(await store.expenseReceipts.findApprovedByFingerprint(w.a.id, 'shein.com', hash, first.id)).toBeNull();
      expect(await store.expenseReceipts.findApprovedByFingerprint(w.a.id, 'other.com', hash, other.id)).toBeNull();
      expect(await store.expenseReceipts.findApprovedByFingerprint(w.b.id, 'shein.com', hash, other.id)).toBeNull();
      expect((await store.expenseReceipts.getForJob(first.id))).toMatchObject({ fingerprintDomain: 'shein.com', layoutHash: hash });
      await store.expenseReceipts.softDelete(w.a.id, first.id, at(10));
      expect(await store.expenseReceipts.findApprovedByFingerprint(w.a.id, 'shein.com', hash, other.id)).toBeNull();
    });

    it('fills the upload-time suggestion with the one sent with the approval (MUT-441 R7: absent fields only)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.ready({ suggested: { readerVersion: 'old' } });
      const result = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved: w.approved(), suggested: suggestion }, at(9));
      expect(result.kind === 'filed' && result.receipt.suggested).toEqual(suggestion);
    });

    it("refuses an unfinished upload, another profile's receipt, a deleted one, and leaves no expense behind when the insert fails", async () => {
      const store = await makeStore();
      const w = await world(store);
      const pending = await store.expenseReceipts.create(w.upload(), at(1));
      const r = await w.ready();
      const deleted = await w.ready();
      await store.expenseReceipts.softDelete(w.a.id, deleted.id, at(3));
      const file = (receiptId: string, organizationId = w.a.id, expense = w.expense()) => store.expenseReceipts.fileAsExpense({ organizationId, receiptId, userId: w.user.id, expense: { ...expense, organizationId }, approved: w.approved() }, at(9));

      expect((await file(pending.id)).kind).toBe('not_ready');
      expect((await file(r.id, w.b.id)).kind).toBe('not_found');
      expect((await file(deleted.id)).kind).toBe('not_found');
      // A category that doesn't exist (deleted since the route checked): the insert throws and the receipt stays To review.
      await expect(file(r.id, w.a.id, w.expense({ categoryId: '00000000-0000-4000-8000-0000000000ca' }))).rejects.toThrow();
      expect(await store.expenseReceipts.getById(w.a.id, r.id)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null, approved: null });
      expect((await store.expenses.list(w.a.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
    });

    if (options.concurrent) {
      it('of two concurrent approvals of one receipt, exactly one files it (row lock)', async () => {
        const store = await makeStore();
        const w = await world(store);
        const r = await w.ready();
        const results = await Promise.all([0, 1].map(() => store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved: w.approved() }, at(9))));
        expect(results.map((x) => x.kind).sort()).toEqual(['already_filed', 'filed']);
        expect((await store.expenses.list(w.a.id, {}, { limit: 10, cursor: null })).items).toHaveLength(1);
      });
    }

    describe('fileOntoExpense (MUT-389): a To-review receipt onto an expense that already exists', () => {
      const MAX = 10;
      const fileOnto = (store: LedgerStore, w: Awaited<ReturnType<typeof world>>, receiptId: string, expenseId: string, extra: { organizationId?: string; suggested?: ReceiptSuggestion } = {}) =>
        store.expenseReceipts.fileOntoExpense({ organizationId: extra.organizationId ?? w.a.id, receiptId, expenseId, maxReceipts: MAX, ...(extra.suggested ? { suggested: extra.suggested } : {}) });

      it('files it FILED onto the expense, keeps its suggestion, approves nothing, and creates no expense', async () => {
        const store = await makeStore();
        const w = await world(store);
        const e = await store.expenses.create(w.expense({ amountMinor: 4_200n }), at(1));
        const r = await w.ready({ suggested: suggestion }, 2);
        const result = await fileOnto(store, w, r.id, e.id);
        expect(result.kind).toBe('filed');
        if (result.kind !== 'filed') return;
        expect(result.expense).toMatchObject({ id: e.id, amountMinor: 4_200n, version: e.version });
        expect(result.receipt).toMatchObject({ expenseId: e.id, filingStatus: 'FILED', suggested: suggestion, approved: null, approvedAt: null, approvedByUserId: null, version: r.version + 1 });
        expect((await store.expenseReceipts.listByExpense(w.a.id, e.id)).map((x) => x.id)).toEqual([r.id]);
        expect((await store.expenses.list(w.a.id, {}, { limit: 10, cursor: null })).items).toHaveLength(1);
        expect(await store.expenseReceipts.countByFilingStatus(w.a.id)).toEqual({ toReview: 0, filed: 1 });
      });

      it('fills the stored suggestion with one sent at review time (MUT-441 R7: absent fields only)', async () => {
        const store = await makeStore();
        const w = await world(store);
        const e = await store.expenses.create(w.expense(), at(1));
        const r = await w.ready({ suggested: { readerVersion: 'old' } }, 2);
        const result = await fileOnto(store, w, r.id, e.id, { suggested: suggestion });
        expect(result.kind === 'filed' && result.receipt.suggested).toEqual(suggestion);
      });

      it('refuses a filed receipt (on another expense or this one), an unfinished upload, and a receipt that is gone or elsewhere', async () => {
        const store = await makeStore();
        const w = await world(store);
        const e = await store.expenses.create(w.expense(), at(1));
        const other = await store.expenses.create(w.expense(), at(2));
        const onOther = await w.ready({}, 3);
        expect((await fileOnto(store, w, onOther.id, other.id)).kind).toBe('filed');
        expect((await fileOnto(store, w, onOther.id, e.id)).kind).toBe('already_filed');
        expect((await fileOnto(store, w, onOther.id, other.id)).kind).toBe('already_filed');

        const pending = await store.expenseReceipts.create(w.upload(), at(4));
        expect((await fileOnto(store, w, pending.id, e.id)).kind).toBe('not_ready');
        const deleted = await w.ready({}, 5);
        await store.expenseReceipts.softDelete(w.a.id, deleted.id, at(6));
        expect((await fileOnto(store, w, deleted.id, e.id)).kind).toBe('not_found');
        const r = await w.ready({}, 7);
        expect((await fileOnto(store, w, r.id, e.id, { organizationId: w.b.id })).kind).toBe('not_found');
        expect(await store.expenseReceipts.getById(w.a.id, r.id)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null });
      });

      it("refuses a deleted expense, another profile's, and one that doesn't exist; the receipt stays To review", async () => {
        const store = await makeStore();
        const w = await world(store);
        const r = await w.ready({}, 1);
        const gone = await store.expenses.create(w.expense(), at(2));
        await store.expenses.softDelete(w.a.id, gone.id, at(3), 'unlink');
        const elsewhere = await store.expenses.create(w.expense({ organizationId: w.b.id }), at(4));
        expect((await fileOnto(store, w, r.id, gone.id)).kind).toBe('expense_not_found');
        expect((await fileOnto(store, w, r.id, elsewhere.id)).kind).toBe('expense_not_found');
        expect((await fileOnto(store, w, r.id, '00000000-0000-4000-8000-0000000000e1')).kind).toBe('expense_not_found');
        expect(await store.expenseReceipts.getById(w.a.id, r.id)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null, version: r.version });
      });

      it('refuses an expense already holding the maximum READY receipts; an unfinished upload on it does not count', async () => {
        const store = await makeStore();
        const w = await world(store);
        const e = await store.expenses.create(w.expense(), at(1));
        for (let i = 0; i < MAX - 1; i += 1) await w.ready({ expenseId: e.id }, 2 + i);
        await store.expenseReceipts.create(w.upload({ expenseId: e.id }), at(15));
        const tenth = await w.ready({}, 16);
        expect((await fileOnto(store, w, tenth.id, e.id)).kind).toBe('filed');
        const eleventh = await w.ready({}, 17);
        expect((await fileOnto(store, w, eleventh.id, e.id)).kind).toBe('too_many_receipts');
        expect(await store.expenseReceipts.getById(w.a.id, eleventh.id)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null });
        expect(await store.expenseReceipts.listByExpense(w.a.id, e.id)).toHaveLength(MAX);
      });

      it('keeps an earlier approval when a receipt unlinked by an expense delete is filed again (approves nothing new)', async () => {
        const store = await makeStore();
        const w = await world(store);
        const r = await w.ready({ suggested: suggestion }, 1);
        const first = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved: w.approved({ amountMinor: '1600' }) }, at(2));
        if (first.kind !== 'filed') throw new Error('setup: approve failed');
        await store.expenses.softDelete(w.a.id, first.expense.id, at(3), 'unlink');
        const typed = await store.expenses.create(w.expense(), at(4));
        const result = await fileOnto(store, w, r.id, typed.id);
        expect(result.kind === 'filed' && result.receipt).toMatchObject({ expenseId: typed.id, approved: w.approved({ amountMinor: '1600' }), approvedAt: at(2), approvedByUserId: w.user.id });
      });

      it('keeps the reading an earlier approval was made against: a suggestion sent with the re-file is not stored', async () => {
        const store = await makeStore();
        const w = await world(store);
        const r = await w.ready({ suggested: suggestion }, 1);
        const first = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved: w.approved({ amountMinor: '1600' }) }, at(2));
        if (first.kind !== 'filed') throw new Error('setup: approve failed');
        await store.expenses.softDelete(w.a.id, first.expense.id, at(3), 'unlink');
        const typed = await store.expenses.create(w.expense(), at(4));
        const result = await fileOnto(store, w, r.id, typed.id, { suggested: { readerVersion: 'phone-2.0', totalMinor: { value: '1600', source: 'ocr', confidence: 0.99 } } });
        // The edit-rate pair (suggested vs approved) stays the one the approval was made against.
        expect(result.kind === 'filed' && result.receipt).toMatchObject({ expenseId: typed.id, suggested: suggestion, approved: w.approved({ amountMinor: '1600' }) });
      });

      it('sends a receipt filed onto an expense back to To review, never approved, when that expense is deleted with the library on', async () => {
        const store = await makeStore();
        const w = await world(store);
        const e = await store.expenses.create(w.expense(), at(1));
        const r = await w.ready({}, 2);
        await fileOnto(store, w, r.id, e.id);
        const deleted = await store.expenses.softDelete(w.a.id, e.id, at(3), 'unlink');
        expect(deleted?.removedReceipts).toEqual([]);
        expect(await store.expenseReceipts.getById(w.a.id, r.id)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null, approved: null, status: 'READY' });
      });

      it('deletes library receipts with their expense when the library is off: one filed onto it and one approved into it', async () => {
        const store = await makeStore();
        const w = await world(store);
        const e = await store.expenses.create(w.expense(), at(1));
        const onto = await w.ready({}, 2);
        await fileOnto(store, w, onto.id, e.id);
        const approvedR = await w.ready({}, 3);
        const approvedOne = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: approvedR.id, userId: w.user.id, expense: w.expense(), approved: w.approved() }, at(4));
        if (approvedOne.kind !== 'filed') throw new Error('setup: approve failed');

        const a = await store.expenses.softDelete(w.a.id, e.id, at(5), 'remove');
        const b = await store.expenses.softDelete(w.a.id, approvedOne.expense.id, at(6), 'remove');
        expect(a?.removedReceipts.map((x) => x.id)).toEqual([onto.id]);
        expect(b?.removedReceipts.map((x) => x.id)).toEqual([approvedR.id]);
        expect(await store.expenseReceipts.getById(w.a.id, onto.id)).toBeNull();
        expect(await store.expenseReceipts.getById(w.a.id, approvedR.id)).toBeNull();
      });

      it('lets a second approval of a receipt unlinked by an expense delete replace the first approval', async () => {
        const store = await makeStore();
        const w = await world(store);
        const r = await w.ready({}, 1);
        const first = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved: w.approved({ amountMinor: '1600' }) }, at(2));
        if (first.kind !== 'filed') throw new Error('setup: approve failed');
        await store.expenses.softDelete(w.a.id, first.expense.id, at(3), 'unlink');
        const second = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense({ amountMinor: 1_700n }), approved: w.approved({ amountMinor: '1700' }) }, at(5));
        expect(second.kind === 'filed' && second.receipt).toMatchObject({ approved: w.approved({ amountMinor: '1700' }), approvedAt: at(5), approvedByUserId: w.user.id });
      });

      if (options.concurrent) {
        it('of two concurrent filings of one receipt (onto two expenses, or onto one and approved), exactly one files it', async () => {
          const store = await makeStore();
          const w = await world(store);
          const e1 = await store.expenses.create(w.expense(), at(1));
          const e2 = await store.expenses.create(w.expense(), at(2));
          const r1 = await w.ready({}, 3);
          const both = await Promise.all([fileOnto(store, w, r1.id, e1.id), fileOnto(store, w, r1.id, e2.id)]);
          expect(both.map((x) => x.kind).sort()).toEqual(['already_filed', 'filed']);

          const r2 = await w.ready({}, 4);
          const mixed = await Promise.all([
            fileOnto(store, w, r2.id, e1.id),
            store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r2.id, userId: w.user.id, expense: w.expense(), approved: w.approved() }, at(9)),
          ]);
          expect(mixed.map((x) => x.kind).sort()).toEqual(['already_filed', 'filed']);
          // The approval that lost created no expense: two typed ones, plus one only if the approval won.
          expect((await store.expenses.list(w.a.id, {}, { limit: 10, cursor: null })).items).toHaveLength(mixed[1].kind === 'filed' ? 3 : 2);
        });
      }
    });

    describe('refile (MUT-1328): a receipt onto another expense of its profile, or back to To review', () => {
      const refile = (store: LedgerStore, organizationId: string, receiptId: string, expenseId: string | null, maxReceipts = 10) => store.expenseReceipts.refile({ organizationId, receiptId, expenseId, maxReceipts });

      it('moves a filed receipt to another expense, keeps its suggestion and approval, and bumps its version once', async () => {
        const store = await makeStore();
        const w = await world(store);
        const r = await w.ready({ suggested: suggestion }, 1);
        const filed = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved: w.approved() }, at(2));
        if (filed.kind !== 'filed') throw new Error(filed.kind);
        const other = await store.expenses.create(w.expense({ vendor: 'Bakery' }), at(3));
        const result = await refile(store, w.a.id, r.id, other.id);
        expect(result).toMatchObject({ kind: 'refiled', fromExpenseId: filed.expense.id, changed: true });
        if (result.kind !== 'refiled') return;
        expect(result.receipt).toMatchObject({ expenseId: other.id, filingStatus: 'FILED', suggested: suggestion, approved: w.approved(), version: filed.receipt.version + 1 });
        expect(await store.expenseReceipts.listByExpense(w.a.id, filed.expense.id)).toEqual([]);
        expect((await store.expenseReceipts.listByExpense(w.a.id, other.id)).map((x) => x.id)).toEqual([r.id]);
        // The same place again writes nothing.
        const again = await refile(store, w.a.id, r.id, other.id);
        expect(again).toMatchObject({ kind: 'refiled', changed: false, receipt: { version: result.receipt.version } });
      });

      it('null sends it back to To review; a To-review receipt can be filed onto an expense', async () => {
        const store = await makeStore();
        const w = await world(store);
        const e = await store.expenses.create(w.expense(), at(1));
        const r = await w.ready({}, 2);
        expect(await refile(store, w.a.id, r.id, e.id)).toMatchObject({ kind: 'refiled', fromExpenseId: null, receipt: { expenseId: e.id, filingStatus: 'FILED' } });
        expect(await refile(store, w.a.id, r.id, null)).toMatchObject({ kind: 'refiled', fromExpenseId: e.id, receipt: { expenseId: null, filingStatus: 'TO_REVIEW' } });
        expect(await store.expenseReceipts.countByFilingStatus(w.a.id)).toEqual({ toReview: 1, filed: 0 });
      });

      it("refuses another profile's receipt or expense, a deleted expense, an unfinished upload, and a full target", async () => {
        const store = await makeStore();
        const w = await world(store);
        const r = await w.ready({}, 1);
        const theirs = await store.expenses.create(w.expense({ organizationId: w.b.id }), at(2));
        expect(await refile(store, w.b.id, r.id, null)).toEqual({ kind: 'not_found' });
        expect(await refile(store, w.a.id, r.id, theirs.id)).toEqual({ kind: 'expense_not_found' });
        const gone = await store.expenses.create(w.expense(), at(3));
        await store.expenses.softDelete(w.a.id, gone.id, at(4), 'unlink');
        expect(await refile(store, w.a.id, r.id, gone.id)).toEqual({ kind: 'expense_not_found' });
        const pending = await store.expenseReceipts.create(w.upload(), at(5));
        const e = await store.expenses.create(w.expense(), at(6));
        expect(await refile(store, w.a.id, pending.id, e.id)).toEqual({ kind: 'not_ready' });
        const held = await w.ready({}, 7);
        await refile(store, w.a.id, held.id, e.id);
        expect(await refile(store, w.a.id, r.id, e.id, 1)).toEqual({ kind: 'too_many_receipts' });
        expect((await store.expenseReceipts.getById(w.a.id, r.id))!.filingStatus).toBe('TO_REVIEW');
      });

      it('throws PeriodClosed when the current expense or the target is in a closed month, and writes nothing', async () => {
        const store = await makeStore();
        const w = await world(store);
        const september = await store.expenses.create(w.expense({ occurredOn: '2026-09-10' }), at(1));
        const october = await store.expenses.create(w.expense({ occurredOn: '2026-10-21' }), at(2));
        const r = await w.ready({}, 3);
        await refile(store, w.a.id, r.id, october.id);
        expect((await store.organizations.closeMonth(w.a.id, '2026-09', null, at(4), { actorId: null, requestId: null })).kind).toBe('closed');
        await expect(refile(store, w.a.id, r.id, september.id)).rejects.toBeInstanceOf(PeriodClosed);
        expect((await store.expenseReceipts.getById(w.a.id, r.id))!.expenseId).toBe(october.id);
      });
    });

    describe('completeOnExpense (MUT-397): a MUT-44 receipt turns READY under the expense lock', () => {
      const MAX = 10;
      /** An expense and a receipt started on it (PENDING_UPLOAD), as POST /v1/expenses/{id}/receipts leaves it. */
      async function pendingOn(store: LedgerStore, w: Awaited<ReturnType<typeof world>>) {
        const e = await store.expenses.create(w.expense(), at(1));
        const r = await store.expenseReceipts.create(w.upload({ expenseId: e.id }), at(2));
        return { e, r };
      }
      const fill = async (w: Awaited<ReturnType<typeof world>>, expenseId: string, n: number) => {
        for (let i = 0; i < n; i += 1) await w.ready({ expenseId }, 3);
      };

      it('completes a pending receipt on its expense: READY with completedAt', async () => {
        const store = await makeStore();
        const w = await world(store);
        const { e, r } = await pendingOn(store, w);
        const result = await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: e.id, receiptId: r.id, maxReceipts: MAX }, at(5));
        expect(result).toMatchObject({ kind: 'completed', receipt: { id: r.id, status: 'READY', expenseId: e.id } });
        expect((await store.expenseReceipts.getById(w.a.id, r.id))?.completedAt).toEqual(at(5));
      });

      it('answers already_ready for a receipt that is READY, changing nothing', async () => {
        const store = await makeStore();
        const w = await world(store);
        const { e, r } = await pendingOn(store, w);
        await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: e.id, receiptId: r.id, maxReceipts: MAX }, at(5));
        const again = await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: e.id, receiptId: r.id, maxReceipts: MAX }, at(6));
        expect(again).toMatchObject({ kind: 'already_ready', receipt: { id: r.id, status: 'READY' } });
        expect((await store.expenseReceipts.getById(w.a.id, r.id))?.completedAt).toEqual(at(5));
      });

      it("refuses a receipt on another expense or a deleted one (receipt_not_found), and another profile's or a missing expense (expense_not_found)", async () => {
        const store = await makeStore();
        const w = await world(store);
        const { e, r } = await pendingOn(store, w);
        const other = await store.expenses.create(w.expense(), at(3));
        expect((await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: other.id, receiptId: r.id, maxReceipts: MAX }, at(5))).kind).toBe('receipt_not_found');
        expect((await store.expenseReceipts.completeOnExpense({ organizationId: w.b.id, expenseId: e.id, receiptId: r.id, maxReceipts: MAX }, at(5))).kind).toBe('expense_not_found');
        expect((await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: '00000000-0000-4000-8000-000000000000', receiptId: r.id, maxReceipts: MAX }, at(5))).kind).toBe('expense_not_found');
        await store.expenseReceipts.softDelete(w.a.id, r.id, at(4));
        expect((await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: e.id, receiptId: r.id, maxReceipts: MAX }, at(5))).kind).toBe('receipt_not_found');
      });

      it('refuses a deleted expense, checked before the receipt (also when the delete removed its receipts)', async () => {
        const store = await makeStore();
        const w = await world(store);
        const unlinked = await pendingOn(store, w);
        await store.expenses.softDelete(w.a.id, unlinked.e.id, at(4), 'unlink');
        expect((await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: unlinked.e.id, receiptId: unlinked.r.id, maxReceipts: MAX }, at(5))).kind).toBe('expense_not_found');
        const removed = await pendingOn(store, w);
        await store.expenses.softDelete(w.a.id, removed.e.id, at(4), 'remove');
        expect((await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: removed.e.id, receiptId: removed.r.id, maxReceipts: MAX }, at(5))).kind).toBe('expense_not_found');
      });

      it('refuses at the cap and leaves the receipt PENDING_UPLOAD; unfinished uploads on the expense do not count', async () => {
        const store = await makeStore();
        const w = await world(store);
        const { e, r } = await pendingOn(store, w);
        await store.expenseReceipts.create(w.upload({ expenseId: e.id }), at(2)); // another unfinished upload
        await fill(w, e.id, MAX - 1);
        expect((await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: e.id, receiptId: r.id, maxReceipts: MAX }, at(5))).kind).toBe('completed');
        const late = await store.expenseReceipts.create(w.upload({ expenseId: e.id }), at(6));
        expect((await store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: e.id, receiptId: late.id, maxReceipts: MAX }, at(7))).kind).toBe('too_many_receipts');
        expect(await store.expenseReceipts.getById(w.a.id, late.id)).toMatchObject({ status: 'PENDING_UPLOAD' });
        expect(await store.expenseReceipts.listByExpense(w.a.id, e.id)).toHaveLength(MAX);
      });

      it('of two concurrent completions at one place left, exactly one wins (expense lock; no interleaving in memory)', async () => {
        const store = await makeStore();
        const w = await world(store);
        const { e, r } = await pendingOn(store, w);
        const r2 = await store.expenseReceipts.create(w.upload({ expenseId: e.id }), at(2));
        await fill(w, e.id, MAX - 1);
        const results = await Promise.all([r, r2].map((x) => store.expenseReceipts.completeOnExpense({ organizationId: w.a.id, expenseId: e.id, receiptId: x.id, maxReceipts: MAX }, at(5))));
        expect(results.map((x) => x.kind).sort()).toEqual(['completed', 'too_many_receipts']);
        expect(await store.expenseReceipts.listByExpense(w.a.id, e.id)).toHaveLength(MAX);
      });
    });

    it('counts the edit rate per field over approvals in a range, never values', async () => {
      const store = await makeStore();
      const w = await world(store);
      // The figure spans every profile, so a shared database's earlier runs must fall outside this run's window.
      const base = Date.UTC(2031, 0, 1) + Math.floor(Math.random() * 1e11);
      const when = (ms: number) => new Date(base + ms);
      const approve = async (suggested: ReceiptSuggestion | undefined, approved: ApprovedReceiptFields, ms: number) => {
        const r = await w.ready(suggested ? { suggested } : {}, ms);
        await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved }, when(ms));
      };
      // Read right; amount edited; currency edited (counts against amount too); no suggestion at all; outside the range.
      await approve(suggestion, w.approved(), 10);
      await approve(suggestion, w.approved({ amountMinor: '1600' }), 20);
      await approve(suggestion, w.approved({ currency: 'USD' }), 30);
      await approve(undefined, w.approved(), 40);
      await approve(suggestion, w.approved({ occurredOn: '2026-10-20' }), 900);

      const rates = await store.expenseReceipts.editRates({ from: when(0), to: when(500) });
      const zero = { suggested: 0, edited: 0 };
      const none = { date: zero, amount: zero, currency: zero, vendor: zero };
      expect(rates).toEqual({
        approved: 4,
        fields: { date: { suggested: 3, edited: 0 }, amount: { suggested: 3, edited: 2 }, currency: { suggested: 3, edited: 1 }, vendor: { suggested: 0, edited: 0 } },
        amountAndDate: { suggested: 3, unedited: 1 },
        // MUT-1009: every suggested field here came from OCR, and nothing was re-checked by the AI.
        bySource: { qr: none, 'pdf-text': none, ocr: { date: { suggested: 3, edited: 0 }, amount: { suggested: 3, edited: 2 }, currency: { suggested: 3, edited: 1 }, vendor: { suggested: 0, edited: 0 } }, vendor: none, ai: none, fingerprint: none, rules: none },
        recheck: { replaced: { suggested: 0, edited: 0 }, agreed: { suggested: 0, edited: 0 }, aiEmpty: 0 },
      });
    });
  });

  describe(`${name} LedgerStore receipts: unfinished uploads (MUT-818)`, () => {
    it('keeps where an upload came from: the portal, the phone (MUT-1337)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const from = async (source?: 'UPLOAD' | 'PHONE') => (await store.expenseReceipts.create({ ...w.upload(), ...(source ? { source } : {}) }, at(1))).source ?? 'UPLOAD';
      expect([await from(), await from('UPLOAD'), await from('PHONE')]).toEqual(['UPLOAD', 'UPLOAD', 'PHONE']);
    });

    it('lists pending uploads created before the cut-off, oldest first, and drops each once, only while it is still pending', async () => {
      const store = await makeStore();
      const w = await world(store);
      const old1 = await store.expenseReceipts.create(w.upload(), at(1));
      const old2 = await store.expenseReceipts.create(w.upload(), at(2));
      const fresh = await store.expenseReceipts.create(w.upload(), at(50));
      const done = await store.expenseReceipts.create(w.upload(), at(3));
      await store.expenseReceipts.complete(done.organizationId, done.id, at(4));
      const deleted = await store.expenseReceipts.create(w.upload(), at(5));
      await store.expenseReceipts.softDelete(deleted.organizationId, deleted.id, at(6));

      // Read across every profile: on a database earlier runs used, their uploads are listed too, so only this one's count.
      const mine = async () => (await store.expenseReceipts.unfinishedUploadsBefore(at(10), 100_000)).filter((r) => r.organizationId === w.a.id);
      const listed = await mine();
      expect(listed.map((r) => r.id)).toEqual([old1.id, old2.id]);
      expect(await store.expenseReceipts.unfinishedUploadsBefore(at(10), 1)).toHaveLength(1);
      expect(listed.map((r) => r.id)).not.toContain(fresh.id);

      expect(await store.expenseReceipts.dropUnfinishedUpload(w.a.id, old1.id, at(20))).toBe(true);
      expect(await store.expenseReceipts.dropUnfinishedUpload(w.a.id, old1.id, at(21))).toBe(false);
      expect(await store.expenseReceipts.dropUnfinishedUpload(w.b.id, old2.id, at(21))).toBe(false);
      expect(await store.expenseReceipts.dropUnfinishedUpload(w.a.id, done.id, at(21))).toBe(false);
      expect((await store.expenseReceipts.getById(w.a.id, done.id))?.deletedAt ?? null).toBeNull();
      expect((await mine()).map((r) => r.id)).toEqual([old2.id]);
    });
  });

  describe(`${name} LedgerStore receipts: thumbnails (MUT-1332)`, () => {
    const clean = async (store: LedgerStore, r: { id: string; organizationId: string; storageKey: string; filename: string }, scannedAt: Date) =>
      store.scans.applyVerdict({ kind: 'expense_receipt', id: r.id, organizationId: r.organizationId, storageKey: r.storageKey, objectGeneration: null, scanAttempts: 1, scanQueuedAt: scannedAt, filename: r.filename }, 'g1', { verdict: 'CLEAN', engine: 'test', signatures: [] }, scannedAt);

    it('the backfill lists CLEAN receipts with no thumbnail yet, scanned longest ago first; a settled one leaves it', async () => {
      const store = await makeStore();
      const w = await world(store);
      const later = await w.ready({}, 1);
      const earlier = await w.ready({}, 2);
      const unscanned = await w.ready({}, 3);
      expect(await clean(store, later, new Date('2040-01-02T00:00:00Z'))).toBe(true);
      expect(await clean(store, earlier, new Date('2040-01-01T00:00:00Z'))).toBe(true);
      const mine = (rows: Array<{ id: string }>) => rows.map((r) => r.id).filter((id) => [later.id, earlier.id, unscanned.id].includes(id));
      // Other tests' rows share a Prisma database: look at this test's own, in a page long enough to hold them.
      expect(mine(await store.expenseReceipts.listThumbnailBacklog(10_000))).toEqual([earlier.id, later.id]);

      expect(await store.expenseReceipts.setThumbnail(earlier.id, { status: 'READY', key: `${earlier.storageKey}.thumb.webp` }, at(9))).toBe(true);
      expect(await store.expenseReceipts.getById(w.a.id, earlier.id)).toMatchObject({ thumbnailStatus: 'READY', thumbnailKey: `${earlier.storageKey}.thumb.webp`, thumbnailAt: at(9) });
      expect(mine(await store.expenseReceipts.listThumbnailBacklog(10_000))).toEqual([later.id]);
    });

    it('records an outcome once: a second, or one on a deleted receipt, writes nothing; a failure keeps no key', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.ready({}, 1);
      expect(await store.expenseReceipts.setThumbnail(r.id, { status: 'FAILED', key: null }, at(5))).toBe(true);
      expect(await store.expenseReceipts.setThumbnail(r.id, { status: 'READY', key: 'x' }, at(6))).toBe(false);
      expect(await store.expenseReceipts.getById(w.a.id, r.id)).toMatchObject({ thumbnailStatus: 'FAILED', thumbnailKey: null });
      const gone = await w.ready({}, 2);
      await store.expenseReceipts.softDelete(w.a.id, gone.id, at(3));
      expect(await store.expenseReceipts.setThumbnail(gone.id, { status: 'READY', key: 'y' }, at(7))).toBe(false);
    });
  });

  describe(`${name} LedgerStore receipts library: invoice date filters and sort (MUT-1335)`, () => {
    const read = (day: string): ReceiptSuggestion => ({ readerVersion: 'server-ocr-1', date: { value: day, source: 'ocr', confidence: 0.9 } });
    const ids = (page: { items: Array<{ id: string }> }) => page.items.map((r) => r.id);
    const all = async (store: LedgerStore, orgId: string, filter: Parameters<LedgerStore['expenseReceipts']['list']>[1], sort: 'invoice_desc' | 'invoice_asc' | undefined, limit = 2) => {
      const seen: string[] = [];
      let cursor = null;
      for (let guard = 0; guard < 20; guard += 1) {
        const page: Awaited<ReturnType<LedgerStore['expenseReceipts']['list']>> = await store.expenseReceipts.list(orgId, filter, { limit, cursor, ...(sort ? { sort } : {}) });
        seen.push(...ids(page));
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      return seen;
    };

    async function library(store: LedgerStore) {
      const w = await world(store);
      const e = await store.expenses.create(w.expense({ occurredOn: '2026-10-05' }), at(1));
      const filed = await w.ready({ expenseId: e.id, suggested: read('2026-01-01'), receivedOn: '2026-10-22' }, 2);
      const sep = await w.ready({ suggested: read('2026-09-14'), receivedOn: '2026-10-20' }, 3);
      const sepTie = await w.ready({ suggested: read('2026-09-14'), receivedOn: '2026-10-21' }, 4);
      const none = await w.ready({ receivedOn: '2026-10-21' }, 5);
      const bad = await w.ready({ suggested: read('14/09/2026'), receivedOn: '2026-10-22' }, 6);
      const aug = await w.ready({ suggested: read('2026-08-01'), receivedOn: '2026-10-22' }, 7);
      return { w, e, filed, sep, sepTie, none, bad, aug };
    }

    it('lists the invoice date: the filed expense\'s, else the date read, else none', async () => {
      const store = await makeStore();
      const l = await library(store);
      const items = (await store.expenseReceipts.list(l.w.a.id, {}, { limit: 10, cursor: null })).items;
      const dayOf = (id: string) => items.find((r) => r.id === id)!.invoiceOn;
      expect([dayOf(l.filed.id), dayOf(l.sep.id), dayOf(l.none.id), dayOf(l.bad.id), dayOf(l.aug.id)]).toEqual(['2026-10-05', '2026-09-14', null, null, '2026-08-01']);
    });

    it('filters by an inclusive invoice range (leaving out receipts with none), by invoice=none, and by upload day, together', async () => {
      const store = await makeStore();
      const l = await library(store);
      const list = (filter: Parameters<LedgerStore['expenseReceipts']['list']>[1]) => store.expenseReceipts.list(l.w.a.id, filter, { limit: 10, cursor: null });
      expect(ids(await list({ invoiceFrom: '2026-09-01', invoiceTo: '2026-10-31' }))).toEqual([l.sepTie.id, l.sep.id, l.filed.id]);
      expect(ids(await list({ invoiceFrom: '2026-09-14', invoiceTo: '2026-09-14' }))).toEqual([l.sepTie.id, l.sep.id]);
      expect(ids(await list({ invoiceTo: '2026-09-13' }))).toEqual([l.aug.id]);
      expect(ids(await list({ invoiceNone: true }))).toEqual([l.bad.id, l.none.id]);
      expect(ids(await list({ invoiceNone: true, from: '2026-10-22' }))).toEqual([l.bad.id]);
      expect(ids(await list({ invoiceFrom: '2026-09-01', from: '2026-10-21', to: '2026-10-21' }))).toEqual([l.sepTie.id]);
      expect(ids(await list({ invoiceFrom: '2026-09-01', filingStatus: 'TO_REVIEW' }))).toEqual([l.sepTie.id, l.sep.id]);
    });

    it('MUT-2519: counts what is to review per invoice month inside the range, and what has no date; never a filed, unknown or other profile\'s one', async () => {
      const store = await makeStore();
      const l = await library(store);
      expect(await store.expenseReceipts.toReviewByInvoiceMonth(l.w.a.id, { from: '2026-09-01', to: '2026-10-31' })).toEqual({ months: new Map([['2026-09', 2]]), undated: 2 });
      expect(await store.expenseReceipts.toReviewByInvoiceMonth(l.w.a.id, { from: '2026-08-01', to: '2026-09-14' })).toEqual({ months: new Map([['2026-08', 1], ['2026-09', 2]]), undated: 2 });
      expect(await store.expenseReceipts.toReviewByInvoiceMonth(l.w.b.id, { from: '2026-01-01', to: '2026-12-31' })).toEqual({ months: new Map(), undated: 0 });
      await store.expenseReceipts.setUnknown(l.w.a.id, l.sep.id, l.sep.version, at(30));
      await store.expenseReceipts.setUnknown(l.w.a.id, l.none.id, l.none.version, at(30));
      expect(await store.expenseReceipts.toReviewByInvoiceMonth(l.w.a.id, { from: '2026-09-01', to: '2026-10-31' })).toEqual({ months: new Map([['2026-09', 1]]), undated: 1 });
    });

    it('narrows to the given ids (MUT-1336): only READY, live receipts of the profile; none of another profile; with the other filters', async () => {
      const store = await makeStore();
      const l = await library(store);
      const list = (orgId: string, filter: Parameters<LedgerStore['expenseReceipts']['list']>[1]) => store.expenseReceipts.list(orgId, filter, { limit: 10, cursor: null });
      expect(ids(await list(l.w.a.id, { ids: [l.sep.id, l.aug.id] })).sort()).toEqual([l.sep.id, l.aug.id].sort());
      expect((await list(l.w.a.id, { ids: [l.sep.id, l.aug.id] })).matchingCount).toBe(2);
      expect(ids(await list(l.w.b.id, { ids: [l.sep.id] }))).toEqual([]);
      expect(ids(await list(l.w.a.id, { ids: [l.sep.id, l.aug.id], invoiceFrom: '2026-09-01' }))).toEqual([l.sep.id]);
      expect(ids(await list(l.w.a.id, { ids: [] }))).toEqual([]);
    });

    it('says how many match on the first page only', async () => {
      const store = await makeStore();
      const l = await library(store);
      const first = await store.expenseReceipts.list(l.w.a.id, { invoiceFrom: '2026-01-01' }, { limit: 2, cursor: null, sort: 'invoice_desc' });
      expect(first.matchingCount).toBe(4);
      const second = await store.expenseReceipts.list(l.w.a.id, { invoiceFrom: '2026-01-01' }, { limit: 2, cursor: first.nextCursor, sort: 'invoice_desc' });
      expect(second.matchingCount).toBeUndefined();
      expect((await store.expenseReceipts.list(l.w.a.id, {}, { limit: 1, cursor: null })).matchingCount).toBe(6);
      expect((await store.expenseReceipts.list(l.w.b.id, {}, { limit: 1, cursor: null })).matchingCount).toBe(0);
    });

    it('sorts by invoice date both ways, receipts with none last, ties by upload, paged without gaps or repeats', async () => {
      const store = await makeStore();
      const l = await library(store);
      expect(await all(store, l.w.a.id, {}, 'invoice_desc')).toEqual([l.filed.id, l.sepTie.id, l.sep.id, l.aug.id, l.bad.id, l.none.id]);
      expect(await all(store, l.w.a.id, {}, 'invoice_asc')).toEqual([l.aug.id, l.sep.id, l.sepTie.id, l.filed.id, l.none.id, l.bad.id]);
      for (const limit of [1, 3, 5]) {
        expect(await all(store, l.w.a.id, {}, 'invoice_desc', limit)).toEqual([l.filed.id, l.sepTie.id, l.sep.id, l.aug.id, l.bad.id, l.none.id]);
        expect(await all(store, l.w.a.id, {}, 'invoice_asc', limit)).toEqual([l.aug.id, l.sep.id, l.sepTie.id, l.filed.id, l.none.id, l.bad.id]);
      }
      expect(await all(store, l.w.a.id, {}, undefined, 4)).toEqual([l.aug.id, l.bad.id, l.none.id, l.sepTie.id, l.sep.id, l.filed.id]);
    });

    it('keeps the invoice date in step: an expense date edit, a delete (back to the date read), filing onto an expense, a new read', async () => {
      const store = await makeStore();
      const l = await library(store);
      const dayOf = async (id: string) => (await store.expenseReceipts.list(l.w.a.id, {}, { limit: 20, cursor: null })).items.find((r) => r.id === id)!.invoiceOn;

      const edited = await store.expenses.update(l.w.a.id, l.e.id, l.e.version, { occurredOn: '2026-11-02' }, at(20));
      expect(edited.kind).toBe('updated');
      expect(await dayOf(l.filed.id)).toBe('2026-11-02');
      expect(ids(await store.expenseReceipts.list(l.w.a.id, { invoiceFrom: '2026-11-01' }, { limit: 10, cursor: null }))).toEqual([l.filed.id]);

      await store.expenses.softDelete(l.w.a.id, l.e.id, at(21), 'unlink');
      expect(await dayOf(l.filed.id)).toBe('2026-01-01');

      const target = await store.expenses.create(l.w.expense({ occurredOn: '2026-07-07' }), at(22));
      expect((await store.expenseReceipts.fileOntoExpense({ organizationId: l.w.a.id, receiptId: l.none.id, expenseId: target.id, maxReceipts: 10 })).kind).toBe('filed');
      expect(await dayOf(l.none.id)).toBe('2026-07-07');

      // MUT-1328: refiling onto another expense, or back To review (the date read: none for this one).
      expect((await store.expenseReceipts.refile({ organizationId: l.w.a.id, receiptId: l.sep.id, expenseId: target.id, maxReceipts: 10 })).kind).toBe('refiled');
      expect(await dayOf(l.sep.id)).toBe('2026-07-07');
      expect((await store.expenseReceipts.refile({ organizationId: l.w.a.id, receiptId: l.none.id, expenseId: null, maxReceipts: 10 })).kind).toBe('refiled');
      expect(await dayOf(l.none.id)).toBeNull();
      expect((await store.expenseReceipts.refile({ organizationId: l.w.a.id, receiptId: l.sep.id, expenseId: null, maxReceipts: 10 })).kind).toBe('refiled');
      expect(await dayOf(l.sep.id)).toBe('2026-09-14');

      const filedNew = await store.expenseReceipts.fileAsExpense({ organizationId: l.w.a.id, receiptId: l.aug.id, userId: l.w.user.id, expense: l.w.expense({ occurredOn: '2026-06-06' }), approved: l.w.approved({ occurredOn: '2026-06-06' }) }, at(23));
      expect(filedNew.kind).toBe('filed');
      expect(await dayOf(l.aug.id)).toBe('2026-06-06');

      const bad = (await store.expenseReceipts.getById(l.w.a.id, l.bad.id))!;
      // The stored read had a date that is no day; a fill-absent merge keeps it, so read a receipt with no date at all.
      const fresh = await l.w.ready({ suggested: { readerVersion: 'x' } }, 30);
      expect(await dayOf(fresh.id)).toBeNull();
      expect((await store.expenseReceipts.setSuggested(l.w.a.id, fresh.id, fresh.version, read('2026-05-05'))).kind).toBe('updated');
      expect(await dayOf(fresh.id)).toBe('2026-05-05');
      expect(await dayOf(bad.id)).toBeNull();
    });

    it('a submitter\'s scope still narrows the filtered list and its count (MUT-305)', async () => {
      const store = await makeStore();
      const l = await library(store);
      const page = await store.expenseReceipts.list(l.w.a.id, { invoiceFrom: '2026-01-01', uploadedByUserId: '00000000-0000-4000-8000-0000000000ff' }, { limit: 10, cursor: null, sort: 'invoice_asc' });
      expect(page).toMatchObject({ items: [], matchingCount: 0, nextCursor: null });
    });
  });

  describe(`${name} LedgerStore receipts: server reading state (MUT-441)`, () => {
    it('keeps how a receipt was captured; absent means a photo, and nothing is being read yet', async () => {
      const store = await makeStore();
      const w = await world(store);
      const scanned = await store.expenseReceipts.create(w.upload({ captureHint: 'SCANNED' }), at(1));
      expect(scanned.captureHint).toBe('SCANNED');
      expect((await store.expenseReceipts.getById(w.a.id, scanned.id))?.captureHint).toBe('SCANNED');
      const photo = await w.ready({}, 2);
      // Memory (local mode) leaves the server-only fields off a record (MUT-436's pattern); both read the same.
      expect(photo.captureHint ?? 'PHOTO').toBe('PHOTO');
      expect(photo.readStatus ?? 'NONE').toBe('NONE');
      expect(photo.readAttempts ?? 0).toBe(0);
      expect(photo.readLeaseUntil ?? null).toBeNull();
      expect(photo.readRequestedAt ?? null).toBeNull();
      expect(photo.readFailReason ?? null).toBeNull();
    });

    // R7 (Basel, 2026-10-28): every writer fills only absent fields; what the server read is never replaced.
    const serverRead: ReceiptSuggestion = {
      readerVersion: 'server-ocr-test-1',
      date: { value: '2026-10-21', source: 'ocr', confidence: 0.9 },
      totalMinor: { value: '1500', source: 'ocr', confidence: 0.88 },
    };
    const clientRead: ReceiptSuggestion = {
      readerVersion: 'phone-2.0',
      totalMinor: { value: '9900', source: 'ocr', confidence: 0.99 },
      vendorName: { value: 'Cafe', source: 'ocr', confidence: 0.8 },
    };
    const merged: ReceiptSuggestion = { ...serverRead, readerVersion: 'phone-2.0', vendorName: clientRead.vendorName };

    it('setSuggested fills only the absent fields of the stored suggestion', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.ready({ suggested: serverRead });
      const updated = await store.expenseReceipts.setSuggested(w.a.id, r.id, r.version, clientRead);
      expect(updated).toMatchObject({ kind: 'updated', record: { suggested: merged, version: r.version + 1 } });
      expect((await store.expenseReceipts.getById(w.a.id, r.id))?.suggested).toEqual(merged);
    });

    it('approval with a suggestion keeps what the server read and adds only what it lacked', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.ready({ suggested: serverRead });
      const result = await store.expenseReceipts.fileAsExpense({ organizationId: w.a.id, receiptId: r.id, userId: w.user.id, expense: w.expense(), approved: w.approved(), suggested: clientRead }, at(9));
      expect(result.kind === 'filed' && result.receipt.suggested).toEqual(merged);
    });

    it('filing onto an expense with a suggestion keeps what the server read and adds only what it lacked', async () => {
      const store = await makeStore();
      const w = await world(store);
      const e = await store.expenses.create(w.expense(), at(1));
      const r = await w.ready({ suggested: serverRead }, 2);
      const result = await store.expenseReceipts.fileOntoExpense({ organizationId: w.a.id, receiptId: r.id, expenseId: e.id, maxReceipts: 10, suggested: clientRead });
      expect(result.kind === 'filed' && result.receipt.suggested).toEqual(merged);
    });
  });
}
