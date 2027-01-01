import { describe, expect, it } from 'vitest';
import type { AuditEventInput, CreateBillInput, LedgerStore, RecordBillPaymentInput } from '../ports.js';

/**
 * MUT-308 storage contract (ADR-360): bills, their payments and allocations, the expenses a payment posts, the
 * receipt a bill files, and reversal. Run against the memory store and Postgres, so both refuse and post alike.
 */
export function describeLedgerStoreBillContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore bill contract`, () => {
    const unique = () => Math.random().toString(36).slice(2, 10);
    const at = (minute: number) => new Date(Date.UTC(2026, 10, 29, 9, minute, 0));
    const noAudit = () => [] as AuditEventInput[];

    async function profile(store: LedgerStore) {
      const { user, personalOrganization } = await store.users.create({
        email: `bills-${unique()}@firm-${unique()}.ps`,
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

    function billInput(p: { organizationId: string; userId: string; vendor: { id: string; canonicalName: string } }, over: Partial<CreateBillInput> = {}): CreateBillInput {
      return {
        organizationId: p.organizationId,
        vendorId: p.vendor.id,
        vendor: p.vendor.canonicalName,
        currency: 'ILS',
        grossMinor: 117000n,
        vatTreatment: 'STANDARD_RATED',
        vatRateBasisPoints: 1700,
        netMinor: 100000n,
        vatMinor: 17000n,
        issueDate: '2026-11-01',
        dueDate: '2026-12-01',
        title: 'Office rent',
        reference: 'INV-7',
        notes: null,
        categoryId: null,
        createdByUserId: p.userId,
        receiptId: null,
        ...over,
      };
    }

    function payInput(p: { organizationId: string; userId: string }, over: Partial<RecordBillPaymentInput>): RecordBillPaymentInput {
      return { organizationId: p.organizationId, currency: 'ILS', amountMinor: 0n, paidOn: '2026-11-20', method: 'BANK', reference: null, notes: null, allocations: null, vendorId: null, createdByUserId: p.userId, requestId: null, clientRequestKey: null, ...over };
    }

    async function created(store: LedgerStore, input: CreateBillInput) {
      const result = await store.bills.create(input, at(1), noAudit);
      if (result.kind !== 'created') throw new Error(`bill not created: ${result.kind}`);
      return result.bill;
    }

    it('MUT-1623 G2: parts cut one plan into one payment per cheque, in order, a bill across two; VAT shares still add up', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const a = await created(store, billInput(p, { grossMinor: 30000n, netMinor: 30000n, vatMinor: 0n, vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, issueDate: '2026-10-01' }));
      const b = await created(store, billInput(p));
      const cheque = (number: string) => ({ number, bankCode: '10', branch: '912', account: '55210098', maturityOn: '2026-12-15', drawerName: null, payeeName: null, imageFileId: null, readId: null, handedOn: '2026-11-20', recordedOn: '2026-11-20', bundleId: null });
      const parts = [
        { amountMinor: 20000n, cheque: cheque('1') },
        { amountMinor: 70000n, cheque: cheque('2') },
        { amountMinor: 57000n, cheque: cheque('3') },
      ];
      const result = await store.bills.recordPayment(payInput(p, { method: 'CHEQUE', amountMinor: 147000n, allocations: [{ billId: a.id, amountMinor: 30000n }, { billId: b.id, amountMinor: 117000n }], parts, clientRequestKey: `k-${unique()}` }), at(2), noAudit);
      if (result.kind !== 'recorded') throw new Error(result.kind);
      expect(result.views.map((v) => v.payment.amountMinor)).toEqual([20000n, 70000n, 57000n]);
      expect(result.view.payment.id).toBe(result.views[0]!.payment.id);
      expect(result.views.map((v) => v.allocations.map((x) => [x.billId, x.amountMinor]))).toEqual([[[a.id, 20000n]], [[a.id, 10000n], [b.id, 60000n]], [[b.id, 57000n]]]);
      expect(result.views.map((v) => v.payment.clientRequestKey === null)).toEqual([false, true, true]);
      expect(await store.bills.getById(p.organizationId, a.id)).toMatchObject({ status: 'SETTLED', paidMinor: 30000n });
      expect(await store.bills.getById(p.organizationId, b.id)).toMatchObject({ status: 'SETTLED', paidMinor: 117000n });
      const onB = result.views.flatMap((v) => v.allocations).filter((x) => x.billId === b.id);
      expect(onB.reduce((sum, x) => sum + x.vatMinor!, 0n)).toBe(17000n);
      const cheques = await store.cheques.forBillPayments(p.organizationId, result.views.map((v) => v.payment.id));
      expect(result.views.map((v) => [cheques.get(v.payment.id)?.number, cheques.get(v.payment.id)?.amountMinor])).toEqual([['1', 20000n], ['2', 70000n], ['3', 57000n]]);
    });

    it('MUT-1623 G2: a refused plan writes no part', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const a = await created(store, billInput(p));
      const cheque = { number: '1', bankCode: '10', branch: '912', account: '55210098', maturityOn: '2026-12-15', drawerName: null, payeeName: null, imageFileId: null, readId: null, handedOn: '2026-11-20', recordedOn: '2026-11-20', bundleId: null };
      const result = await store.bills.recordPayment(payInput(p, { method: 'CHEQUE', amountMinor: 200000n, allocations: [{ billId: a.id, amountMinor: 200000n }], parts: [{ amountMinor: 100000n, cheque }, { amountMinor: 100000n, cheque }] }), at(2), noAudit);
      expect(result.kind).toBe('refused');
      expect((await store.bills.listPayments(p.organizationId, {}, { limit: 10, cursor: null })).items).toHaveLength(0);
      expect((await store.cheques.list(p.organizationId, {}, { limit: 10, cursor: null })).items).toHaveLength(0);
    });

    it('creates a bill OPEN, nothing paid, version 1, and reads it back', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bill = await created(store, billInput(p));
      expect(bill).toMatchObject({ status: 'OPEN', paidMinor: 0n, grossMinor: 117000n, vatMinor: 17000n, version: 1, deletedAt: null });
      expect(await store.bills.getById(p.organizationId, bill.id)).toEqual(bill);
      expect(await store.bills.getById(crypto.randomUUID(), bill.id)).toBeNull();
    });

    it('a payment in two parts: PARTIAL then SETTLED, one posted expense per part, VAT shares add up exactly (AC1, D9)', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bill = await created(store, billInput(p));
      const first = await store.bills.recordPayment(payInput(p, { amountMinor: 50000n, allocations: [{ billId: bill.id, amountMinor: 50000n }] }), at(2), noAudit);
      expect(first.kind).toBe('recorded');
      if (first.kind !== 'recorded') return;
      expect(first.view.payment).toMatchObject({ number: 'BILLPAY-2026-0001', status: 'POSTED', amountMinor: 50000n, allocatedMinor: 50000n });
      expect(await store.bills.getById(p.organizationId, bill.id)).toMatchObject({ status: 'OPEN', paidMinor: 50000n, version: 2 });

      const second = await store.bills.recordPayment(payInput(p, { amountMinor: 67000n, paidOn: '2026-11-25', allocations: [{ billId: bill.id, amountMinor: 67000n }] }), at(3), noAudit);
      if (second.kind !== 'recorded') throw new Error(second.kind);
      expect(second.view.payment.number).toBe('BILLPAY-2026-0002');
      expect(await store.bills.getById(p.organizationId, bill.id)).toMatchObject({ status: 'SETTLED', paidMinor: 117000n });

      const shares = [first.view.allocations[0]!, second.view.allocations[0]!];
      expect(shares[0]!.vatMinor! + shares[1]!.vatMinor!).toBe(17000n);
      const expenses = await Promise.all(shares.map((a) => store.expenses.getById(p.organizationId, a.expenseId!)));
      expect(expenses[0]).toMatchObject({ occurredOn: '2026-11-20', amountMinor: 50000n, currency: 'ILS', vendorId: p.vendor.id, vendor: p.vendor.canonicalName, title: 'Office rent', vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1700, vatMinor: shares[0]!.vatMinor, netMinor: 50000n - shares[0]!.vatMinor!, billPaymentId: first.view.payment.id, billId: bill.id });
      expect(expenses[1]).toMatchObject({ occurredOn: '2026-11-25', amountMinor: 67000n, billPaymentId: second.view.payment.id, billId: bill.id });
    });

    it('spend is the posted expenses only: the bill itself adds nothing to expense totals (AC3)', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bill = await created(store, billInput(p));
      expect(await store.expenses.totalsByCurrency(p.organizationId, {})).toEqual([]);
      await store.bills.recordPayment(payInput(p, { amountMinor: 50000n, allocations: [{ billId: bill.id, amountMinor: 50000n }] }), at(2), noAudit);
      expect(await store.expenses.totalsByCurrency(p.organizationId, {})).toEqual([{ currency: 'ILS', totalMinor: 50000n, count: 1 }]);
    });

    it('a reversal reopens the bill, soft-deletes its posted expense and keeps the allocation as history', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bill = await created(store, billInput(p));
      await store.bills.recordPayment(payInput(p, { amountMinor: 50000n, allocations: [{ billId: bill.id, amountMinor: 50000n }] }), at(2), noAudit);
      const settling = await store.bills.recordPayment(payInput(p, { amountMinor: 67000n, allocations: [{ billId: bill.id, amountMinor: 67000n }] }), at(3), noAudit);
      if (settling.kind !== 'recorded') throw new Error(settling.kind);
      const reversed = await store.bills.reversePayment(p.organizationId, settling.view.payment.id, 'Wrong account', at(4), noAudit);
      expect(reversed.kind).toBe('reversed');
      if (reversed.kind !== 'reversed') return;
      expect(reversed.view.payment).toMatchObject({ status: 'REVERSED', reversalReason: 'Wrong account', reversedAt: at(4), allocatedMinor: 0n, version: 2 });
      expect(reversed.view.allocations).toHaveLength(1);
      expect(await store.bills.getById(p.organizationId, bill.id)).toMatchObject({ status: 'OPEN', paidMinor: 50000n });
      expect(await store.expenses.getById(p.organizationId, settling.view.allocations[0]!.expenseId!)).toBeNull();
      expect(await store.expenses.totalsByCurrency(p.organizationId, {})).toEqual([{ currency: 'ILS', totalMinor: 50000n, count: 1 }]);
      // Again: already reversed, nothing changes.
      expect((await store.bills.reversePayment(p.organizationId, settling.view.payment.id, 'again', at(5), noAudit)).kind).toBe('already_reversed');
      expect((await store.bills.reversePayment(p.organizationId, crypto.randomUUID(), 'x', at(5), noAudit)).kind).toBe('not_found');
      // Paid again after the reversal, the VAT still lands exactly.
      const again = await store.bills.recordPayment(payInput(p, { amountMinor: 67000n, allocations: [{ billId: bill.id, amountMinor: 67000n }] }), at(6), noAudit);
      if (again.kind !== 'recorded') throw new Error(again.kind);
      const allocations = await store.bills.allocationsOfBill(p.organizationId, bill.id);
      const live = allocations.filter((a) => a.payment.status === 'POSTED');
      expect(live.reduce((s, a) => s + (a.allocation.vatMinor ?? 0n), 0n)).toBe(17000n);
      expect(allocations).toHaveLength(3);
    });

    it('refuses inside the transaction: over the outstanding, not fully allocated, another vendor', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bill = await created(store, billInput(p));
      const otherBill = await created(store, billInput({ ...p, vendor: p.other }));
      const over = await store.bills.recordPayment(payInput(p, { amountMinor: 120000n, allocations: [{ billId: bill.id, amountMinor: 120000n }] }), at(2), noAudit);
      expect(over).toEqual({ kind: 'refused', error: { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', billId: bill.id, outstandingMinor: 117000n, excessMinor: 3000n } });
      const partial = await store.bills.recordPayment(payInput(p, { amountMinor: 2000n, allocations: [{ billId: bill.id, amountMinor: 1000n }] }), at(2), noAudit);
      expect(partial).toMatchObject({ kind: 'refused', error: { reason: 'PAYMENT_NOT_FULLY_ALLOCATED' } });
      const mixed = await store.bills.recordPayment(payInput(p, { amountMinor: 2000n, allocations: [{ billId: bill.id, amountMinor: 1000n }, { billId: otherBill.id, amountMinor: 1000n }] }), at(2), noAudit);
      expect(mixed).toMatchObject({ kind: 'refused', error: { reason: 'BILL_VENDOR_MISMATCH' } });
      // Nothing was written by a refusal: no number used, nothing paid.
      expect(await store.bills.getById(p.organizationId, bill.id)).toMatchObject({ paidMinor: 0n, version: 1 });
      const ok = await store.bills.recordPayment(payInput(p, { amountMinor: 1000n, allocations: [{ billId: bill.id, amountMinor: 1000n }] }), at(3), noAudit);
      expect(ok.kind === 'recorded' && ok.view.payment.number).toBe('BILLPAY-2026-0001');
    });

    it('vendorId pays oldest due first across that vendor\'s open bills', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const late = await created(store, billInput(p, { grossMinor: 1000n, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, dueDate: '2026-12-20' }));
      const early = await created(store, billInput(p, { grossMinor: 1000n, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, dueDate: '2026-11-10' }));
      const result = await store.bills.recordPayment(payInput(p, { amountMinor: 1500n, vendorId: p.vendor.id }), at(2), noAudit);
      if (result.kind !== 'recorded') throw new Error(result.kind);
      expect(result.view.allocations.map((a) => [a.billId, a.amountMinor, a.vatMinor])).toEqual([
        [early.id, 1000n, null],
        [late.id, 500n, null],
      ]);
      const posted = await store.expenses.getById(p.organizationId, result.view.allocations[0]!.expenseId!);
      expect(posted).toMatchObject({ vatTreatment: null, vatMinor: null, netMinor: null });
    });

    it('a retry with the same client request key finds the first payment', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bill = await created(store, billInput(p));
      const key = `k-${unique()}`.padEnd(64, '0');
      const first = await store.bills.recordPayment(payInput(p, { amountMinor: 1000n, allocations: [{ billId: bill.id, amountMinor: 1000n }], clientRequestKey: key }), at(2), noAudit);
      if (first.kind !== 'recorded') throw new Error(first.kind);
      expect((await store.bills.findPaymentByClientRequestKey(p.organizationId, key))?.payment.id).toBe(first.view.payment.id);
      expect(await store.bills.findPaymentByClientRequestKey(p.organizationId, 'x'.repeat(64))).toBeNull();
      // MUT-2824: by its first half, whatever the details in the second.
      expect((await store.bills.findPaymentByClientRequestKey(p.organizationId, { prefix: key.slice(0, 32) }))?.payment.id).toBe(first.view.payment.id);
      expect(await store.bills.findPaymentByClientRequestKey(p.organizationId, { prefix: 'x'.repeat(32) })).toBeNull();
    });

    it('lists bills soonest due first with a cursor, and filters', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const c = await created(store, billInput(p, { dueDate: '2026-12-30' }));
      const a = await created(store, billInput(p, { dueDate: '2026-11-05' }));
      const b = await created(store, billInput(p, { dueDate: '2026-11-20', currency: 'USD' }));
      const first = await store.bills.list(p.organizationId, {}, { limit: 2, cursor: null });
      expect(first.items.map((x) => x.id)).toEqual([a.id, b.id]);
      const rest = await store.bills.list(p.organizationId, {}, { limit: 2, cursor: first.nextCursor });
      expect(rest.items.map((x) => x.id)).toEqual([c.id]);
      expect(rest.nextCursor).toBeNull();
      expect((await store.bills.list(p.organizationId, { currency: 'USD' }, { limit: 10, cursor: null })).items.map((x) => x.id)).toEqual([b.id]);
      expect((await store.bills.list(p.organizationId, { dueOnOrBefore: '2026-11-20' }, { limit: 10, cursor: null })).items.map((x) => x.id)).toEqual([a.id, b.id]);
      expect((await store.bills.list(p.organizationId, { overdueAsOf: '2026-11-21' }, { limit: 10, cursor: null })).items.map((x) => x.id)).toEqual([a.id, b.id]);
      await store.bills.recordPayment(payInput(p, { amountMinor: 117000n, allocations: [{ billId: a.id, amountMinor: 117000n }] }), at(2), noAudit);
      expect((await store.bills.list(p.organizationId, { status: 'OPEN' }, { limit: 10, cursor: null })).items.map((x) => x.id)).toEqual([b.id, c.id]);
      expect((await store.bills.list(p.organizationId, { overdueAsOf: '2026-11-21' }, { limit: 10, cursor: null })).items.map((x) => x.id)).toEqual([b.id]);
      expect((await store.bills.openBills(p.organizationId)).map((x) => x.id).sort()).toEqual([b.id, c.id].sort());
    });

    it('money fields are locked once something is paid; the rest stays editable; a stale version changes nothing', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bill = await created(store, billInput(p));
      const stale = await store.bills.update(p.organizationId, bill.id, 9, { title: 'x' }, at(2), []);
      expect(stale.kind).toBe('stale');
      const edited = await store.bills.update(p.organizationId, bill.id, 1, { grossMinor: 2340n, netMinor: 2000n, vatMinor: 340n, dueDate: '2026-12-15' }, at(2), []);
      expect(edited).toMatchObject({ kind: 'updated', bill: { grossMinor: 2340n, dueDate: '2026-12-15', version: 2 } });
      await store.bills.recordPayment(payInput(p, { amountMinor: 1000n, allocations: [{ billId: bill.id, amountMinor: 1000n }] }), at(3), noAudit);
      const locked = await store.bills.update(p.organizationId, bill.id, 3, { grossMinor: 5000n }, at(4), []);
      expect(locked.kind).toBe('has_payments');
      const free = await store.bills.update(p.organizationId, bill.id, 3, { title: 'Rent, November', dueDate: '2026-12-31', categoryId: null }, at(4), []);
      expect(free).toMatchObject({ kind: 'updated', bill: { title: 'Rent, November', dueDate: '2026-12-31', version: 4 } });
      expect((await store.bills.update(p.organizationId, crypto.randomUUID(), 1, { title: 'x' }, at(4), [])).kind).toBe('not_found');
    });

    it('a bill with live payments is not deleted; once its payments are reversed it is, twice is a no-op', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bill = await created(store, billInput(p));
      const paid = await store.bills.recordPayment(payInput(p, { amountMinor: 1000n, allocations: [{ billId: bill.id, amountMinor: 1000n }] }), at(2), noAudit);
      if (paid.kind !== 'recorded') throw new Error(paid.kind);
      expect((await store.bills.softDelete(p.organizationId, bill.id, at(3), [])).kind).toBe('has_payments');
      await store.bills.reversePayment(p.organizationId, paid.view.payment.id, 'mistake', at(4), noAudit);
      expect(await store.bills.softDelete(p.organizationId, bill.id, at(5), [])).toMatchObject({ kind: 'deleted', changed: true });
      expect(await store.bills.softDelete(p.organizationId, bill.id, at(6), [])).toMatchObject({ kind: 'deleted', changed: false });
      expect(await store.bills.getById(p.organizationId, bill.id)).toBeNull();
      expect((await store.bills.softDelete(p.organizationId, crypto.randomUUID(), at(6), [])).kind).toBe('not_found');
    });

    it('files a READY To-review receipt to the bill; a filed one is refused; deleting the bill frees it (D8)', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const receipt = await store.expenseReceipts.create({ organizationId: p.organizationId, expenseId: null, filename: 'bill.pdf', mimeType: 'application/pdf', sizeBytes: 1000, receivedOn: '2026-11-01', uploadedByUserId: p.userId, requestId: null }, at(1));
      const pending = await store.bills.create(billInput(p, { receiptId: receipt.id }), at(1), noAudit);
      expect(pending.kind).toBe('receipt_not_ready');
      await store.expenseReceipts.complete(p.organizationId, receipt.id, at(1));
      const bill = await created(store, billInput(p, { receiptId: receipt.id }));
      expect(await store.expenseReceipts.getById(p.organizationId, receipt.id)).toMatchObject({ filingStatus: 'FILED', billId: bill.id, expenseId: null });
      expect((await store.bills.receipts(p.organizationId, bill.id)).map((r) => r.id)).toEqual([receipt.id]);
      expect((await store.bills.create(billInput(p, { receiptId: receipt.id }), at(2), noAudit)).kind).toBe('receipt_already_filed');
      expect((await store.bills.create(billInput(p, { receiptId: crypto.randomUUID() }), at(2), noAudit)).kind).toBe('receipt_not_found');
      await store.bills.softDelete(p.organizationId, bill.id, at(3), []);
      expect(await store.expenseReceipts.getById(p.organizationId, receipt.id)).toMatchObject({ filingStatus: 'TO_REVIEW', billId: null, expenseId: null });
    });

    it('MUT-2069: a bill payment\'s expense reads its bill\'s READY receipts (billKindsOfExpenses) and lists under withDocument', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const receipt = await store.expenseReceipts.create({ organizationId: p.organizationId, expenseId: null, filename: 'ti.pdf', mimeType: 'application/pdf', sizeBytes: 1000, receivedOn: '2026-11-01', uploadedByUserId: p.userId, requestId: null }, at(1));
      await store.expenseReceipts.complete(p.organizationId, receipt.id, at(1));
      const bill = await created(store, billInput(p, { receiptId: receipt.id }));
      const bare = await created(store, billInput(p));
      const result = await store.bills.recordPayment(payInput(p, { amountMinor: 234000n, allocations: [{ billId: bill.id, amountMinor: 117000n }, { billId: bare.id, amountMinor: 117000n }] }), at(2), noAudit);
      if (result.kind !== 'recorded') throw new Error(result.kind);
      const expenseOf = (billId: string) => result.view.allocations.find((a) => a.billId === billId)!.expenseId!;
      const [documented, undocumented] = [expenseOf(bill.id), expenseOf(bare.id)];
      expect(await store.expenseReceipts.billKindsOfExpenses(p.organizationId, [documented, undocumented])).toEqual([{ expenseId: documented, id: receipt.id, kind: null }]);
      expect(await store.expenseReceipts.billKindsOfExpenses(p.organizationId, [])).toEqual([]);
      const listed = await store.expenses.list(p.organizationId, { withDocument: true }, { limit: 50, cursor: null });
      expect(listed.items.map((e) => e.id)).toEqual([documented]);
      expect((await store.expenses.list(p.organizationId, { withReceipt: true }, { limit: 50, cursor: null })).items).toEqual([]);
      expect((await store.expenses.totalsByCurrency(p.organizationId, { withDocument: true })).reduce((n, t) => n + t.count, 0)).toBe(1);
    });

    it('a vendor with a bill is never removed as unused', async () => {
      const store = await makeStore();
      const p = await profile(store);
      await created(store, billInput(p));
      expect(await store.vendors.removeIfUnused(p.organizationId, p.vendor.id)).toBe(false);
    });

    it('lists payments newest paid first, by bill and by status', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bill = await created(store, billInput(p));
      const one = await store.bills.recordPayment(payInput(p, { amountMinor: 1000n, paidOn: '2026-11-10', allocations: [{ billId: bill.id, amountMinor: 1000n }] }), at(2), noAudit);
      const two = await store.bills.recordPayment(payInput(p, { amountMinor: 1000n, paidOn: '2026-11-12', allocations: [{ billId: bill.id, amountMinor: 1000n }] }), at(3), noAudit);
      if (one.kind !== 'recorded' || two.kind !== 'recorded') throw new Error('not recorded');
      await store.bills.reversePayment(p.organizationId, one.view.payment.id, 'dup', at(4), noAudit);
      const all = await store.bills.listPayments(p.organizationId, { billId: bill.id }, { limit: 1, cursor: null });
      expect(all.items.map((v) => v.payment.id)).toEqual([two.view.payment.id]);
      const next = await store.bills.listPayments(p.organizationId, { billId: bill.id }, { limit: 1, cursor: all.nextCursor });
      expect(next.items.map((v) => v.payment.id)).toEqual([one.view.payment.id]);
      expect((await store.bills.listPayments(p.organizationId, { status: 'POSTED' }, { limit: 10, cursor: null })).items.map((v) => v.payment.id)).toEqual([two.view.payment.id]);
      expect((await store.bills.getPayment(p.organizationId, two.view.payment.id))?.allocations).toHaveLength(1);
    });

    it('overdueCounts counts live OPEN bills due before each profile\'s day, every window answered (MUT-1197)', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const empty = await profile(store);
      await created(store, billInput(p, { issueDate: '2026-09-01', dueDate: '2026-11-01' }));
      await created(store, billInput(p, { issueDate: '2026-09-01', dueDate: '2026-11-30' }));
      await created(store, billInput(p, { issueDate: '2026-09-01', dueDate: '2026-12-01' }));
      const paid = await created(store, billInput(p, { issueDate: '2026-09-01', dueDate: '2026-10-15' }));
      const deleted = await created(store, billInput(p, { issueDate: '2026-09-01', dueDate: '2026-10-20' }));
      await store.bills.recordPayment(payInput(p, { amountMinor: 117000n, allocations: [{ billId: paid.id, amountMinor: 117000n }] }), at(2), noAudit);
      await store.bills.softDelete(p.organizationId, deleted.id, at(3), []);
      const result = await store.bills.overdueCounts([
        { organizationId: p.organizationId, asOf: '2026-12-01' },
        { organizationId: empty.organizationId, asOf: '2026-12-01' },
      ]);
      expect(result.get(p.organizationId)).toBe(2);
      expect(result.get(empty.organizationId)).toBe(0);
      expect((await store.bills.overdueCounts([{ organizationId: p.organizationId, asOf: '2026-11-01' }])).get(p.organizationId)).toBe(0);
      expect((await store.bills.overdueCounts([])).size).toBe(0);
    });

    it('writes the audit rows a write hands it, in the same transaction', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const action = `bill.created.${unique()}`;
      const result = await store.bills.create(billInput(p), at(1), (bill) => [{ organizationId: p.organizationId, actorType: 'USER', actorId: p.userId, action, entityType: 'bill', entityId: bill.id, requestId: null }]);
      expect(result.kind).toBe('created');
      const events = await store.audit.listByOrganization(p.organizationId, 50);
      expect(events.some((e) => e.action === action)).toBe(true);
    });
  });
}
