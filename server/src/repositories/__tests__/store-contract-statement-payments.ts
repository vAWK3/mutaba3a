import { describe, expect, it } from 'vitest';
import type { StatementReading, StatementTransaction } from '../../bank-statements/types.js';
import type { CreatePaymentInput, LedgerStore, Organization, StatementChoiceChange, StatementConfirmEntry } from '../ports.js';

/**
 * MUT-2558 storage contract: the recorded payments a statement's money in may be, one Confirm's link to a payment (one
 * row per payment, whoever asks), and what other confirmed statements brought. Memory and Postgres must agree.
 */
export function describeLedgerStoreStatementPaymentsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => crypto.randomUUID().replaceAll('-', '');
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 3, 10, 0, 0, ms));
  const hash = (c: string) => c.repeat(64);
  const counts = { addedExpense: 0, addedIncome: 0, linked: 1, skipped: 0, duplicates: 0 };
  const tx = (rowKey: string, date: string, amountMinor: string): StatementTransaction => ({ page: 1, rowKey, date, description: rowKey, category: null, amountMinor, currency: 'ILS', original: null, installment: null, balanceMinor: null });
  const reading = (transactions: StatementTransaction[], over: Partial<StatementReading> = {}): StatementReading => ({ kind: 'bank', accountTail: '1234', statementDate: '2026-11-30', currency: 'ILS', transactions, unreadable: [], undecided: [], checks: [], ...over });

  const org = (store: LedgerStore, label: string): Promise<Organization> => store.organizations.create({ name: label, slug: `${label.toLowerCase()}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });

  async function setup() {
    const store = await makeStore();
    const a = await org(store, 'A');
    const b = await org(store, 'B');
    const { user } = await store.users.create({ email: `nour-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const customer = await store.customers.create({ organizationId: a.id, name: 'Acme', email: null, phone: null, notes: null, vatTreatment: 'EXEMPT' }, at(1));
    const input = (over: Partial<CreatePaymentInput> = {}): CreatePaymentInput => ({ organizationId: a.id, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 50_000n, receivedOn: '2026-11-10', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: user.id, origin: 'CAPTURE', captureSource: null, allocations: [], ...over });
    const pay = async (over: Partial<CreatePaymentInput> = {}) => (await store.payments.create(input(over), at(5))).payment;
    const statement = async (result = reading([tx('r1', '2026-11-10', '50000')]), o = a, choices: StatementChoiceChange[] = []) => {
      const id = crypto.randomUUID();
      const made = await store.bankStatementReads.create({ id, organizationId: o.id, uploadedByUserId: user.id, storageKey: `k/${id}`, fileSha256: unique().padEnd(64, '0'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: new Date(Date.UTC(2026, 11, 10)), at: at(2) });
      if (made.kind !== 'created') throw new Error(made.kind);
      await store.bankStatementReads.finish(id, made.record.version, { status: 'DONE', result, pagesDone: 1, pagesTotal: 1 }, at(3));
      if (choices.length > 0) await store.bankStatementReads.saveChoices(o.id, id, (await store.bankStatementReads.get(o.id, id))!.version, choices, user.id, at(4));
      return (await store.bankStatementReads.get(o.id, id))!;
    };
    const confirm = (read: Awaited<ReturnType<typeof statement>>, entries: StatementConfirmEntry[]) =>
      store.bankStatementReads.confirm({ organizationId: read.organizationId, readId: read.id, expectedVersion: read.version, confirmId: crypto.randomUUID(), statementMonth: '2026-11', requestKey: null, userId: user.id, at: at(10), entries, counts, audit: () => [] });
    return { store, a, b, user, customer, input, pay, statement, confirm };
  }
  const link = (key: string, paymentId: string, over: Partial<Extract<StatementConfirmEntry, { kind: 'linkPayment' }>> = {}): StatementConfirmEntry => ({ kind: 'linkPayment', rowKeySha256: hash(key), paymentId, receivedMinor: 50_000n, currency: 'ILS', ...over });
  const range = { receivedFrom: '2026-11-03', receivedTo: '2026-11-17', chequeFrom: '2026-10-31', chequeTo: '2026-11-13', limit: 10 } as const;

  describe(`${name} LedgerStore statement payments contract (MUT-2558)`, () => {
    it('lists the POSTED payments of the days, both ends in, newest first, with the client; never another profile’s, a reversed one, or past the limit', async () => {
      const { store, a, b, user, customer, pay } = await setup();
      await pay({ receivedOn: '2026-11-02' });
      const first = await pay({ receivedOn: '2026-11-03' });
      const last = await pay({ receivedOn: '2026-11-17', customerId: null });
      await pay({ receivedOn: '2026-11-18' });
      await pay({ organizationId: b.id, customerId: null });
      const gone = await pay();
      await store.payments.undoCapture(a.id, gone.id, user.id, at(6));
      const found = await store.payments.listNotOnStatement(a.id, range);
      expect(found.map((f) => [f.payment.id, f.customerName, f.cheque])).toEqual([[last.id, null, null], [first.id, customer.name, null]]);
      expect((await store.payments.listNotOnStatement(a.id, { ...range, limit: 1 })).map((f) => f.payment.id)).toEqual([last.id]);
    });

    it('lists a cheque by its own dates, with its state', async () => {
      const { store, a, pay } = await setup();
      const cheque = (maturityOn: string, handedOn = '2026-09-01') => ({ number: String(Math.floor(Math.random() * 1e8)), bankCode: '12', branch: '600', account: '987654', maturityOn, drawerName: null, payeeName: null, imageFileId: null, readId: null, handedOn, recordedOn: handedOn, bundleId: null });
      const due = await pay({ method: 'CHEQUE', receivedOn: '2026-09-01', cheque: cheque('2026-11-08') });
      await pay({ method: 'CHEQUE', receivedOn: '2026-09-01', cheque: cheque('2026-12-08') });
      expect(await store.payments.listNotOnStatement(a.id, range)).toMatchObject([{ payment: { id: due.id }, cheque: { maturityOn: '2026-11-08', handedOn: '2026-09-01' } }]);
    });

    it('a link marks the payment and changes nothing else; it leaves the list, and Undo puts it back', async () => {
      const { store, a, b, pay, statement, confirm } = await setup();
      const paid = await pay();
      const read = await statement();
      const done = await confirm(read, [link('a', paid.id)]);
      if (done.kind !== 'confirmed') throw new Error(done.kind);
      expect(done.made).toMatchObject({ expenseIds: [], paymentIds: [], linkedPaymentIds: [paid.id], profileOf: { [paid.id]: a.id } });
      const before = { ...(await store.payments.getById(a.id, paid.id))! };
      expect(before).toMatchObject({ version: paid.version, amountMinor: 50_000n, receivedOn: '2026-11-10', status: 'POSTED', statementLinkConfirmId: done.confirm.id });
      expect(await store.payments.listNotOnStatement(a.id, range)).toEqual([]);
      expect(await store.bankStatementReads.confirmPayments([a.id], done.confirm.id)).toEqual([{ rowKeySha256: hash('a'), linked: true, paymentId: paid.id, receivedOn: '2026-11-10', customerName: 'Acme', reversed: false }]);
      expect(await store.bankStatementReads.confirmPayments([b.id], done.confirm.id)).toEqual([]);
      const undone = await store.bankStatementReads.undoConfirm({ organizationId: a.id, readId: read.id, at: at(20), audit: () => [] });
      expect(undone).toMatchObject({ kind: 'undone', made: { linkedPaymentIds: [paid.id], paymentIds: [] } });
      expect((await store.payments.getById(a.id, paid.id))!).toMatchObject({ status: 'POSTED', version: paid.version, statementLinkConfirmId: null });
      expect(await store.payments.listNotOnStatement(a.id, range)).toHaveLength(1);
    });

    it('refuses, writing nothing, a payment of another amount, currency or profile, a reversed one, and one payment for two rows', async () => {
      const { store, a, b, user, pay, statement, confirm } = await setup();
      const paid = await pay();
      const theirs = await pay({ organizationId: b.id, customerId: null });
      const gone = await pay();
      await store.payments.undoCapture(a.id, gone.id, user.id, at(6));
      const read = await statement();
      for (const entries of [[link('a', paid.id, { receivedMinor: 49_999n })], [link('a', paid.id, { currency: 'USD' })], [link('a', theirs.id)], [link('a', gone.id)], [link('a', paid.id), link('b', paid.id)]]) {
        expect((await confirm(read, entries)).kind).toBe('link_gone');
        expect((await store.payments.getById(a.id, paid.id))!.statementLinkConfirmId ?? null).toBeNull();
      }
      expect((await store.bankStatementReads.get(a.id, read.id))!.status).toBe('DONE');
    });

    it('is matched on what reached the bank: the amount less what was withheld', async () => {
      const { store, a, pay, statement, confirm } = await setup();
      const paid = await pay({ withheldMinor: 2_500n, withholdingRateBp: 500 });
      expect((await store.payments.listNotOnStatement(a.id, range))[0]!.payment.withheldMinor).toBe(2_500n);
      const read = await statement();
      expect((await confirm(read, [link('a', paid.id)])).kind).toBe('link_gone');
      expect((await confirm(read, [link('a', paid.id, { receivedMinor: 47_500n })])).kind).toBe('confirmed');
    });

    it('two statements confirmed at once: one gets the payment, the other is refused', async () => {
      const { pay, statement, confirm } = await setup();
      const paid = await pay();
      const reads = [await statement(), await statement()];
      expect((await Promise.all(reads.map((r) => confirm(r, [link('a', paid.id)])))).map((r) => r.kind).sort()).toEqual(['confirmed', 'link_gone']);
    });

    it('a corrected payment keeps its row, whether linked or recorded by the statement; a reversed one says so', async () => {
      const { store, a, user, input, pay, statement, confirm } = await setup();
      const paid = await pay();
      const done = await confirm(await statement(), [link('a', paid.id), { kind: 'income', rowKeySha256: hash('b'), income: { customerId: null, projectId: null, currency: 'ILS', amountMinor: 700n, receivedOn: '2026-11-05', method: 'BANK', notes: null, requestId: null } }]);
      if (done.kind !== 'confirmed') throw new Error(done.kind);
      const fix = async (id: string, receivedOn: string) => {
        const current = (await store.payments.getById(a.id, id))!;
        return (await store.payments.correct(a.id, id, { expectedVersion: current.version, reason: 'date', reasonCode: 'WRONG_DATE', replacement: input({ amountMinor: current.amountMinor, customerId: current.customerId, receivedOn }) }, at(12)))!.payment;
      };
      const moved = await fix(paid.id, '2026-11-11');
      const added = await fix(done.made.paymentIds[0]!, '2026-11-06');
      expect(moved.statementLinkConfirmId).toBe(done.confirm.id);
      expect(await store.payments.listNotOnStatement(a.id, range)).toEqual([]);
      expect(await store.bankStatementReads.confirmPayments([a.id], done.confirm.id)).toEqual([
        { rowKeySha256: hash('a'), linked: true, paymentId: moved.id, receivedOn: '2026-11-11', customerName: 'Acme', reversed: false },
        { rowKeySha256: hash('b'), linked: false, paymentId: added.id, receivedOn: '2026-11-06', customerName: null, reversed: false },
      ]);
      await store.payments.reverse(a.id, moved.id, 'x', at(14));
      expect((await store.bankStatementReads.confirmPayments([a.id], done.confirm.id))[0]).toMatchObject({ paymentId: moved.id, reversed: true });
      expect(user.id).toBeTruthy();
    });

    it('confirmedRows: other confirmed statements only, in the days, for the profile each row went to, with the sign the person gave', async () => {
      const { store, a, b, statement, confirm } = await setup();
      const value = { choice: 'SKIP' as const, categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: null };
      const one = await statement(
        reading([tx('r1', '2026-11-10', '50000'), tx('r2', '2026-11-11', '-900'), tx('r3', '2026-11-29', '-1')], {
          undecided: [{ page: 1, date: '2026-11-12', description: 'u', amountMinor: '300', currency: 'ILS', rowKey: 'u1' }, { page: 1, date: '2026-11-12', description: 'v', amountMinor: '400', currency: 'ILS', rowKey: 'u2' }] as NonNullable<StatementReading['undecided']>,
        }),
        a,
        [{ rowKey: 'r2', value: { ...value, targetProfileId: b.id } }, { rowKey: 'u1', value: { ...value, sign: 'OUT' } }],
      );
      const days = { from: '2026-11-10', to: '2026-11-12' };
      const mine = await statement();
      expect(await store.bankStatementReads.confirmedRows(a.id, days, mine.id)).toEqual([]);
      const done = await confirm(one, [{ kind: 'skip', rowKeySha256: hash('1') }, { kind: 'skip', rowKeySha256: hash('2'), targetProfileId: b.id }]);
      expect(done.kind).toBe('confirmed');
      const row = (date: string, amountMinor: string) => ({ readId: one.id, statementMonth: '2026-11', date, amountMinor, currency: 'ILS' });
      expect(await store.bankStatementReads.confirmedRows(a.id, days, mine.id)).toEqual([row('2026-11-10', '50000'), row('2026-11-12', '-300')]);
      expect(await store.bankStatementReads.confirmedRows(b.id, days, mine.id)).toEqual([row('2026-11-11', '-900')]);
      expect(await store.bankStatementReads.confirmedRows(a.id, days, one.id)).toEqual([]);
      expect(await store.bankStatementReads.confirmedRows(a.id, { from: '2027-01-01', to: '2027-01-31' }, mine.id)).toEqual([]);
      await store.bankStatementReads.undoConfirm({ organizationId: a.id, readId: one.id, at: at(20), audit: () => [] });
      expect(await store.bankStatementReads.confirmedRows(a.id, days, mine.id)).toEqual([]);
    });
  });
}
