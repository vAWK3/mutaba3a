import { describe, expect, it } from 'vitest';
import type { StatementReading } from '../../bank-statements/types.js';
import type { AuditEventInput, ConfirmStatementInput, LedgerStore, Organization, StatementConfirmEntry } from '../ports.js';
import { CAPTURE_UNDO_REASON } from '../ports.js';
import { PeriodClosed } from '../../close/period.js';

/**
 * MUT-1135 storage contract: a statement's Confirm writes every row in one transaction (or nothing), a retry finds the
 * read CONFIRMED, Undo takes back exactly what Confirm wrote and only while it is untouched, and Needs receipt lists
 * what is left to finish. Memory and Postgres must agree.
 */
export function describeLedgerStoreStatementConfirmContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 3, 10, 0, 0, ms));
  const org = (store: LedgerStore, label: string): Promise<Organization> =>
    store.organizations.create({ name: label, slug: `${label.toLowerCase()}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const hash = (c: string) => c.repeat(64);
  const reading: StatementReading = { kind: 'card', accountTail: '1234', statementDate: '2026-11-30', currency: 'ILS', transactions: [], unreadable: [], undecided: [], checks: [] };

  async function person(store: LedgerStore, organizationId: string) {
    const { user } = await store.users.create({ email: `nour-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return user;
  }

  /** A profile, its person, a category, a client, and a DONE read. */
  async function setup(store: LedgerStore) {
    const a = await org(store, 'A');
    const user = await person(store, a.id);
    const category = await store.expenseCategories.create(a.id, { name: `Food ${unique()}`, color: null }, at(1));
    const customer = await store.customers.create({ organizationId: a.id, name: 'Acme', email: null, phone: null, notes: null, vatTreatment: 'EXEMPT' }, at(1));
    const id = crypto.randomUUID();
    const created = await store.bankStatementReads.create({ id, organizationId: a.id, uploadedByUserId: user.id, storageKey: `k/${id}`, fileSha256: unique().padEnd(64, '0'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: new Date(Date.UTC(2026, 11, 10)), at: at(2) });
    if (created.kind !== 'created') throw new Error('not created');
    expect(await store.bankStatementReads.finish(id, created.record.version, { status: 'DONE', result: reading, pagesDone: 1, pagesTotal: 1 }, at(3))).toBe('saved');
    const read = (await store.bankStatementReads.get(a.id, id))!;
    return { a, user, category, customer, read };
  }

  const expenseEntry = (key: string, over: Partial<Extract<StatementConfirmEntry, { kind: 'expense' }>['expense']> = {}): StatementConfirmEntry => ({
    kind: 'expense',
    rowKeySha256: hash(key),
    expense: {
      occurredOn: '2026-11-03', amountMinor: 450n, currency: 'USD', title: null, vendor: 'Coffee shop', categoryId: null, customerId: null, projectId: null, notes: '4.50 USD',
      vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, ...over,
    },
  });
  const incomeEntry = (key: string, customerId: string | null): StatementConfirmEntry => ({
    kind: 'income',
    rowKeySha256: hash(key),
    income: { customerId, projectId: null, currency: 'ILS', amountMinor: 120000n, receivedOn: '2026-11-05', method: 'BANK', notes: 'Acme transfer', requestId: null },
  });

  const counts = { addedExpense: 1, addedIncome: 1, linked: 0, skipped: 1, duplicates: 0 };
  const input = (s: Awaited<ReturnType<typeof setup>>, entries: StatementConfirmEntry[], over: Partial<ConfirmStatementInput> = {}): ConfirmStatementInput => ({
    organizationId: s.a.id, readId: s.read.id, expectedVersion: s.read.version, confirmId: crypto.randomUUID(), statementMonth: '2026-11', requestKey: 'rk-1', userId: s.user.id, at: at(10),
    entries, counts, audit: (made): AuditEventInput[] => [{ organizationId: s.a.id, actorType: 'USER', actorId: s.user.id, action: 'bank_statement.confirmed', entityType: 'bank_statement_read', entityId: s.read.id, metadata: { confirmId: made.confirmId, expenses: made.expenseIds.length }, requestId: null }],
    ...over,
  });

  const liveExpenses = async (store: LedgerStore, organizationId: string) => (await store.expenses.list(organizationId, {}, { limit: 100, cursor: null })).items;
  const postedPayments = async (store: LedgerStore, organizationId: string) => (await store.payments.list(organizationId, { status: 'POSTED' }, { limit: 100, cursor: null })).items;

  describe(`${name} LedgerStore statement confirm contract (MUT-1135)`, () => {
    it('MUT-1200: refuses an expense or income row (MUT-1452) dated in a closed month with PeriodClosed and writes nothing; link and skip rows are never locked', async () => {
      const store = await makeStore();
      const s = await setup(store);
      await store.organizations.setTeam(s.a.id, { enabled: true, ownerUserIds: [s.user.id] }, at(4), { actorId: null, requestId: null });
      const linked = await store.expenses.create({ organizationId: s.a.id, occurredOn: '2026-11-02', amountMinor: 900n, currency: 'ILS', title: 'Lunch', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: s.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(4));
      expect(await store.organizations.closeMonth(s.a.id, '2026-09', null, at(5), { actorId: s.user.id, requestId: null })).toMatchObject({ kind: 'closed' });
      const before = (await liveExpenses(store, s.a.id)).length;

      // One closed-month expense among open rows: the whole Confirm is refused, nothing is written.
      const entries = [expenseEntry('a', { occurredOn: '2026-11-03' }), expenseEntry('b', { occurredOn: '2026-09-15' }), incomeEntry('c', s.customer.id)];
      await expect(store.bankStatementReads.confirm(input(s, entries))).rejects.toMatchObject({ month: '2026-09', closedThrough: '2026-09' });
      await expect(store.bankStatementReads.confirm(input(s, entries))).rejects.toBeInstanceOf(PeriodClosed);
      expect(await liveExpenses(store, s.a.id)).toHaveLength(before);
      expect(await postedPayments(store, s.a.id)).toHaveLength(0);
      expect((await store.bankStatementReads.get(s.a.id, s.read.id))?.status).not.toBe('CONFIRMED');
      expect(await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a'), hash('b'), hash('c')])).toEqual([]);

      // MUT-1452: an income row dated in the closed month refuses the whole Confirm too.
      const incomeOn = (receivedOn: string) => ({ ...incomeEntry('c', s.customer.id), income: { ...(incomeEntry('c', s.customer.id) as Extract<StatementConfirmEntry, { kind: 'income' }>).income, receivedOn } }) as StatementConfirmEntry;
      await expect(store.bankStatementReads.confirm(input(s, [incomeOn('2026-09-10'), expenseEntry('a', { occurredOn: '2026-10-03' })]))).rejects.toBeInstanceOf(PeriodClosed);
      expect(await postedPayments(store, s.a.id)).toHaveLength(0);

      // A link and a skip are never locked.
      const ok = await store.bankStatementReads.confirm(input(s, [incomeOn('2026-10-10'), { kind: 'link', rowKeySha256: hash('d'), expenseId: linked.id }, { kind: 'skip', rowKeySha256: hash('e') }, expenseEntry('a', { occurredOn: '2026-10-03' })]));
      expect(ok.kind).toBe('confirmed');
      expect(await postedPayments(store, s.a.id)).toHaveLength(1);
    });

    it('MUT-1358: a row may go to another profile: its entry, link and row key are there, the Confirm stays the upload’s, a closed month is checked in its own profile, and Undo is all or nothing across profiles', async () => {
      const store = await makeStore();
      const s = await setup(store);
      const b = await org(store, 'B');
      const inB = (e: StatementConfirmEntry): StatementConfirmEntry => ({ ...e, targetProfileId: b.id });
      const mineInB = await store.expenses.create({ organizationId: b.id, occurredOn: '2026-11-02', amountMinor: 900n, currency: 'ILS', title: 'Mine', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: s.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(4));

      // A link to an expense of the upload’s profile, targeted to B, is gone (it is not B’s): nothing is written.
      const mineInA = await store.expenses.create({ organizationId: s.a.id, occurredOn: '2026-11-02', amountMinor: 900n, currency: 'ILS', title: 'A', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: s.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(4));
      expect((await store.bankStatementReads.confirm(input(s, [inB({ kind: 'link', rowKeySha256: hash('x'), expenseId: mineInA.id })]))).kind).toBe('link_gone');

      // B is closed through 2026-11: the whole Confirm is refused, nothing is written in A either.
      await store.organizations.setTeam(b.id, { enabled: true, ownerUserIds: [s.user.id] }, at(4), { actorId: null, requestId: null });
      expect(await store.organizations.closeMonth(b.id, '2026-11', null, at(5), { actorId: s.user.id, requestId: null })).toMatchObject({ kind: 'closed' });
      await expect(store.bankStatementReads.confirm(input(s, [expenseEntry('a'), inB(expenseEntry('b', { occurredOn: '2026-11-03' }))]))).rejects.toBeInstanceOf(PeriodClosed);
      expect(await liveExpenses(store, s.a.id)).toHaveLength(1);
      expect(await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a')])).toEqual([]);

      const confirmed = await store.bankStatementReads.confirm(input(s, [expenseEntry('a'), inB(expenseEntry('b', { occurredOn: '2026-12-03' })), inB({ ...incomeEntry('c', null), income: { ...(incomeEntry('c', null) as Extract<StatementConfirmEntry, { kind: 'income' }>).income, receivedOn: '2026-12-03' } } as StatementConfirmEntry), inB({ kind: 'link', rowKeySha256: hash('d'), expenseId: mineInB.id }), inB({ kind: 'skip', rowKeySha256: hash('e') })]));
      if (confirmed.kind !== 'confirmed') throw new Error(confirmed.kind);
      expect(confirmed.confirm.organizationId).toBe(s.a.id);
      expect((await liveExpenses(store, s.a.id)).filter((e) => e.statementConfirmId)).toHaveLength(1);
      const writtenInB = (await liveExpenses(store, b.id)).filter((e) => e.statementConfirmId === confirmed.confirm.id);
      expect(writtenInB).toHaveLength(1);
      expect(writtenInB[0]).toMatchObject({ organizationId: b.id, captureSource: 'statement' });
      expect(await postedPayments(store, b.id)).toHaveLength(1);
      expect(await postedPayments(store, s.a.id)).toHaveLength(0);
      expect(await store.expenses.getById(b.id, mineInB.id)).toMatchObject({ statementLinkConfirmId: confirmed.confirm.id });
      // Row keys are per profile: B took b, c, d, e; A took a only.
      expect((await store.bankStatementReads.priorRowKeys(b.id, [hash('a'), hash('b'), hash('c'), hash('d'), hash('e')])).map((k) => k.rowKeySha256).sort()).toEqual([hash('b'), hash('c'), hash('d'), hash('e')].sort());
      expect((await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a'), hash('b')])).map((k) => k.rowKeySha256)).toEqual([hash('a')]);
      expect(confirmed.made.profileOf).toMatchObject({ [writtenInB[0]!.id]: b.id, [confirmed.made.paymentIds[0]!]: b.id, [mineInB.id]: b.id });

      // Untouched: Undo takes back every profile's entries, and the row keys.
      const undone = await store.bankStatementReads.undoConfirm({ organizationId: s.a.id, readId: s.read.id, at: at(21), audit: () => [] });
      expect(undone.kind).toBe('undone');
      expect((await liveExpenses(store, s.a.id)).filter((e) => e.statementConfirmId)).toHaveLength(0);
      expect((await liveExpenses(store, b.id)).filter((e) => e.statementConfirmId)).toHaveLength(0);
      expect(await postedPayments(store, b.id)).toHaveLength(0);
      expect(await store.expenses.getById(b.id, mineInB.id)).toMatchObject({ statementLinkConfirmId: null });
      expect(await store.bankStatementReads.priorRowKeys(b.id, [hash('b'), hash('c'), hash('d'), hash('e')])).toEqual([]);

      // Confirmed again, then touched in B (marked No receipt): the whole Undo is refused and A's entry stays.
      if (undone.kind !== 'undone') return;
      const again = await store.bankStatementReads.confirm(input({ ...s, read: undone.record }, [expenseEntry('a'), inB(expenseEntry('b', { occurredOn: '2026-12-03' }))]));
      if (again.kind !== 'confirmed') throw new Error(again.kind);
      const inB2 = (await liveExpenses(store, b.id)).find((e) => e.statementConfirmId === again.confirm.id)!;
      expect(await store.expenses.setReceiptWaived(b.id, inB2.id, true, at(25))).toBeTruthy();
      expect((await store.bankStatementReads.undoConfirm({ organizationId: s.a.id, readId: s.read.id, at: at(26), audit: () => [] })).kind).toBe('too_late');
      expect((await liveExpenses(store, s.a.id)).filter((e) => e.statementConfirmId)).toHaveLength(1);
    });

    it('confirm writes every row at once: the expense and the income from the statement, the LINK mark, every row key, the read CONFIRMED, the audit row', async () => {
      const store = await makeStore();
      const s = await setup(store);
      const existing = await store.expenses.create({ organizationId: s.a.id, occurredOn: '2026-11-02', amountMinor: 900n, currency: 'ILS', title: 'Lunch', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: s.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(4));
      const result = await store.bankStatementReads.confirm(
        input(s, [expenseEntry('a', { categoryId: s.category.id }), incomeEntry('b', s.customer.id), { kind: 'link', rowKeySha256: hash('c'), expenseId: existing.id }, { kind: 'skip', rowKeySha256: hash('d') }], { counts: { ...counts, linked: 1 } }),
      );
      expect(result.kind).toBe('confirmed');
      if (result.kind !== 'confirmed') return;
      expect(result.record).toMatchObject({ status: 'CONFIRMED', confirmId: result.confirm.id, version: s.read.version + 1 });
      expect(result.confirm).toMatchObject({ readId: s.read.id, statementMonth: '2026-11', requestKey: 'rk-1', confirmedByUserId: s.user.id, undoneAt: null, counts: { ...counts, linked: 1 } });
      expect(result.made).toMatchObject({ expenseIds: [expect.any(String)], paymentIds: [expect.any(String)], linkedExpenseIds: [existing.id] });

      const expense = (await store.expenses.getById(s.a.id, result.made.expenseIds[0]!))!;
      // The bank's amount and currency (ADR-004), the original noted, made by the person, from the statement.
      expect(expense).toMatchObject({ amountMinor: 450n, currency: 'USD', vendor: 'Coffee shop', notes: '4.50 USD', categoryId: s.category.id, captureSource: 'statement', statementConfirmId: result.confirm.id, createdByUserId: s.user.id, version: 1 });
      const payment = (await store.payments.getById(s.a.id, result.made.paymentIds[0]!))!;
      expect(payment).toMatchObject({ amountMinor: 120000n, currency: 'ILS', receivedOn: '2026-11-05', method: 'BANK', origin: 'CAPTURE', captureSource: 'statement', statementConfirmId: result.confirm.id, customerId: s.customer.id, status: 'POSTED', allocatedMinor: 0n, version: 1, createdByUserId: s.user.id });
      // LINK: a mark on the existing expense, not an edit.
      const linked = (await store.expenses.getById(s.a.id, existing.id))!;
      expect(linked).toMatchObject({ statementLinkConfirmId: result.confirm.id, version: 1 });
      expect(linked.statementConfirmId ?? null).toBeNull();
      const keys = await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a'), hash('b'), hash('c'), hash('d')]);
      expect(keys.map((k) => [k.rowKeySha256[0], k.entryKind, k.statementMonth]).sort()).toEqual([['a', 'expense', '2026-11'], ['b', 'income', '2026-11'], ['c', 'link', '2026-11'], ['d', 'skip', '2026-11']]);
      const audit = await store.audit.listByOrganization(s.a.id, 10);
      expect(audit.find((e) => e.action === 'bank_statement.confirmed')).toMatchObject({ actorId: s.user.id, entityId: s.read.id, metadata: { confirmId: result.confirm.id, expenses: 1 } });
      expect(await store.bankStatementReads.confirmOf(s.a.id, result.confirm.id)).toMatchObject({ id: result.confirm.id, counts: { ...counts, linked: 1 } });
    });

    it('a failure mid-way writes nothing: no expense, no income, no row key, no Confirm, the read as it was', async () => {
      const store = await makeStore();
      const s = await setup(store);
      const confirmId = crypto.randomUUID();
      // The third entry names a category that does not exist: the foreign key refuses it after two rows were written.
      await expect(store.bankStatementReads.confirm(input(s, [expenseEntry('a'), incomeEntry('b', s.customer.id), expenseEntry('c', { categoryId: '00000000-0000-4000-8000-00000000dead' })], { confirmId }))).rejects.toThrow();
      expect(await liveExpenses(store, s.a.id)).toEqual([]);
      expect(await postedPayments(store, s.a.id)).toEqual([]);
      expect(await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a'), hash('b'), hash('c')])).toEqual([]);
      expect(await store.bankStatementReads.confirmOf(s.a.id, confirmId)).toBeNull();
      expect(await store.bankStatementReads.get(s.a.id, s.read.id)).toMatchObject({ status: 'DONE', version: s.read.version });
      expect((await store.audit.listByOrganization(s.a.id, 10)).some((e) => e.action === 'bank_statement.confirmed')).toBe(false);
    });

    it('a LINK to an expense deleted meanwhile is link_gone and writes nothing', async () => {
      const store = await makeStore();
      const s = await setup(store);
      const gone = await store.expenses.create({ organizationId: s.a.id, occurredOn: '2026-11-02', amountMinor: 900n, currency: 'ILS', title: 'Lunch', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: s.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(4));
      await store.expenses.softDelete(s.a.id, gone.id, at(5), 'remove');
      const result = await store.bankStatementReads.confirm(input(s, [expenseEntry('a'), { kind: 'link', rowKeySha256: hash('c'), expenseId: gone.id }]));
      expect(result).toEqual({ kind: 'link_gone', expenseId: gone.id });
      expect(await liveExpenses(store, s.a.id)).toEqual([]);
      expect((await store.bankStatementReads.get(s.a.id, s.read.id))!.status).toBe('DONE');
    });

    it('a second confirm finds the read CONFIRMED with the first Confirm, and writes nothing; a stale version or another profile writes nothing either', async () => {
      const store = await makeStore();
      const s = await setup(store);
      const stale = await store.bankStatementReads.confirm(input(s, [expenseEntry('a')], { expectedVersion: s.read.version + 3 }));
      expect(stale).toMatchObject({ kind: 'stale', record: { version: s.read.version } });
      const b = await org(store, 'B');
      expect((await store.bankStatementReads.confirm(input(s, [expenseEntry('a')], { organizationId: b.id }))).kind).toBe('not_found');
      const first = await store.bankStatementReads.confirm(input(s, [expenseEntry('a')]));
      expect(first.kind).toBe('confirmed');
      if (first.kind !== 'confirmed') return;
      const again = await store.bankStatementReads.confirm(input(s, [expenseEntry('a')], { requestKey: 'rk-2' }));
      expect(again).toMatchObject({ kind: 'already_confirmed', confirm: { id: first.confirm.id, requestKey: 'rk-1' } });
      expect(await liveExpenses(store, s.a.id)).toHaveLength(1);
      // Two confirms at once: one wins, the other finds it CONFIRMED (the read's row lock).
      const t = await setup(store);
      const both = await Promise.all([store.bankStatementReads.confirm(input(t, [expenseEntry('x')])), store.bankStatementReads.confirm(input(t, [expenseEntry('x')], { requestKey: 'rk-other' }))]);
      expect(both.map((r) => r.kind).sort()).toEqual(['already_confirmed', 'confirmed']);
      expect(await liveExpenses(store, t.a.id)).toHaveLength(1);
    });

    it('a row key already recorded by an earlier statement stays that statement’s; Undo removes only this Confirm’s own keys', async () => {
      const store = await makeStore();
      const s = await setup(store);
      await store.bankStatementReads.recordRowKeys(s.a.id, [{ rowKeySha256: hash('a'), statementMonth: '2026-10', entryKind: 'skip', entryId: null }], at(5));
      const result = await store.bankStatementReads.confirm(input(s, [{ kind: 'skip', rowKeySha256: hash('a') }, expenseEntry('b')]));
      expect(result.kind).toBe('confirmed');
      expect((await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a')]))[0]).toMatchObject({ statementMonth: '2026-10', entryKind: 'skip' });
      expect((await store.bankStatementReads.undoConfirm({ organizationId: s.a.id, readId: s.read.id, at: at(20), audit: () => [] })).kind).toBe('undone');
      expect(await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a'), hash('b')])).toEqual([{ rowKeySha256: hash('a'), statementMonth: '2026-10', entryKind: 'skip' }]);
    });

    it('undo takes back exactly what confirm wrote while it is untouched: expenses deleted, income undone, LINK mark and row keys gone, the read REVIEW with its choices', async () => {
      const store = await makeStore();
      const s = await setup(store);
      await store.bankStatementReads.saveChoices(s.a.id, s.read.id, s.read.version, [{ rowKey: 'r1', value: { choice: 'SKIP', categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: null } }], s.user.id, at(4));
      const read = (await store.bankStatementReads.get(s.a.id, s.read.id))!;
      const mine = await store.expenses.create({ organizationId: s.a.id, occurredOn: '2026-11-02', amountMinor: 900n, currency: 'ILS', title: 'Mine', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: s.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(4));
      const confirmed = await store.bankStatementReads.confirm(input({ ...s, read }, [expenseEntry('a'), incomeEntry('b', null), { kind: 'link', rowKeySha256: hash('c'), expenseId: mine.id }]));
      if (confirmed.kind !== 'confirmed') throw new Error(confirmed.kind);
      const undone = await store.bankStatementReads.undoConfirm({
        organizationId: s.a.id, readId: s.read.id, at: at(20),
        audit: (made) => [{ organizationId: s.a.id, actorType: 'USER', actorId: s.user.id, action: 'bank_statement.confirm_undone', entityType: 'bank_statement_read', entityId: s.read.id, metadata: { confirmId: made.confirmId }, requestId: null }],
      });
      expect(undone.kind).toBe('undone');
      if (undone.kind !== 'undone') return;
      expect(undone.made).toMatchObject({ confirmId: confirmed.confirm.id, expenseIds: confirmed.made.expenseIds, paymentIds: confirmed.made.paymentIds, linkedExpenseIds: [mine.id] });
      expect(undone.record).toMatchObject({ status: 'REVIEW', confirmId: null });
      expect(undone.confirm.undoneAt).toEqual(at(20));
      expect((await liveExpenses(store, s.a.id)).map((e) => e.id)).toEqual([mine.id]);
      expect(await store.expenses.getById(s.a.id, mine.id)).toMatchObject({ statementLinkConfirmId: null, version: 1 });
      expect(await store.payments.getById(s.a.id, confirmed.made.paymentIds[0]!)).toMatchObject({ status: 'REVERSED', reversalReason: CAPTURE_UNDO_REASON });
      expect(await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a'), hash('b'), hash('c')])).toEqual([]);
      expect((await store.bankStatementReads.choices(s.read.id)).map((c) => c.rowKey)).toEqual(['r1']);
      expect((await store.audit.listByOrganization(s.a.id, 20)).find((e) => e.action === 'bank_statement.confirm_undone')).toMatchObject({ actorId: s.user.id });
      // Undone, it can be confirmed again; a second undo of nothing is not_confirmed.
      const again = await store.bankStatementReads.confirm(input({ ...s, read: undone.record }, [expenseEntry('a')]));
      expect(again.kind).toBe('confirmed');
      const notConfirmed = await setup(store);
      expect((await store.bankStatementReads.undoConfirm({ organizationId: notConfirmed.a.id, readId: notConfirmed.read.id, at: at(30), audit: () => [] })).kind).toBe('not_confirmed');
    });

    it('undo is refused, writing nothing, once an entry was edited, deleted, marked No receipt, given a receipt, or the income allocated', async () => {
      const touches: Array<(store: LedgerStore, s: Awaited<ReturnType<typeof setup>>, made: { expenseIds: string[]; paymentIds: string[] }) => Promise<unknown>> = [
        (store, s, made) => store.expenses.update(s.a.id, made.expenseIds[0]!, 1, { title: 'Edited' }, at(15)),
        (store, s, made) => store.expenses.softDelete(s.a.id, made.expenseIds[0]!, at(15), 'remove'),
        (store, s, made) => store.expenses.setReceiptWaived(s.a.id, made.expenseIds[0]!, true, at(15)),
        async (store, s, made) => {
          const receipt = await store.expenseReceipts.create({ organizationId: s.a.id, expenseId: made.expenseIds[0]!, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-03', uploadedByUserId: s.user.id, requestId: null }, at(15));
          return store.expenseReceipts.complete(s.a.id, receipt.id, at(16));
        },
        (store, s, made) => store.payments.setReceiptNumber(s.a.id, made.paymentIds[0]!, 1, 'R-1', at(15)),
      ];
      for (const touch of touches) {
        const store = await makeStore();
        const s = await setup(store);
        const confirmed = await store.bankStatementReads.confirm(input(s, [expenseEntry('a'), incomeEntry('b', null)]));
        if (confirmed.kind !== 'confirmed') throw new Error(confirmed.kind);
        await touch(store, s, confirmed.made);
        const refused = await store.bankStatementReads.undoConfirm({ organizationId: s.a.id, readId: s.read.id, at: at(20), audit: () => [] });
        expect(refused.kind).toBe('too_late');
        expect((await store.bankStatementReads.get(s.a.id, s.read.id))!.status).toBe('CONFIRMED');
        expect(await store.payments.getById(s.a.id, confirmed.made.paymentIds[0]!)).toMatchObject({ status: 'POSTED' });
        expect((await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a'), hash('b')])).length).toBe(2);
      }
    });

    it('needs receipt: the statement’s live expenses with no receipt and not waived, by statement month then date; a receipt or the mark takes one off', async () => {
      const store = await makeStore();
      const s = await setup(store);
      const first = await store.bankStatementReads.confirm(input(s, [expenseEntry('a', { occurredOn: '2026-10-03' }), expenseEntry('b', { occurredOn: '2026-10-20' })], { statementMonth: '2026-10' }));
      const t = await (async () => {
        const id = crypto.randomUUID();
        const created = await store.bankStatementReads.create({ id, organizationId: s.a.id, uploadedByUserId: s.user.id, storageKey: `k/${id}`, fileSha256: unique().padEnd(64, '1'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: new Date(Date.UTC(2026, 11, 10)), at: at(30) });
        if (created.kind !== 'created') throw new Error('not created');
        await store.bankStatementReads.finish(id, created.record.version, { status: 'DONE', result: reading, pagesDone: 1, pagesTotal: 1 }, at(31));
        return (await store.bankStatementReads.get(s.a.id, id))!;
      })();
      const second = await store.bankStatementReads.confirm(input({ ...s, read: t }, [expenseEntry('c', { occurredOn: '2026-11-01' }), expenseEntry('d', { occurredOn: '2026-11-04' }), incomeEntry('e', null)], { statementMonth: '2026-11' }));
      if (first.kind !== 'confirmed' || second.kind !== 'confirmed') throw new Error('not confirmed');
      // MUT-1651 (D3): a hand-entered expense on a business profile is on the list too, under the month of its date.
      const mine = await store.expenses.create({ organizationId: s.a.id, occurredOn: '2026-11-05', amountMinor: 900n, currency: 'ILS', title: 'Mine', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: s.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(40));
      const [a, b] = first.made.expenseIds;
      const [c, d] = second.made.expenseIds;
      const all = await store.expenses.needsReceipt(s.a.id, { limit: 10, cursor: null });
      expect(all.items.map((x) => [x.statementMonth, x.expense.id])).toEqual([['2026-11', mine.id], ['2026-11', d], ['2026-11', c], ['2026-10', b], ['2026-10', a]]);
      // Paged: the cursor carries the month across pages.
      const p1 = await store.expenses.needsReceipt(s.a.id, { limit: 4, cursor: null });
      expect(p1.items.map((x) => x.expense.id)).toEqual([mine.id, d, c, b]);
      const p2 = await store.expenses.needsReceipt(s.a.id, { limit: 4, cursor: p1.nextCursor });
      expect(p2).toEqual({ items: [expect.objectContaining({ statementMonth: '2026-10', expense: expect.objectContaining({ id: a }) })], nextCursor: null });
      // Attached (READY), waived, deleted: off. A receipt still uploading leaves it on.
      const uploading = await store.expenseReceipts.create({ organizationId: s.a.id, expenseId: d!, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-04', uploadedByUserId: s.user.id, requestId: null }, at(41));
      expect((await store.expenses.needsReceipt(s.a.id, { limit: 10, cursor: null })).items.map((x) => x.expense.id)).toContain(d);
      await store.expenseReceipts.complete(s.a.id, uploading.id, at(42));
      expect(await store.expenses.setReceiptWaived(s.a.id, c!, true, at(43))).toMatchObject({ changed: true, record: { receiptWaived: true, version: 2 } });
      expect(await store.expenses.setReceiptWaived(s.a.id, c!, true, at(44))).toMatchObject({ changed: false, record: { version: 2 } });
      await store.expenses.softDelete(s.a.id, b!, at(45), 'remove');
      expect((await store.expenses.needsReceipt(s.a.id, { limit: 10, cursor: null })).items.map((x) => x.expense.id)).toEqual([mine.id, a]);
      // Cleared, it comes back.
      await store.expenses.setReceiptWaived(s.a.id, c!, false, at(46));
      expect((await store.expenses.needsReceipt(s.a.id, { limit: 10, cursor: null })).items.map((x) => x.expense.id)).toEqual([mine.id, c, a]);
      expect(await store.expenses.setReceiptWaived(s.a.id, '00000000-0000-4000-8000-000000000001', true, at(47))).toBeNull();
      // The statement's income with no invoice, with its month.
      expect(await store.payments.statementIncomeWithoutInvoice(s.a.id, 10)).toEqual([{ payment: expect.objectContaining({ id: second.made.paymentIds[0] }), statementMonth: '2026-11' }]);
      // MUT-1402: the real totals, per currency, whatever a page holds; the income's too.
      expect(await store.expenses.needsReceiptCounts(s.a.id)).toEqual([{ currency: 'USD', count: 2 }, { currency: 'ILS', count: 1 }]);
      expect(await store.payments.statementIncomeWithoutInvoiceCounts(s.a.id)).toEqual([{ currency: 'ILS', count: 1 }]);
      // MUT-2763: corrected twice, it still needs its invoice; its files go with it.
      let live = (await store.payments.getById(s.a.id, second.made.paymentIds[0]!))!;
      for (const withheldMinor of [1n, 2n]) {
        const corrected = await store.payments.correct(
          s.a.id,
          live.id,
          { expectedVersion: live.version, reason: 'x', reasonCode: 'ENTERED_BY_MISTAKE', replacement: { organizationId: s.a.id, customerId: live.customerId, projectId: live.projectId, currency: live.currency, amountMinor: live.amountMinor, receivedOn: live.receivedOn, method: live.method, reference: live.reference, receiptNumber: null, notes: live.notes, requestId: null, createdByUserId: live.createdByUserId, origin: live.origin, captureSource: live.captureSource, withheldMinor, allocations: [] } },
          at(48 + Number(withheldMinor)),
        );
        live = corrected!.payment;
      }
      expect(await store.payments.statementIncomeWithoutInvoice(s.a.id, 10)).toEqual([{ payment: expect.objectContaining({ id: live.id, withheldMinor: 2n }), statementMonth: '2026-11' }]);
      expect(await store.payments.statementIncomeWithoutInvoiceCounts(s.a.id)).toEqual([{ currency: 'ILS', count: 1 }]);
      const b2 = await org(store, 'B');
      expect((await store.expenses.needsReceipt(b2.id, { limit: 10, cursor: null })).items).toEqual([]);
      expect(await store.expenses.needsReceiptCounts(b2.id)).toEqual([]);
      expect(await store.payments.statementIncomeWithoutInvoiceCounts(b2.id)).toEqual([]);
    });

    it('MUT-1651: a direct expense lists whenever it was entered, under the month of its date; a rejected one never', async () => {
      const store = await makeStore();
      const s = await setup(store);
      const confirmed = await store.bankStatementReads.confirm(input(s, [expenseEntry('a', { occurredOn: '2026-10-03' })], { statementMonth: '2026-10' }));
      if (confirmed.kind !== 'confirmed') throw new Error(confirmed.kind);
      const [fromStatement] = confirmed.made.expenseIds;
      const direct = (occurredOn: string, ms: number) =>
        store.expenses.create({ organizationId: s.a.id, occurredOn, amountMinor: 900n, currency: 'ILS', title: 'Direct', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: s.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(ms));
      const before = await direct('2026-11-20', 40);
      const after = await direct('2026-11-02', 60);
      const later = await direct('2026-11-09', 61);
      const rejected = await direct('2026-11-10', 62);
      await store.expenses.update(s.a.id, rejected.id, rejected.version, { approval: 'REJECTED', rejectionReason: 'Not ours', decidedByUserId: s.user.id, decidedAt: at(63) }, at(63));
      const page = async (cursor: Parameters<typeof store.expenses.needsReceipt>[1]['cursor'], limit = 10) => store.expenses.needsReceipt(s.a.id, { limit, cursor });
      const all = await page(null);
      expect(all.items.map((x) => [x.statementMonth, x.expense.id])).toEqual([['2026-11', before.id], ['2026-11', later.id], ['2026-11', after.id], ['2026-10', fromStatement]]);
      const p1 = await page(null, 2);
      const p2 = await page(p1.nextCursor, 2);
      expect([...p1.items, ...p2.items].map((x) => x.expense.id)).toEqual([before.id, later.id, after.id, fromStatement]);
      expect(p2.nextCursor).toBeNull();
    });

    it('the read’s sweep removes it and its choices; the Confirm, its entries and its row keys stay', async () => {
      const store = await makeStore();
      const s = await setup(store);
      await store.bankStatementReads.saveChoices(s.a.id, s.read.id, s.read.version, [{ rowKey: 'r1', value: { choice: 'SKIP', categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: null } }], s.user.id, at(4));
      const read = (await store.bankStatementReads.get(s.a.id, s.read.id))!;
      const confirmed = await store.bankStatementReads.confirm(input({ ...s, read }, [expenseEntry('a')]));
      if (confirmed.kind !== 'confirmed') throw new Error(confirmed.kind);
      await store.bankStatementReads.fileRemoved(s.a.id, s.read.id, `k/${s.read.id}`);
      expect((await store.bankStatementReads.get(s.a.id, s.read.id))!.storageKey).toBeNull();
      await store.bankStatementReads.remove(s.a.id, s.read.id);
      expect(await store.bankStatementReads.choices(s.read.id)).toEqual([]);
      expect(await store.bankStatementReads.confirmOf(s.a.id, confirmed.confirm.id)).toMatchObject({ readId: s.read.id });
      expect(await liveExpenses(store, s.a.id)).toHaveLength(1);
      expect(await store.bankStatementReads.priorRowKeys(s.a.id, [hash('a')])).toHaveLength(1);
      expect((await store.expenses.needsReceipt(s.a.id, { limit: 10, cursor: null })).items[0]).toMatchObject({ statementMonth: '2026-11' });
      // Undo is no longer possible: the read is gone.
      expect((await store.bankStatementReads.undoConfirm({ organizationId: s.a.id, readId: s.read.id, at: at(50), audit: () => [] })).kind).toBe('not_found');
    });

    describe('a row linked to a To-review receipt (MUT-1831)', () => {
      async function toReview(store: LedgerStore, s: Awaited<ReturnType<typeof setup>>, organizationId = s.a.id) {
        const r = await store.expenseReceipts.create({ organizationId, expenseId: null, filename: 'bakery.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-02', uploadedByUserId: s.user.id, requestId: null }, at(4));
        return (await store.expenseReceipts.complete(organizationId, r.id, at(5)))!;
      }
      const approved = { occurredOn: '2026-11-01', amountMinor: '450', currency: 'USD', vendor: 'Sun Bakery', categoryId: null };
      const receiptEntry = (key: string, receiptId: string): StatementConfirmEntry => ({
        ...(expenseEntry(key, { occurredOn: '2026-11-01', vendor: 'Sun Bakery' }) as Extract<StatementConfirmEntry, { kind: 'expense' }>),
        receipt: { id: receiptId, approved },
      });

      it('AC1: Confirm leaves one expense with the receipt on it, approved, out of To review', async () => {
        const store = await makeStore();
        const s = await setup(store);
        const receipt = await toReview(store, s);
        const result = await store.bankStatementReads.confirm(input(s, [receiptEntry('a', receipt.id)]));
        if (result.kind !== 'confirmed') throw new Error(result.kind);
        expect(result.made.receiptIds).toEqual([receipt.id]);
        const [expense] = await liveExpenses(store, s.a.id);
        expect(expense).toMatchObject({ id: result.made.expenseIds[0], amountMinor: 450n, occurredOn: '2026-11-01', vendor: 'Sun Bakery' });
        const filed = await store.expenseReceipts.getById(s.a.id, receipt.id);
        expect(filed).toMatchObject({ expenseId: expense!.id, filingStatus: 'FILED', approved, approvedByUserId: s.user.id, statementConfirmId: result.confirm.id });
        expect((await store.expenseReceipts.countByFilingStatus(s.a.id)).toReview).toBe(0);
      });

      it('AC2: Undo deletes the expense and puts the receipt back To review, unapproved', async () => {
        const store = await makeStore();
        const s = await setup(store);
        const receipt = await toReview(store, s);
        const confirmed = await store.bankStatementReads.confirm(input(s, [receiptEntry('a', receipt.id)]));
        if (confirmed.kind !== 'confirmed') throw new Error(confirmed.kind);
        const undone = await store.bankStatementReads.undoConfirm({ organizationId: s.a.id, readId: s.read.id, at: at(20), audit: () => [] });
        if (undone.kind !== 'undone') throw new Error(undone.kind);
        expect(undone.made.receiptIds).toEqual([receipt.id]);
        expect(await liveExpenses(store, s.a.id)).toHaveLength(0);
        expect(await store.expenseReceipts.getById(s.a.id, receipt.id)).toMatchObject({ expenseId: null, filingStatus: 'TO_REVIEW', approved: null, approvedAt: null, approvedByUserId: null, statementConfirmId: null });
        // Confirm can take it again.
        const read = (await store.bankStatementReads.get(s.a.id, s.read.id))!;
        expect((await store.bankStatementReads.confirm(input({ ...s, read }, [receiptEntry('a', receipt.id)]))).kind).toBe('confirmed');
      });

      it('a receipt filed since (or taken by two rows) refuses the whole Confirm as link_gone, writing nothing', async () => {
        const store = await makeStore();
        const s = await setup(store);
        const receipt = await toReview(store, s);
        const twice = await store.bankStatementReads.confirm(input(s, [receiptEntry('a', receipt.id), receiptEntry('b', receipt.id)]));
        expect(twice).toEqual({ kind: 'link_gone', expenseId: receipt.id });
        expect(await liveExpenses(store, s.a.id)).toHaveLength(0);
        const other = await store.expenses.create({ organizationId: s.a.id, occurredOn: '2026-11-02', amountMinor: 900n, currency: 'ILS', title: 'Lunch', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: s.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, at(6));
        expect((await store.expenseReceipts.fileOntoExpense({ organizationId: s.a.id, receiptId: receipt.id, expenseId: other.id, maxReceipts: 10 })).kind).toBe('filed');
        expect(await store.bankStatementReads.confirm(input(s, [receiptEntry('a', receipt.id)]))).toEqual({ kind: 'link_gone', expenseId: receipt.id });
        expect((await store.bankStatementReads.get(s.a.id, s.read.id))?.status).not.toBe('CONFIRMED');
      });

      it('Undo is too late once another receipt is added to that expense, or the approved one is moved off it', async () => {
        const store = await makeStore();
        const s = await setup(store);
        const receipt = await toReview(store, s);
        const confirmed = await store.bankStatementReads.confirm(input(s, [receiptEntry('a', receipt.id)]));
        if (confirmed.kind !== 'confirmed') throw new Error(confirmed.kind);
        const expenseId = confirmed.made.expenseIds[0]!;
        const second = await toReview(store, s);
        expect((await store.expenseReceipts.fileOntoExpense({ organizationId: s.a.id, receiptId: second.id, expenseId, maxReceipts: 10 })).kind).toBe('filed');
        expect((await store.bankStatementReads.undoConfirm({ organizationId: s.a.id, readId: s.read.id, at: at(20), audit: () => [] })).kind).toBe('too_late');
        expect((await store.expenseReceipts.refile({ organizationId: s.a.id, receiptId: second.id, expenseId: null, maxReceipts: 10 })).kind).toBe('refiled');
        expect((await store.expenseReceipts.refile({ organizationId: s.a.id, receiptId: receipt.id, expenseId: null, maxReceipts: 10 })).kind).toBe('refiled');
        expect((await store.bankStatementReads.undoConfirm({ organizationId: s.a.id, readId: s.read.id, at: at(21), audit: () => [] })).kind).toBe('too_late');
        expect(await store.expenseReceipts.getById(s.a.id, receipt.id)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null });
      });
    });
  });
}
