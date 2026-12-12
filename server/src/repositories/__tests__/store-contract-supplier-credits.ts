import { describe, expect, it } from 'vitest';
import type { AuditEventInput, CreateBillInput, CreateSupplierCreditInput, LedgerStore, ReceiptSuggestion } from '../ports.js';

/**
 * MUT-1800 storage contract (ADR-529): supplier credits, their applications to bills and expenses, the bill's
 * creditedMinor and status, the credit note's receipt filed by its credit, undo, and the month close for an expense's
 * credit. Run against the memory store and Postgres (test:db), so both refuse and write alike, CHECKs included.
 */
export function describeLedgerStoreSupplierCreditContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore supplier credit contract`, () => {
    const unique = () => Math.random().toString(36).slice(2, 10);
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 12, 9, minute, 0));
    const noAudit = () => [] as AuditEventInput[];

    async function profile(store: LedgerStore) {
      const { user, personalOrganization } = await store.users.create({
        email: `credits-${unique()}@firm-${unique()}.ps`,
        displayName: 'Bookkeeper',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
        locale: 'ar',
        personal: { name: `Firm ${unique()}`, slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        at: at(0),
      });
      const organizationId = personalOrganization.id;
      const vendor = (await store.vendors.resolve({ organizationId, name: `Supplier ${unique()}` }, at(0)))!;
      const other = (await store.vendors.resolve({ organizationId, name: `Landlord ${unique()}` }, at(0)))!;
      return { organizationId, userId: user.id, vendor, other };
    }
    type P = Awaited<ReturnType<typeof profile>>;

    async function bill(store: LedgerStore, p: P, over: Partial<CreateBillInput> = {}) {
      const input: CreateBillInput = { organizationId: p.organizationId, vendorId: p.vendor.id, vendor: p.vendor.canonicalName, currency: 'ILS', grossMinor: 117000n, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Cards', reference: '12345', notes: null, categoryId: null, createdByUserId: p.userId, receiptId: null, ...over };
      const result = await store.bills.create(input, at(1), noAudit);
      if (result.kind !== 'created') throw new Error(result.kind);
      return result.bill;
    }

    async function creditNote(store: LedgerStore, p: P, kind: 'CREDIT_NOTE' | 'TAX_INVOICE' = 'CREDIT_NOTE') {
      const loose = await store.expenseReceipts.create({ organizationId: p.organizationId, expenseId: null, filename: 'cn.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-12-05', uploadedByUserId: p.userId, requestId: null }, at(1));
      const ready = (await store.expenseReceipts.complete(p.organizationId, loose.id, at(1)))!;
      const suggestion: ReceiptSuggestion = { readerVersion: 't', documentKind: { value: kind, source: 'ocr', confidence: 0.95 }, documentNumber: { value: 'CN-9', source: 'ocr', confidence: 0.9 } };
      await store.expenseReceipts.setSuggested(p.organizationId, ready.id, ready.version, suggestion as never);
      return ready.id;
    }

    function creditInput(p: P, receiptId: string, over: Partial<CreateSupplierCreditInput> = {}): CreateSupplierCreditInput {
      return { organizationId: p.organizationId, vendorId: p.vendor.id, vendor: p.vendor.canonicalName, currency: 'ILS', amountMinor: 11700n, issueDate: '2026-12-05', reference: 'CN-9', referencedNumber: '12345', netMinor: 10000n, vatMinor: 1700n, createdByUserId: p.userId, receiptId, apply: null, ...over };
    }

    async function expense(store: LedgerStore, p: P, occurredOn = '2026-11-10') {
      return store.expenses.create({ organizationId: p.organizationId, occurredOn, amountMinor: 50000n, currency: 'ILS', title: 'Paper', vendor: p.vendor.canonicalName, vendorId: p.vendor.id, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: p.userId, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(1));
    }

    it('makes a credit from a To-review credit note and applies it to the bill in one write: the receipt is filed, the bill owes the net', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const b = await bill(store, p);
      const receiptId = await creditNote(store, p);
      const made = await store.supplierCredits.create(creditInput(p, receiptId, { apply: { target: { kind: 'bill', id: b.id }, amountMinor: 11700n } }), at(2), noAudit);
      if (made.kind !== 'created') throw new Error(made.kind);
      expect(made.view.credit).toMatchObject({ appliedMinor: 11700n, status: 'APPLIED', version: 2 });
      expect(made.view.receiptId).toBe(receiptId);
      expect(made.view.applications).toHaveLength(1);
      expect(await store.bills.getById(p.organizationId, b.id)).toMatchObject({ creditedMinor: 11700n, status: 'OPEN', version: 2 });
      expect(await store.expenseReceipts.getById(p.organizationId, receiptId)).toMatchObject({ filingStatus: 'FILED', expenseId: null, supplierCreditId: made.view.credit.id });
      expect((await store.supplierCredits.findByReceipt(p.organizationId, receiptId))?.credit.id).toBe(made.view.credit.id);
      expect((await store.supplierCredits.ofBill(p.organizationId, b.id)).map((x) => [x.application.amountMinor, x.receiptId])).toEqual([[11700n, receiptId]]);
    });

    it('MUT-1826: a credit note applied in part waits in To review with what is left; applying the rest files it; keeping files it too', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const small = await bill(store, p, { grossMinor: 5000n, reference: null });
      const rest = await bill(store, p, { grossMinor: 20000n, reference: null });
      const receiptId = await creditNote(store, p);
      const made = await store.supplierCredits.create(creditInput(p, receiptId, { apply: { target: { kind: 'bill', id: small.id }, amountMinor: 5000n } }), at(2), noAudit);
      if (made.kind !== 'created') throw new Error(made.kind);
      expect(made.view.credit).toMatchObject({ appliedMinor: 5000n, status: 'OPEN' });
      // Still To review, carrying its credit; the bill the first part went to is settled.
      expect(await store.expenseReceipts.getById(p.organizationId, receiptId)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null, supplierCreditId: made.view.credit.id });
      expect((await store.expenseReceipts.list(p.organizationId, { filingStatus: 'TO_REVIEW' }, { limit: 10, cursor: null })).items.map((r) => r.id)).toContain(receiptId);
      expect(await store.bills.getById(p.organizationId, small.id)).toMatchObject({ creditedMinor: 5000n, status: 'SETTLED' });
      // The second part goes through the credit's own application; the last of it files the note.
      const second = await store.supplierCredits.apply(p.organizationId, made.view.credit.id, made.view.credit.version, { kind: 'bill', id: rest.id }, 6700n, p.userId, at(3), noAudit);
      if (second.kind !== 'applied') throw new Error(second.kind);
      expect(second.view.credit).toMatchObject({ appliedMinor: 11700n, status: 'APPLIED' });
      expect(await store.expenseReceipts.getById(p.organizationId, receiptId)).toMatchObject({ filingStatus: 'FILED', supplierCreditId: made.view.credit.id });
      // The bill's outstanding stays the one computation: gross less paid less credited.
      expect(await store.bills.getById(p.organizationId, rest.id)).toMatchObject({ creditedMinor: 6700n, paidMinor: 0n, status: 'OPEN' });

      // Keep on a credit applied in part: the receipt leaves To review, the rest stays on the supplier; a second keep changes nothing.
      const other = await creditNote(store, p);
      const partial = await store.supplierCredits.create(creditInput(p, other, { apply: { target: { kind: 'bill', id: rest.id }, amountMinor: 1000n } }), at(4), noAudit);
      if (partial.kind !== 'created') throw new Error(partial.kind);
      expect(await store.expenseReceipts.getById(p.organizationId, other)).toMatchObject({ filingStatus: 'TO_REVIEW' });
      const kept = await store.supplierCredits.keep(p.organizationId, partial.view.credit.id, at(5), noAudit);
      expect(kept?.credit).toMatchObject({ appliedMinor: 1000n, status: 'OPEN' });
      expect(await store.expenseReceipts.getById(p.organizationId, other)).toMatchObject({ filingStatus: 'FILED', supplierCreditId: partial.view.credit.id });
      expect((await store.supplierCredits.keep(p.organizationId, partial.view.credit.id, at(6), noAudit))?.credit.version).toBe(kept?.credit.version);
      expect(await store.supplierCredits.keep(p.organizationId, '00000000-0000-4000-8000-000000000000', at(6), noAudit)).toBeNull();
      expect(await store.supplierCredits.leftForVendor(p.organizationId, p.vendor.id)).toEqual([{ currency: 'ILS', amountMinor: 10700n }]);
    });

    it('MUT-1826: kept with nothing applied files at once, and a credit note already on an expense stays filed through a partial apply', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const keptId = await creditNote(store, p);
      const kept = await store.supplierCredits.create(creditInput(p, keptId), at(2), noAudit);
      if (kept.kind !== 'created') throw new Error(kept.kind);
      expect(await store.expenseReceipts.getById(p.organizationId, keptId)).toMatchObject({ filingStatus: 'FILED' });
      const b = await bill(store, p);
      const onExpense = await creditNote(store, p);
      const e = await expense(store, p);
      expect((await store.expenseReceipts.refile({ organizationId: p.organizationId, receiptId: onExpense, expenseId: e.id, maxReceipts: 10 })).kind).toBe('refiled');
      const part = await store.supplierCredits.create(creditInput(p, onExpense, { apply: { target: { kind: 'bill', id: b.id }, amountMinor: 100n } }), at(3), noAudit);
      if (part.kind !== 'created') throw new Error(part.kind);
      expect(part.view.credit.status).toBe('OPEN');
      expect(await store.expenseReceipts.getById(p.organizationId, onExpense)).toMatchObject({ filingStatus: 'FILED', expenseId: e.id, supplierCreditId: part.view.credit.id });
    });

    it('a receipt makes at most one credit; only a READY credit note makes one', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const receiptId = await creditNote(store, p);
      const first = await store.supplierCredits.create(creditInput(p, receiptId), at(2), noAudit);
      if (first.kind !== 'created') throw new Error(first.kind);
      expect(await store.supplierCredits.create(creditInput(p, receiptId), at(3), noAudit)).toEqual({ kind: 'receipt_has_credit', creditId: first.view.credit.id });
      expect((await store.supplierCredits.create(creditInput(p, await creditNote(store, p, 'TAX_INVOICE')), at(3), noAudit)).kind).toBe('receipt_not_credit_note');
      expect((await store.supplierCredits.create(creditInput(p, '00000000-0000-4000-8000-000000000000'), at(3), noAudit)).kind).toBe('receipt_not_found');
    });

    it('kept open, then applied to a later bill; a refusal writes nothing', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const made = await store.supplierCredits.create(creditInput(p, await creditNote(store, p)), at(2), noAudit);
      if (made.kind !== 'created') throw new Error(made.kind);
      expect(made.view.credit.status).toBe('OPEN');
      expect(await store.supplierCredits.leftForVendor(p.organizationId, p.vendor.id)).toEqual([{ currency: 'ILS', amountMinor: 11700n }]);
      const later = await bill(store, p, { grossMinor: 5000n, reference: null, issueDate: '2026-12-10', dueDate: '2027-01-10' });
      const usd = await bill(store, p, { currency: 'USD' });
      const theirs = await bill(store, p, { vendorId: p.other.id, vendor: p.other.canonicalName });
      const id = made.view.credit.id;
      expect(await store.supplierCredits.apply(p.organizationId, id, 1, { kind: 'bill', id: later.id }, 5001n, p.userId, at(3), noAudit)).toEqual({ kind: 'refused', reason: 'AMOUNT_OVER_LEFT', leftMinor: 5000n });
      expect(await store.supplierCredits.apply(p.organizationId, id, 1, { kind: 'bill', id: usd.id }, 1n, p.userId, at(3), noAudit)).toMatchObject({ kind: 'refused', reason: 'CURRENCY_MISMATCH' });
      expect(await store.supplierCredits.apply(p.organizationId, id, 1, { kind: 'bill', id: theirs.id }, 1n, p.userId, at(3), noAudit)).toMatchObject({ kind: 'refused', reason: 'VENDOR_MISMATCH' });
      expect(await store.supplierCredits.apply(p.organizationId, id, 9, { kind: 'bill', id: later.id }, 1n, p.userId, at(3), noAudit)).toEqual({ kind: 'stale', version: 1 });
      const applied = await store.supplierCredits.apply(p.organizationId, id, 1, { kind: 'bill', id: later.id }, 5000n, p.userId, at(3), noAudit);
      if (applied.kind !== 'applied') throw new Error(applied.kind);
      expect(applied.view.credit).toMatchObject({ appliedMinor: 5000n, status: 'OPEN', version: 2 });
      expect(await store.bills.getById(p.organizationId, later.id)).toMatchObject({ creditedMinor: 5000n, status: 'SETTLED' });
      expect(await store.supplierCredits.leftForVendor(p.organizationId, p.vendor.id)).toEqual([{ currency: 'ILS', amountMinor: 6700n }]);
      // A settled bill, deleting it, and its money fields: all held by the credit.
      expect((await store.bills.softDelete(p.organizationId, later.id, at(4), [])).kind).toBe('has_credits');
      expect((await store.bills.update(p.organizationId, later.id, 2, { grossMinor: 9000n }, at(4), [])).kind).toBe('has_payments');
    });

    it('undo keeps the row, restores the bill (SETTLED → OPEN) and the credit; undoing twice changes nothing', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const b = await bill(store, p, { grossMinor: 11700n });
      const made = await store.supplierCredits.create(creditInput(p, await creditNote(store, p), { apply: { target: { kind: 'bill', id: b.id }, amountMinor: 11700n } }), at(2), noAudit);
      if (made.kind !== 'created') throw new Error(made.kind);
      expect(await store.bills.getById(p.organizationId, b.id)).toMatchObject({ status: 'SETTLED', creditedMinor: 11700n });
      const appId = made.view.applications[0]!.id;
      const undone = await store.supplierCredits.reverseApplication(p.organizationId, made.view.credit.id, appId, p.userId, at(3), noAudit);
      if (undone.kind !== 'reversed') throw new Error(undone.kind);
      expect(undone.application.reversedAt).toEqual(at(3));
      expect(undone.view.credit).toMatchObject({ appliedMinor: 0n, status: 'OPEN', version: 3 });
      expect(undone.view.applications).toHaveLength(1);
      expect(await store.bills.getById(p.organizationId, b.id)).toMatchObject({ status: 'OPEN', creditedMinor: 0n });
      expect(await store.supplierCredits.ofBill(p.organizationId, b.id)).toEqual([]);
      expect((await store.supplierCredits.reverseApplication(p.organizationId, made.view.credit.id, appId, p.userId, at(4), noAudit)).kind).toBe('already_reversed');
      expect(await store.supplierCredits.reverseApplication(p.organizationId, made.view.credit.id, '00000000-0000-4000-8000-000000000000', p.userId, at(4), noAudit)).toEqual({ kind: 'not_found' });
    });

    it('a payment after a credit pays only the net; paid + credited settle the bill', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const b = await bill(store, p);
      await store.supplierCredits.create(creditInput(p, await creditNote(store, p), { apply: { target: { kind: 'bill', id: b.id }, amountMinor: 17000n }, amountMinor: 17000n }), at(2), noAudit);
      const pay = (amountMinor: bigint) => store.bills.recordPayment({ organizationId: p.organizationId, currency: 'ILS', amountMinor, paidOn: '2026-12-06', method: 'BANK', reference: null, notes: null, allocations: [{ billId: b.id, amountMinor }], vendorId: null, createdByUserId: p.userId, requestId: null, clientRequestKey: null }, at(3), noAudit);
      expect(await pay(117000n)).toMatchObject({ kind: 'refused', error: { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', outstandingMinor: 100000n } });
      expect((await pay(100000n)).kind).toBe('recorded');
      expect(await store.bills.getById(p.organizationId, b.id)).toMatchObject({ status: 'SETTLED', paidMinor: 100000n, creditedMinor: 17000n });
    });

    it('expenses: capped at the amount less credits on it; dated in a closed month refused; spend reads it on the credit\'s date', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const e = await expense(store, p);
      const a = await store.supplierCredits.create(creditInput(p, await creditNote(store, p), { amountMinor: 30000n, apply: { target: { kind: 'expense', id: e.id }, amountMinor: 30000n } }), at(2), noAudit);
      if (a.kind !== 'created') throw new Error(a.kind);
      const b = await store.supplierCredits.create(creditInput(p, await creditNote(store, p), { amountMinor: 30000n }), at(2), noAudit);
      if (b.kind !== 'created') throw new Error(b.kind);
      expect(await store.supplierCredits.apply(p.organizationId, b.view.credit.id, 1, { kind: 'expense', id: e.id }, 25000n, p.userId, at(3), noAudit)).toEqual({ kind: 'refused', reason: 'AMOUNT_OVER_LEFT', leftMinor: 20000n });
      expect((await store.supplierCredits.ofExpense(p.organizationId, e.id)).map((x) => x.application.amountMinor)).toEqual([30000n]);
      expect(await store.supplierCredits.expenseCreditsBetween(p.organizationId, '2026-12-01', '2026-12-31')).toMatchObject([{ expenseId: e.id, currency: 'ILS', amountMinor: 30000n, appliedOn: '2026-12-05', vendorId: p.vendor.id }]);
      expect(await store.supplierCredits.expenseCreditsBetween(p.organizationId, '2026-11-01', '2026-11-30')).toEqual([]);
      const candidates = await store.supplierCredits.candidates(p.organizationId, { currency: 'ILS', vendorId: p.vendor.id, vendor: null, from: '2026-06-01', to: '2026-12-05' });
      expect(candidates.expenses.map((x) => [x.expense.id, x.creditedMinor])).toEqual([[e.id, 30000n]]);
      expect(await store.organizations.closeMonth(p.organizationId, '2026-12', null, at(4), { actorId: p.userId, requestId: null })).toMatchObject({ kind: 'closed' });
      await expect(store.supplierCredits.apply(p.organizationId, b.view.credit.id, 1, { kind: 'expense', id: e.id }, 1000n, p.userId, at(5), noAudit)).rejects.toThrow(/closed|PERIOD/i);
      await expect(store.supplierCredits.reverseApplication(p.organizationId, a.view.credit.id, a.view.applications[0]!.id, p.userId, at(5), noAudit)).rejects.toThrow(/closed|PERIOD/i);
    });

    it('two applications at once can never overshoot the credit', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const b1 = await bill(store, p);
      const b2 = await bill(store, p);
      const made = await store.supplierCredits.create(creditInput(p, await creditNote(store, p)), at(2), noAudit);
      if (made.kind !== 'created') throw new Error(made.kind);
      const results = await Promise.all([b1, b2].map((b) => store.supplierCredits.apply(p.organizationId, made.view.credit.id, null, { kind: 'bill', id: b.id }, 8000n, p.userId, at(3), noAudit)));
      expect(results.map((r) => r.kind).sort()).toEqual(['applied', 'refused']);
      expect((await store.supplierCredits.getById(p.organizationId, made.view.credit.id))!.credit.appliedMinor).toBe(8000n);
    });

    it('lists newest first, by vendor and status, with a keyset cursor', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const c1 = await store.supplierCredits.create(creditInput(p, await creditNote(store, p), { issueDate: '2026-12-01' }), at(2), noAudit);
      const c2 = await store.supplierCredits.create(creditInput(p, await creditNote(store, p), { issueDate: '2026-12-03' }), at(2), noAudit);
      if (c1.kind !== 'created' || c2.kind !== 'created') throw new Error('not created');
      const first = await store.supplierCredits.list(p.organizationId, { vendorId: p.vendor.id, status: 'OPEN' }, { limit: 1, cursor: null });
      expect(first.items.map((v) => v.credit.id)).toEqual([c2.view.credit.id]);
      const second = await store.supplierCredits.list(p.organizationId, { vendorId: p.vendor.id, status: 'OPEN' }, { limit: 1, cursor: first.nextCursor });
      expect(second.items.map((v) => v.credit.id)).toEqual([c1.view.credit.id]);
      expect(second.nextCursor).toBeNull();
      expect((await store.supplierCredits.list(p.organizationId, { status: 'APPLIED' }, { limit: 10, cursor: null })).items).toEqual([]);
    });
  });
}
