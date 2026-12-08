import { describe, expect, it } from 'vitest';
import type { AuditEventInput, CreateBillFromExpenseInput, CreateExpenseInput, ExpenseRecord, LedgerStore } from '../ports.js';

/**
 * MUT-1468 storage contract (epic MUT-1402): an expense made a bill in one transaction (`bills.createFromExpense`), the
 * payment answer (`expenses.setPaidWith`), and what a bill payment's expense carries (its method, the bill's allocation
 * number). Run against the memory store and Postgres, so both write and refuse alike.
 */
export function describeLedgerStoreBillFromExpenseContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore expense-to-bill contract (MUT-1468)`, () => {
    const unique = () => Math.random().toString(36).slice(2, 10);
    const at = (minute: number) => new Date(Date.UTC(2026, 10, 29, 9, minute, 0));
    const noAudit = () => [] as AuditEventInput[];

    async function profile(store: LedgerStore) {
      const { user, personalOrganization } = await store.users.create({
        email: `frombill-${unique()}@shop-${unique()}.ps`,
        displayName: 'Owner',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
        locale: 'ar',
        personal: { name: `Shop ${unique()}`, slug: `shop-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        at: at(0),
      });
      const organizationId = personalOrganization.id;
      const vendor = (await store.vendors.resolve({ organizationId, name: `Supplier ${unique()}` }, at(0)))!;
      return { organizationId, userId: user.id, vendor };
    }

    async function expense(store: LedgerStore, p: Awaited<ReturnType<typeof profile>>, over: Partial<CreateExpenseInput> = {}): Promise<ExpenseRecord> {
      return store.expenses.create(
        {
          organizationId: p.organizationId,
          occurredOn: '2026-11-10',
          amountMinor: 117000n,
          currency: 'ILS',
          title: 'Printer toner',
          vendor: p.vendor.canonicalName,
          vendorId: p.vendor.id,
          categoryId: null,
          customerId: null,
          projectId: null,
          notes: 'Two boxes',
          createdByUserId: p.userId,
          vatTreatment: 'STANDARD_RATED',
          vatRateBasisPoints: 1700,
          netMinor: 100000n,
          vatMinor: 17000n,
          allocationNumber: '123456789',
          ...over,
        },
        at(1),
      );
    }

    function fromExpense(e: ExpenseRecord, userId: string, over: Partial<CreateBillFromExpenseInput> = {}): CreateBillFromExpenseInput {
      return {
        organizationId: e.organizationId,
        expenseId: e.id,
        expectedVersion: e.version,
        bill: {
          organizationId: e.organizationId,
          vendorId: e.vendorId!,
          vendor: e.vendor!,
          currency: e.currency,
          grossMinor: e.amountMinor,
          vatTreatment: e.vatTreatment,
          vatRateBasisPoints: e.vatRateBasisPoints,
          netMinor: e.netMinor,
          vatMinor: e.vatMinor,
          allocationNumber: e.allocationNumber,
          issueDate: e.occurredOn,
          dueDate: '2026-12-10',
          title: e.title,
          reference: 'INV-42',
          notes: e.notes,
          categoryId: e.categoryId,
          createdByUserId: userId,
        },
        ...over,
      };
    }

    async function readyReceipt(store: LedgerStore, organizationId: string, expenseId: string, userId: string, finish = true) {
      const r = await store.expenseReceipts.create({ organizationId, expenseId, filename: 'toner.pdf', mimeType: 'application/pdf', sizeBytes: 1000, receivedOn: '2026-11-10', uploadedByUserId: userId, requestId: null }, at(1));
      await store.expenseReceipts.setKey(organizationId, r.id, `receipts/${r.id}`);
      if (finish) await store.expenseReceipts.complete(organizationId, r.id, at(1));
      return r.id;
    }

    it('creates the bill from the expense, moves its receipts and deletes the expense, all at once', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const e = await expense(store, p);
      const receiptId = await readyReceipt(store, p.organizationId, e.id, p.userId);
      const audit: string[] = [];
      const result = await store.bills.createFromExpense(fromExpense(e, p.userId), at(2), () => true, (bill) => {
        audit.push(bill.id);
        return [{ organizationId: p.organizationId, actorType: 'USER', actorId: p.userId, action: 'expense.made_bill', entityType: 'expense', entityId: e.id, metadata: { billId: bill.id }, requestId: null }];
      });
      expect(result.kind).toBe('created');
      if (result.kind !== 'created') return;
      expect(result.bill).toMatchObject({ status: 'OPEN', paidMinor: 0n, grossMinor: 117000n, vatMinor: 17000n, netMinor: 100000n, allocationNumber: '123456789', issueDate: '2026-11-10', dueDate: '2026-12-10', title: 'Printer toner', notes: 'Two boxes', reference: 'INV-42', vendorId: p.vendor.id });
      expect(result.receiptIds).toEqual([receiptId]);
      expect(audit).toEqual([result.bill.id]);
      expect(await store.expenses.getById(p.organizationId, e.id)).toBeNull();
      expect((await store.bills.receipts(p.organizationId, result.bill.id)).map((r) => r.id)).toEqual([receiptId]);
      expect(await store.expenseReceipts.getById(p.organizationId, receiptId)).toMatchObject({ expenseId: null, billId: result.bill.id, filingStatus: 'FILED' });
    });

    it('a stale version, a refusal under the lock or an unfinished upload writes nothing', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const e = await expense(store, p);
      expect(await store.bills.createFromExpense(fromExpense(e, p.userId, { expectedVersion: e.version + 1 }), at(2), () => true, noAudit)).toEqual({ kind: 'stale', currentVersion: e.version });
      const refused = await store.bills.createFromExpense(fromExpense(e, p.userId), at(2), () => false, noAudit);
      expect(refused.kind).toBe('refused');
      await readyReceipt(store, p.organizationId, e.id, p.userId, false);
      expect(await store.bills.createFromExpense(fromExpense(e, p.userId), at(2), () => true, noAudit)).toEqual({ kind: 'receipt_not_ready' });
      expect(await store.expenses.getById(p.organizationId, e.id)).toMatchObject({ id: e.id, deletedAt: null });
      expect((await store.bills.list(p.organizationId, {}, { limit: 10, cursor: null })).items).toEqual([]);
      expect(await store.bills.createFromExpense(fromExpense({ ...e, id: crypto.randomUUID() }, p.userId), at(2), () => true, noAudit)).toEqual({ kind: 'not_found' });
    });

    it('a payment on the bill posts an expense paid with its method and carrying the allocation number', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const e = await expense(store, p);
      const made = await store.bills.createFromExpense(fromExpense(e, p.userId), at(2), () => true, noAudit);
      if (made.kind !== 'created') throw new Error(made.kind);
      const paid = await store.bills.recordPayment(
        { organizationId: p.organizationId, currency: 'ILS', amountMinor: 117000n, paidOn: '2026-11-20', method: 'CARD', reference: null, notes: null, allocations: [{ billId: made.bill.id, amountMinor: 117000n }], vendorId: null, createdByUserId: p.userId, requestId: null, clientRequestKey: null },
        at(3),
        noAudit,
      );
      if (paid.kind !== 'recorded') throw new Error(paid.kind);
      const posted = await store.expenses.getById(p.organizationId, paid.view.allocations[0]!.expenseId!);
      expect(posted).toMatchObject({ paidWith: 'CARD', allocationNumber: '123456789', amountMinor: 117000n, vatMinor: 17000n });
    });

    it('setPaidWith answers, clears and refuses a stale version; an expense created with an answer keeps it', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const e = await expense(store, p, { paidWith: 'CHEQUE' });
      expect(e.paidWith).toBe('CHEQUE');
      const set = await store.expenses.setPaidWith(p.organizationId, e.id, e.version, 'CASH', at(2));
      expect(set).toMatchObject({ kind: 'updated', record: { paidWith: 'CASH', version: e.version + 1 } });
      expect((await store.expenses.setPaidWith(p.organizationId, e.id, e.version, 'BANK', at(2))).kind).toBe('stale');
      const cleared = await store.expenses.setPaidWith(p.organizationId, e.id, e.version + 1, null, at(3));
      expect(cleared).toMatchObject({ kind: 'updated', record: { version: e.version + 2 } });
      expect((await store.expenses.getById(p.organizationId, e.id))?.paidWith ?? null).toBeNull();
      expect((await store.expenses.setPaidWith(p.organizationId, crypto.randomUUID(), 1, 'CASH', at(3))).kind).toBe('not_found');
    });
  });
}
