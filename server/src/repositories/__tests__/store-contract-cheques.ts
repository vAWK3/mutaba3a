import { describe, expect, it } from 'vitest';
import { InsufficientCapacity, StateConflict, UniqueViolation } from '../memory.js';
import { CHEQUE_BOUNCED, type CreateExpenseInput, type CreatePaymentInput, type LedgerStore, type NewCheque } from '../ports.js';

/**
 * MUT-1443 storage contract (epic MUT-1401, ADR-493): a cheque is written with its payment in one write, one per
 * payment; the list is by maturity with a keyset cursor and the to-clear filter; a bounce reverses the payment, reopens
 * what it paid and raises an Owed for the rest, all or nothing; its undo restores them; a bundle is one write. Run
 * against the memory store and Postgres, so both write and refuse alike.
 */
export function describeLedgerStoreChequeContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore cheques contract (MUT-1443)`, () => {
    const unique = () => Math.random().toString(36).slice(2, 10);
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 8, 9, minute, 0));
    const cheque = (over: Partial<NewCheque> = {}): NewCheque => ({
      number: '000123', bankCode: '12', branch: '600', account: '987654321', maturityOn: '2027-01-15', drawerName: null, payeeName: null, imageFileId: null, readId: null,
      handedOn: '2026-12-08', recordedOn: '2026-12-08', bundleId: null, ...over,
    });

    async function profile(store: LedgerStore) {
      const { user, personalOrganization } = await store.users.create({
        email: `cheque-${unique()}@shop-${unique()}.ps`,
        displayName: 'Owner',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
        locale: 'ar',
        personal: { name: `Shop ${unique()}`, slug: `shop-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        at: at(0),
      });
      const customer = await store.customers.create({ organizationId: personalOrganization.id, name: 'Haddad', email: null, phone: null, notes: null }, at(0));
      return { organizationId: personalOrganization.id, userId: user.id, customerId: customer.id };
    }

    const payment = (p: { organizationId: string; userId: string; customerId: string }, over: Partial<CreatePaymentInput> = {}): CreatePaymentInput => ({
      organizationId: p.organizationId, customerId: p.customerId, projectId: null, currency: 'ILS', amountMinor: 10_000n, receivedOn: '2026-12-08', method: 'CHEQUE', reference: null, receiptNumber: null,
      notes: null, replacesPaymentId: null, requestId: null, createdByUserId: p.userId, origin: 'CAPTURE', captureSource: null, allocations: [], ...over,
    });

    async function owed(store: LedgerStore, p: { organizationId: string; userId: string; customerId: string }, grossMinor: bigint, postingDate = '2026-11-01') {
      return store.receivables.createAdjustment(
        { organizationId: p.organizationId, customerId: p.customerId, projectId: null, currency: 'ILS', netMinor: grossMinor, vatMinor: 0n, grossMinor, vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: null, dueDate: postingDate, postingDate, postedAt: at(0), createdByUserId: p.userId, requestId: null },
        at(0),
      );
    }

    const bounceOwed = (p: { userId: string; customerId: string }) => ({ customerId: p.customerId, projectId: null, postingDate: '2026-12-08', dueDate: '2026-12-08', postedAt: at(5), createdByUserId: p.userId, requestId: null });

    it('MUT-1483: an emailed cheque waits in chequeIntakes: one per document, pending newest first, resolved once', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const base = { organizationId: p.organizationId, receiptId: null, inboundEmailId: null, classifiedAs: 'CHEQUE_RECEIVED' as const, fields: { number: { value: '000123', confidence: 0.95 } }, directionScore: 0.1, paymentAccountId: null, customerId: p.customerId, receivableId: null, imageFileId: null, readId: crypto.randomUUID(), receivedOn: '2026-12-12' };
      const receiptId = crypto.randomUUID();
      const first = await store.chequeIntakes.create({ ...base, receiptId }, at(1));
      expect(first).toMatchObject({ created: true, record: { status: 'PENDING', version: 1, fields: { number: { value: '000123' } } } });
      const repeat = await store.chequeIntakes.create({ ...base, receiptId }, at(2));
      expect(repeat).toMatchObject({ created: false, record: { id: first.record.id } });
      const second = await store.chequeIntakes.create({ ...base, classifiedAs: 'UNSORTED' }, at(3));
      expect((await store.chequeIntakes.listPending(p.organizationId, {}, 10)).map((r) => r.id)).toEqual([second.record.id, first.record.id]);
      expect((await store.chequeIntakes.listPending(p.organizationId, { classifiedAs: ['UNSORTED'] }, 10)).map((r) => r.id)).toEqual([second.record.id]);
      expect(await store.chequeIntakes.getById(crypto.randomUUID(), first.record.id)).toBeNull();

      const stale = await store.chequeIntakes.resolve(p.organizationId, first.record.id, 7, { status: 'DISMISSED' }, at(4));
      expect(stale.kind).toBe('stale');
      const moved = await store.chequeIntakes.resolve(p.organizationId, second.record.id, 1, { classifiedAs: 'CHEQUE_ISSUED' }, at(4));
      expect(moved).toMatchObject({ kind: 'updated', record: { classifiedAs: 'CHEQUE_ISSUED', status: 'PENDING', version: 2 } });
      const done = await store.chequeIntakes.resolve(p.organizationId, first.record.id, 1, { status: 'CONFIRMED', chequeId: null }, at(5));
      expect(done).toMatchObject({ kind: 'updated', record: { status: 'CONFIRMED', version: 2, resolvedAt: at(5) } });
      // Resolved: it never resolves twice, at any version.
      expect((await store.chequeIntakes.resolve(p.organizationId, first.record.id, 2, { status: 'DISMISSED' }, at(6))).kind).toBe('stale');
      expect((await store.chequeIntakes.resolve(p.organizationId, crypto.randomUUID(), 1, { status: 'DISMISSED' }, at(6))).kind).toBe('not_found');
      expect((await store.chequeIntakes.listPending(p.organizationId, {}, 10)).map((r) => r.id)).toEqual([second.record.id]);
    });

    it('MUT-1623 G3: a list row names the client and opens the payment', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const { payment: paid } = await store.payments.create(payment(p, { cheque: cheque() }), at(1));
      const [row] = (await store.cheques.list(p.organizationId, { toClear: true }, { limit: 10, cursor: null })).items;
      expect(row).toMatchObject({ paymentId: paid.id, counterparty: { kind: 'CUSTOMER', id: p.customerId, name: 'Haddad' }, opens: { kind: 'PAYMENT', id: paid.id } });
    });

    it('MUT-1623 G7: the same bank, branch and number, across payments', async () => {
      const store = await makeStore();
      const p = await profile(store);
      await store.payments.create(payment(p, { cheque: cheque() }), at(1));
      await store.payments.create(payment(p, { cheque: cheque({ number: '000124' }) }), at(2));
      const same = await store.cheques.list(p.organizationId, { same: { bankCode: '12', branch: '600', number: '000123' } }, { limit: 10, cursor: null });
      expect(same.items.map((c) => c.number)).toEqual(['000123']);
      expect((await store.cheques.list(p.organizationId, { same: { bankCode: '12', branch: '601', number: '000123' } }, { limit: 10, cursor: null })).items).toEqual([]);
    });

    it('MUT-1623 G6: attach on the payment’s version; a stale one writes nothing', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const { payment: bare } = await store.payments.create(payment(p), at(1));
      expect(await store.cheques.attach(p.organizationId, { paymentId: bare.id }, cheque(), p.userId, at(2), bare.version + 1)).toEqual({ kind: 'stale', currentVersion: bare.version });
      expect((await store.cheques.forPayments(p.organizationId, [bare.id])).size).toBe(0);
      expect(await store.cheques.attach(p.organizationId, { paymentId: bare.id }, cheque(), p.userId, at(2), bare.version)).toMatchObject({ kind: 'created' });
    });

    it('writes the cheque with its payment: amount, currency and maker from it; one per payment', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const { payment: paid } = await store.payments.create(payment(p, { cheque: cheque() }), at(1));
      const found = (await store.cheques.forPayments(p.organizationId, [paid.id])).get(paid.id)!;
      expect(found).toMatchObject({ direction: 'RECEIVED', paymentId: paid.id, billPaymentId: null, expenseId: null, amountMinor: 10_000n, currency: 'ILS', state: 'IN_HAND', previousState: null, stateOn: '2026-12-08', handedOn: '2026-12-08', createdByUserId: p.userId, version: 1 });
      expect(await store.cheques.attach(p.organizationId, { paymentId: paid.id }, cheque(), p.userId, at(2))).toMatchObject({ kind: 'exists' });
      const other = await profile(store);
      expect(await store.cheques.getById(other.organizationId, found.id)).toBeNull();
    });

    it('attach: a CHEQUE payment saved bare takes one; another method or a reversed payment does not', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const { payment: bare } = await store.payments.create(payment(p), at(1));
      const attached = await store.cheques.attach(p.organizationId, { paymentId: bare.id }, cheque(), p.userId, at(2));
      expect(attached).toMatchObject({ kind: 'created', record: { paymentId: bare.id, amountMinor: 10_000n } });
      const { payment: cash } = await store.payments.create(payment(p, { method: 'CASH' }), at(3));
      expect(await store.cheques.attach(p.organizationId, { paymentId: cash.id }, cheque(), p.userId, at(4))).toEqual({ kind: 'not_cheque' });
      const { payment: gone } = await store.payments.create(payment(p), at(5));
      await store.payments.reverse(p.organizationId, gone.id, 'x', at(6));
      expect(await store.cheques.attach(p.organizationId, { paymentId: gone.id }, cheque(), p.userId, at(7))).toEqual({ kind: 'not_found' });
    });

    it('MUT-2409: an expense and its cheque are one write; a cheque that fails to insert leaves no expense', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const expense = (over: Partial<CreateExpenseInput> = {}): CreateExpenseInput => ({
        organizationId: p.organizationId, occurredOn: '2026-12-08', amountMinor: 9_000n, currency: 'ILS', title: null, vendor: 'Nablus Paper', categoryId: null, customerId: null, projectId: null, notes: null,
        vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: p.userId, paidWith: 'CHEQUE', ...over,
      });
      const live = async () => (await store.expenses.list(p.organizationId, {}, { limit: 10, cursor: null })).items.map((e) => e.id);
      const saved = await store.expenses.create(expense(), at(1), { cheque: cheque() });
      expect((await store.cheques.forExpenses(p.organizationId, [saved.id])).get(saved.id)).toMatchObject({ direction: 'ISSUED', expenseId: saved.id, paymentId: null, billPaymentId: null, amountMinor: 9_000n, currency: 'ILS', state: 'ISSUED', stateOn: '2026-12-08', createdByUserId: p.userId, version: 1 });
      // The cheques' own CHECK refuses the row after the expense was inserted.
      await expect(store.expenses.create(expense(), at(2), { cheque: cheque({ number: '12ab' }) })).rejects.toThrow();
      await expect(store.expenses.create(expense({ paidWith: 'CASH' }), at(3), { cheque: cheque() })).rejects.toThrow();
      expect(await live()).toEqual([saved.id]);
      expect((await store.cheques.list(p.organizationId, {}, { limit: 10, cursor: null })).items).toHaveLength(1);
    });

    it('MUT-2057: a bounce keeps the return and the fee; the fee link is set while BOUNCED; the undo clears all of it', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const { payment: paid } = await store.payments.create(payment(p, { cheque: cheque() }), at(1));
      const c = (await store.cheques.forPayments(p.organizationId, [paid.id])).get(paid.id)!;
      expect(await store.cheques.setFeeExpense(p.organizationId, c.id, '00000000-0000-4000-8000-000000000001')).toBeNull();
      const bounced = await store.cheques.bounce(p.organizationId, c.id, 1, '2026-12-08', at(5), bounceOwed(p), { returnedOn: '2026-12-07', reasonCode: '2', reasonNote: null, fee: { amountMinor: 2_850n, currency: 'ILS' } });
      if (bounced.kind !== 'bounced') throw new Error(bounced.kind);
      expect(bounced.record).toMatchObject({ returnedOn: '2026-12-07', returnReasonCode: '2', returnReasonNote: null, bankFeeMinor: 2_850n, bankFeeCurrency: 'ILS', feeExpenseId: null, version: 2 });
      const linked = await store.cheques.setFeeExpense(p.organizationId, c.id, '00000000-0000-4000-8000-000000000001');
      expect(linked).toMatchObject({ feeExpenseId: '00000000-0000-4000-8000-000000000001', version: 2 });
      const undone = await store.cheques.undoBounce(p.organizationId, c.id, 2, '2026-12-08', at(6));
      if (undone.kind !== 'restored') throw new Error(undone.kind);
      expect(undone.record).toMatchObject({ state: 'IN_HAND', returnedOn: null, returnReasonCode: null, returnReasonNote: null, bankFeeMinor: null, bankFeeCurrency: null, feeExpenseId: null });
    });

    it('lists by maturity with a cursor; to clear, maturityBefore and the client filter', async () => {
      const store = await makeStore();
      const p = await profile(store);
      for (const [i, maturityOn] of ['2027-03-01', '2026-12-20', '2027-01-15'].entries()) await store.payments.create(payment(p, { cheque: cheque({ maturityOn }) }), at(i + 1));
      const first = await store.cheques.list(p.organizationId, {}, { limit: 2, cursor: null });
      expect(first.items.map((c) => c.maturityOn)).toEqual(['2026-12-20', '2027-01-15']);
      const rest = await store.cheques.list(p.organizationId, {}, { limit: 2, cursor: first.nextCursor });
      expect(rest.items.map((c) => c.maturityOn)).toEqual(['2027-03-01']);
      expect(rest.nextCursor).toBeNull();
      const [soon] = first.items;
      await store.cheques.setState(p.organizationId, soon!.id, 1, ['IN_HAND'], 'CLEARED', '2026-12-08', at(9));
      expect((await store.cheques.list(p.organizationId, { toClear: true }, { limit: 10, cursor: null })).items).toHaveLength(2);
      expect((await store.cheques.list(p.organizationId, { maturityBefore: '2027-01-31' }, { limit: 10, cursor: null })).items).toHaveLength(2);
      expect((await store.cheques.list(p.organizationId, { customerId: p.customerId, direction: 'RECEIVED' }, { limit: 10, cursor: null })).items).toHaveLength(3);
    });

    it('setState is conditional on the version and the state it starts from', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const { payment: paid } = await store.payments.create(payment(p, { cheque: cheque() }), at(1));
      const c = (await store.cheques.forPayments(p.organizationId, [paid.id])).get(paid.id)!;
      expect(await store.cheques.setState(p.organizationId, c.id, 1, ['DEPOSITED'], 'CLEARED', '2026-12-08', at(2))).toMatchObject({ kind: 'stale' });
      expect(await store.cheques.setState(p.organizationId, c.id, 1, ['IN_HAND'], 'DEPOSITED', '2026-12-08', at(2))).toMatchObject({ kind: 'updated', record: { state: 'DEPOSITED', version: 2 } });
      expect(await store.cheques.setState(p.organizationId, c.id, 1, ['DEPOSITED'], 'CLEARED', '2026-12-08', at(3))).toMatchObject({ kind: 'stale' });
    });

    it('MUT-1825: a clear remembers the state it came from; the typed bank name is stored and patched', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const { payment: paid } = await store.payments.create(payment(p, { cheque: cheque({ bankCode: '93', bankName: 'Bank of Palestine' }) }), at(1));
      const c = (await store.cheques.forPayments(p.organizationId, [paid.id])).get(paid.id)!;
      expect(c.bankName).toBe('Bank of Palestine');
      const cleared = await store.cheques.setState(p.organizationId, c.id, 1, ['IN_HAND'], 'CLEARED', '2026-12-08', at(2));
      expect(cleared).toMatchObject({ kind: 'updated', record: { state: 'CLEARED', previousState: 'IN_HAND' } });
      const back = await store.cheques.setState(p.organizationId, c.id, 2, ['CLEARED'], 'IN_HAND', '2026-12-09', at(3));
      expect(back).toMatchObject({ kind: 'updated', record: { state: 'IN_HAND', previousState: null } });
      expect(await store.cheques.update(p.organizationId, c.id, 3, { bankName: null }, at(4))).toMatchObject({ kind: 'updated', record: { bankName: null } });
    });

    it('bounce reverses the payment, reopens what it paid and raises an Owed for the rest; undo restores all', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const o = await owed(store, p, 6_000n);
      const { payment: paid } = await store.payments.create(payment(p, { allocations: [{ receivableId: o.id, amountMinor: 6_000n }], cheque: cheque() }), at(1));
      const c = (await store.cheques.forPayments(p.organizationId, [paid.id])).get(paid.id)!;
      const bounced = await store.cheques.bounce(p.organizationId, c.id, 1, '2026-12-08', at(5), bounceOwed(p));
      if (bounced.kind !== 'bounced') throw new Error(bounced.kind);
      expect(bounced.payment).toMatchObject({ status: 'REVERSED', reversalReasonCode: CHEQUE_BOUNCED, allocatedMinor: 0n });
      expect(bounced.reopenedIds).toEqual([o.id]);
      expect(bounced.owed).toMatchObject({ grossMinor: 4_000n, customerId: p.customerId, bouncedChequeId: c.id, origin: 'ADJUSTMENT' });
      expect(bounced.record).toMatchObject({ state: 'BOUNCED', previousState: 'IN_HAND', version: 2 });
      expect(await store.receivables.getById(p.organizationId, o.id)).toMatchObject({ paidMinor: 0n, status: 'OPEN' });
      // MUT-2836: what it had paid, and the day it was returned.
      const history = [{ paymentId: paid.id, receivableId: o.id, amountMinor: 6_000n, createdAt: at(1), releasedAt: null, byCreditNote: false, bouncedOn: '2026-12-08' }];
      for (const filter of [{ paymentIds: [paid.id] }, { receivableIds: [o.id] }, { bounced: { from: '2026-12-08', to: '2026-12-08' } }]) expect(await store.payments.allocationHistory(p.organizationId, filter)).toEqual(history);
      expect(await store.payments.allocationHistory(p.organizationId, { bounced: { from: '2026-12-09', to: '2026-12-31' } })).toEqual([]);
      expect(await store.payments.allocationHistory(p.organizationId, {})).toEqual([]);

      const undone = await store.cheques.undoBounce(p.organizationId, c.id, 2, '2026-12-08', at(6));
      if (undone.kind !== 'restored') throw new Error(undone.kind);
      expect(undone.payment).toMatchObject({ status: 'POSTED', reversalReasonCode: null, allocatedMinor: 6_000n });
      expect(undone.record).toMatchObject({ state: 'IN_HAND', previousState: null });
      expect(undone.removedOwedId).toBe(bounced.owed!.id);
      expect(await store.payments.allocationHistory(p.organizationId, { paymentIds: [paid.id] })).toEqual([{ ...history[0], bouncedOn: null }]);
      expect(await store.receivables.getById(p.organizationId, o.id)).toMatchObject({ paidMinor: 6_000n, status: 'SETTLED' });
    });

    it('undo refuses when the reopened Owed was paid otherwise meanwhile, and writes nothing', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const o = await owed(store, p, 10_000n);
      const { payment: paid } = await store.payments.create(payment(p, { allocations: [{ receivableId: o.id, amountMinor: 10_000n }], cheque: cheque() }), at(1));
      const c = (await store.cheques.forPayments(p.organizationId, [paid.id])).get(paid.id)!;
      await store.cheques.bounce(p.organizationId, c.id, 1, '2026-12-08', at(2), bounceOwed(p));
      await store.payments.create(payment(p, { method: 'CASH', allocations: [{ receivableId: o.id, amountMinor: 10_000n }] }), at(3));
      await expect(store.cheques.undoBounce(p.organizationId, c.id, 2, '2026-12-08', at(4))).rejects.toBeInstanceOf(InsufficientCapacity);
      expect(await store.cheques.getById(p.organizationId, c.id)).toMatchObject({ state: 'BOUNCED', version: 2 });
      expect(await store.payments.getById(p.organizationId, paid.id)).toMatchObject({ status: 'REVERSED' });
    });

    it('bounce of a payment already reversed is a state conflict, and changes nothing', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const { payment: paid } = await store.payments.create(payment(p, { cheque: cheque() }), at(1));
      const c = (await store.cheques.forPayments(p.organizationId, [paid.id])).get(paid.id)!;
      await store.payments.reverse(p.organizationId, paid.id, 'mistake', at(2));
      await expect(store.cheques.bounce(p.organizationId, c.id, 1, '2026-12-08', at(3), bounceOwed(p))).rejects.toBeInstanceOf(StateConflict);
      expect(await store.cheques.getById(p.organizationId, c.id)).toMatchObject({ state: 'IN_HAND', version: 1 });
    });

    it('a bundle is one write: a refused payment records none', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const o = await owed(store, p, 5_000n);
      const bundleId = '00000000-0000-4000-8000-000000000001';
      await expect(
        store.payments.createMany(
          [payment(p, { allocations: [{ receivableId: o.id, amountMinor: 5_000n }], cheque: cheque({ bundleId }) }), payment(p, { allocations: [{ receivableId: o.id, amountMinor: 1n }], cheque: cheque({ bundleId }) })],
          at(1),
        ),
      ).rejects.toBeInstanceOf(InsufficientCapacity);
      expect((await store.cheques.list(p.organizationId, { bundleId }, { limit: 10, cursor: null })).items).toHaveLength(0);
      const made = await store.payments.createMany([payment(p, { cheque: cheque({ bundleId }) }), payment(p, { cheque: cheque({ bundleId, maturityOn: '2027-02-15' }) })], at(2));
      expect(made).toHaveLength(2);
      expect((await store.cheques.list(p.organizationId, { bundleId }, { limit: 10, cursor: null })).items).toHaveLength(2);
    });

    it('two cheques on one payment are refused (unique owner)', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const { payment: paid } = await store.payments.create(payment(p, { cheque: cheque() }), at(1));
      // attach answers `exists`; the raw insert path refuses by the unique index.
      expect((await store.cheques.attach(p.organizationId, { paymentId: paid.id }, cheque(), null, at(2))).kind).toBe('exists');
      void UniqueViolation;
    });

    it('counts cheques in hand by maturity day for the deposit reminder', async () => {
      const store = await makeStore();
      const p = await profile(store);
      for (const [i, maturityOn] of ['2026-12-01', '2026-12-20', '2026-12-20', '2027-03-01'].entries()) await store.payments.create(payment(p, { cheque: cheque({ maturityOn }) }), at(i + 1));
      expect(await store.cheques.toDepositByDay(p.organizationId, '2026-12-08', '2027-02-06')).toEqual([{ on: '2026-12-08', count: 1 }, { on: '2026-12-20', count: 2 }]);
    });
  });
}
