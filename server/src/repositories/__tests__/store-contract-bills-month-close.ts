import { describe, expect, it } from 'vitest';
import { PeriodClosed } from '../../close/period.js';
import type { AuditEventInput, CreateBillInput, LedgerStore, RecordBillPaymentInput } from '../ports.js';

/**
 * MUT-800 (firm-books §9.2, D2; TD-392): the month close covers bills. A bill create, change (old and new issue date),
 * delete, payment (its paid-on date) and reversal (the payment's own date) dated in a closed month throws PeriodClosed
 * and writes nothing; the same writes in an open month go through. Run against the memory store and Postgres.
 */
export function describeLedgerStoreBillsMonthCloseContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore bills month close contract (MUT-800)`, () => {
    const unique = () => Math.random().toString(36).slice(2, 10);
    const at = (ms: number) => new Date(Date.UTC(2026, 10, 20, 10, 0, 0, ms));
    const noAudit = () => [] as AuditEventInput[];

    async function world(store: LedgerStore) {
      const firm = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const { user } = await store.users.create({ email: `b-${unique()}@firm.ps`, displayName: 'Sami', passwordHash: 'x', locale: 'en', organizationId: firm.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
      await store.organizations.setFirm(firm.id, { enabled: true, ownerUserIds: [user.id] }, at(0), { actorId: null, requestId: null });
      const vendor = (await store.vendors.resolve({ organizationId: firm.id, name: `Supplier ${unique()}` }, at(0)))!;
      const bill = (issueDate: string, over: Partial<CreateBillInput> = {}): CreateBillInput => ({
        organizationId: firm.id, vendorId: vendor.id, vendor: vendor.canonicalName, currency: 'ILS', grossMinor: 117000n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1700,
        netMinor: 100000n, vatMinor: 17000n, issueDate, dueDate: '2026-12-31', title: 'Office rent', reference: null, notes: null, categoryId: null, createdByUserId: user.id, receiptId: null, ...over,
      });
      const pay = (billId: string, paidOn: string, amountMinor = 50000n): RecordBillPaymentInput => ({
        organizationId: firm.id, currency: 'ILS', amountMinor, paidOn, method: 'BANK', reference: null, notes: null, allocations: [{ billId, amountMinor }], vendorId: null, createdByUserId: user.id, requestId: null, clientRequestKey: null,
      });
      const make = async (issueDate: string) => {
        const r = await store.bills.create(bill(issueDate), at(1), noAudit);
        if (r.kind !== 'created') throw new Error(`bill not created: ${r.kind}`);
        return r.bill;
      };
      const audit = { actorId: user.id, requestId: null };
      return { firm, user, bill, pay, make, audit };
    }

    it('refuses every bill write dated in a closed month and writes nothing', async () => {
      const store = await makeStore();
      const w = await world(store);
      const paidSep = await w.make('2026-09-10');
      const unpaidSep = await w.make('2026-09-12');
      const nov = await w.make('2026-11-03');
      const sepPayment = await store.bills.recordPayment(w.pay(paidSep.id, '2026-09-25'), at(2), noAudit);
      if (sepPayment.kind !== 'recorded') throw new Error('payment not recorded');
      const novPayment = await store.bills.recordPayment(w.pay(nov.id, '2026-11-05'), at(3), noAudit);
      if (novPayment.kind !== 'recorded') throw new Error('payment not recorded');
      expect(await store.organizations.closeMonth(w.firm.id, '2026-09', null, at(4), w.audit)).toMatchObject({ kind: 'closed' });
      const countBills = async () => (await store.bills.list(w.firm.id, {}, { limit: 50, cursor: null })).items.length;
      const before = await countBills();

      // Create: the issue date.
      await expect(store.bills.create(w.bill('2026-09-30'), at(5), noAudit)).rejects.toBeInstanceOf(PeriodClosed);
      await expect(store.bills.create(w.bill('2026-08-01'), at(5), noAudit)).rejects.toMatchObject({ month: '2026-08', closedThrough: '2026-09' });
      expect(await countBills()).toBe(before);

      // Update: the old date closed, or the new one.
      await expect(store.bills.update(w.firm.id, unpaidSep.id, unpaidSep.version, { title: 'x' }, at(5), [])).rejects.toBeInstanceOf(PeriodClosed);
      await expect(store.bills.update(w.firm.id, nov.id, (await store.bills.getById(w.firm.id, nov.id))!.version, { issueDate: '2026-09-29' }, at(5), [])).rejects.toBeInstanceOf(PeriodClosed);

      // Delete.
      await expect(store.bills.softDelete(w.firm.id, unpaidSep.id, at(5), [])).rejects.toBeInstanceOf(PeriodClosed);
      expect((await store.bills.getById(w.firm.id, unpaidSep.id))?.deletedAt).toBeNull();

      // Payment: the paid-on date, on an open bill or one dated in the closed month.
      const novNow = (await store.bills.getById(w.firm.id, nov.id))!;
      await expect(store.bills.recordPayment(w.pay(nov.id, '2026-09-30', 1000n), at(5), noAudit)).rejects.toBeInstanceOf(PeriodClosed);
      await expect(store.bills.recordPayment(w.pay(unpaidSep.id, '2026-09-30', 1000n), at(5), noAudit)).rejects.toBeInstanceOf(PeriodClosed);
      expect((await store.bills.getById(w.firm.id, nov.id))?.paidMinor).toBe(novNow.paidMinor);
      expect((await store.bills.getById(w.firm.id, unpaidSep.id))?.paidMinor).toBe(0n);
      expect((await store.bills.listPayments(w.firm.id, {}, { limit: 50, cursor: null })).items).toHaveLength(2);

      // Reversal: the payment's own date, until the month is reopened (D2).
      await expect(store.bills.reversePayment(w.firm.id, sepPayment.view.payment.id, 'wrong', at(5), noAudit)).rejects.toBeInstanceOf(PeriodClosed);
      expect((await store.bills.getPayment(w.firm.id, sepPayment.view.payment.id))?.payment.status).toBe('POSTED');
      expect((await store.bills.getById(w.firm.id, paidSep.id))?.paidMinor).toBe(50000n);
      expect((await store.expenses.getById(w.firm.id, sepPayment.view.allocations[0]!.expenseId!))?.deletedAt).toBeNull();

      // Open months are untouched by the close.
      expect((await store.bills.create(w.bill('2026-10-01'), at(6), noAudit)).kind).toBe('created');
      expect((await store.bills.update(w.firm.id, nov.id, novNow.version, { title: 'Rent (Nov)' }, at(6), [])).kind).toBe('updated');
      expect((await store.bills.recordPayment(w.pay(nov.id, '2026-11-06', 1000n), at(6), noAudit)).kind).toBe('recorded');
      expect((await store.bills.reversePayment(w.firm.id, novPayment.view.payment.id, 'wrong', at(6), noAudit)).kind).toBe('reversed');

      // Reopened: the reversal goes through, and the delete.
      expect(await store.organizations.reopenMonth(w.firm.id, '2026-09', 'Wrong date', at(7), w.audit)).toMatchObject({ kind: 'reopened' });
      expect((await store.bills.reversePayment(w.firm.id, sepPayment.view.payment.id, 'wrong', at(8), noAudit)).kind).toBe('reversed');
      expect((await store.bills.softDelete(w.firm.id, unpaidSep.id, at(8), [])).kind).toBe('deleted');
    });

    it('answers a repeated reversal and an already deleted bill as before, closed month or not', async () => {
      const store = await makeStore();
      const w = await world(store);
      const bill = await w.make('2026-09-10');
      const paid = await store.bills.recordPayment(w.pay(bill.id, '2026-09-25'), at(2), noAudit);
      if (paid.kind !== 'recorded') throw new Error('payment not recorded');
      expect((await store.bills.reversePayment(w.firm.id, paid.view.payment.id, 'wrong', at(3), noAudit)).kind).toBe('reversed');
      const gone = await w.make('2026-09-11');
      expect((await store.bills.softDelete(w.firm.id, gone.id, at(3), [])).kind).toBe('deleted');
      await store.organizations.closeMonth(w.firm.id, '2026-09', null, at(4), w.audit);
      expect((await store.bills.reversePayment(w.firm.id, paid.view.payment.id, 'again', at(5), noAudit)).kind).toBe('already_reversed');
      expect(await store.bills.softDelete(w.firm.id, gone.id, at(5), [])).toMatchObject({ kind: 'deleted', changed: false });
    });

    it('locks nothing on a profile without a close', async () => {
      const store = await makeStore();
      const w = await world(store);
      const plain = await store.organizations.create({ name: 'Plain', slug: `plain-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const vendor = (await store.vendors.resolve({ organizationId: plain.id, name: `Supplier ${unique()}` }, at(0)))!;
      const r = await store.bills.create({ ...w.bill('2020-01-01'), organizationId: plain.id, vendorId: vendor.id, vendor: vendor.canonicalName }, at(1), noAudit);
      expect(r.kind).toBe('created');
    });
  });
}
