import { describe, expect, it } from 'vitest';
import { UniqueViolation } from '../memory.js';
import type { CreatePaymentAccountInput, LedgerStore } from '../ports.js';

/**
 * MUT-1472 storage contract (epic MUT-1402, ADR-482): a profile's payment accounts. One live (kind, bankCode, tail) per
 * profile (UniqueViolation), one live default per kind (a new default clears the old one in the same write), archive
 * clears the default, findByTail answers only an unambiguous live match, and rows that name an account keep it. Run
 * against the memory store and Postgres, so both write and refuse alike.
 */
export function describeLedgerStorePaymentAccountContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore payment accounts contract (MUT-1472)`, () => {
    const unique = () => Math.random().toString(36).slice(2, 10);
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 8, 9, minute, 0));

    async function profile(store: LedgerStore) {
      const { user, personalOrganization } = await store.users.create({
        email: `acct-${unique()}@shop-${unique()}.ps`,
        displayName: 'Owner',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
        locale: 'ar',
        personal: { name: `Shop ${unique()}`, slug: `shop-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        at: at(0),
      });
      return { organizationId: personalOrganization.id, userId: user.id };
    }

    const input = (organizationId: string, over: Partial<CreatePaymentAccountInput> = {}): CreatePaymentAccountInput => ({
      organizationId, kind: 'CARD', label: null, tail: '4417', bankCode: null, currency: null, isDefault: false, createdByUserId: null, ...over,
    });

    it('creates, reads and lists cards before bank accounts; another profile sees none', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bank = await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '0042', bankCode: '12', label: 'Hapoalim' }), at(1));
      const card = await store.paymentAccounts.create(input(p.organizationId, { createdByUserId: p.userId, currency: 'ILS' }), at(2));
      expect(card).toMatchObject({ kind: 'CARD', tail: '4417', bankCode: null, currency: 'ILS', isDefault: false, archivedAt: null, version: 1, createdByUserId: p.userId });
      expect((await store.paymentAccounts.list(p.organizationId, { includeArchived: false })).map((a) => a.id)).toEqual([card.id, bank.id]);
      expect(await store.paymentAccounts.getById(p.organizationId, bank.id)).toMatchObject({ label: 'Hapoalim', bankCode: '12' });
      const other = await profile(store);
      expect(await store.paymentAccounts.getById(other.organizationId, bank.id)).toBeNull();
      expect(await store.paymentAccounts.list(other.organizationId, { includeArchived: true })).toEqual([]);
    });

    it('MUT-1639: a card keeps its issuer, which can change and clear; a bank account cannot hold one', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const card = await store.paymentAccounts.create(input(p.organizationId, { issuer: 'Isracard' }), at(1));
      expect(card.issuer).toBe('Isracard');
      expect((await store.paymentAccounts.getById(p.organizationId, card.id))?.issuer).toBe('Isracard');
      const changed = await store.paymentAccounts.update(p.organizationId, card.id, card.version, { issuer: 'Visa Cal' }, at(2));
      if (changed.kind !== 'updated') throw new Error('unreachable');
      expect(changed.record.issuer).toBe('Visa Cal');
      const cleared = await store.paymentAccounts.update(p.organizationId, card.id, changed.record.version, { issuer: null }, at(3));
      if (cleared.kind !== 'updated') throw new Error('unreachable');
      expect(cleared.record.issuer).toBeNull();
      await expect(store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '0042', issuer: 'Isracard' }), at(4))).rejects.toThrow();
    });

    it('one live (kind, bankCode, tail): a twin is UniqueViolation; another kind or bank is not; an archived one frees it', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const first = await store.paymentAccounts.create(input(p.organizationId), at(1));
      await expect(store.paymentAccounts.create(input(p.organizationId), at(2))).rejects.toBeInstanceOf(UniqueViolation);
      await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK' }), at(2));
      await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', bankCode: '10' }), at(3));
      await expect(store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', bankCode: '10' }), at(4))).rejects.toBeInstanceOf(UniqueViolation);
      const archived = await store.paymentAccounts.update(p.organizationId, first.id, first.version, { archived: true }, at(5));
      expect(archived.kind).toBe('updated');
      const second = await store.paymentAccounts.create(input(p.organizationId), at(6));
      expect(second.tail).toBe('4417');
      if (archived.kind !== 'updated') throw new Error('unreachable');
      await expect(store.paymentAccounts.update(p.organizationId, first.id, archived.record.version, { archived: false }, at(7))).rejects.toBeInstanceOf(UniqueViolation);
    });

    it('one live default per kind: a new default clears the old (its version moves); archiving clears it; defaultFor answers the live one', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const a = await store.paymentAccounts.create(input(p.organizationId, { tail: '1111', isDefault: true }), at(1));
      const bank = await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '3333', isDefault: true }), at(1));
      const b = await store.paymentAccounts.create(input(p.organizationId, { tail: '2222', isDefault: true }), at(2));
      expect((await store.paymentAccounts.defaultFor(p.organizationId, 'CARD'))?.id).toBe(b.id);
      expect((await store.paymentAccounts.defaultFor(p.organizationId, 'BANK'))?.id).toBe(bank.id);
      expect(await store.paymentAccounts.getById(p.organizationId, a.id)).toMatchObject({ isDefault: false, version: 2 });
      const back = await store.paymentAccounts.update(p.organizationId, a.id, 2, { isDefault: true }, at(3));
      expect(back).toMatchObject({ kind: 'updated', record: { isDefault: true, version: 3 } });
      expect((await store.paymentAccounts.getById(p.organizationId, b.id))?.isDefault).toBe(false);
      const gone = await store.paymentAccounts.update(p.organizationId, a.id, 3, { archived: true }, at(4));
      expect(gone).toMatchObject({ kind: 'updated', record: { isDefault: false } });
      expect(await store.paymentAccounts.defaultFor(p.organizationId, 'CARD')).toBeNull();
    });

    it('update: stale on another version, not_found elsewhere; label, bankCode and currency change and clear', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bank = await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', label: 'Leumi' }), at(1));
      expect(await store.paymentAccounts.update(p.organizationId, bank.id, 7, { label: 'x' }, at(2))).toMatchObject({ kind: 'stale', record: { version: 1 } });
      const other = await profile(store);
      expect(await store.paymentAccounts.update(other.organizationId, bank.id, 1, { label: 'x' }, at(2))).toEqual({ kind: 'not_found' });
      const changed = await store.paymentAccounts.update(p.organizationId, bank.id, 1, { label: null, bankCode: '10', currency: 'USD' }, at(3));
      expect(changed).toMatchObject({ kind: 'updated', record: { label: null, bankCode: '10', currency: 'USD', version: 2 } });
    });

    it('findByTail answers one live account of the kind, none when two or none share the tail', async () => {
      const store = await makeStore();
      const p = await profile(store);
      expect(await store.paymentAccounts.findByTail(p.organizationId, 'BANK', '9012')).toBeNull();
      const one = await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '9012', bankCode: '12' }), at(1));
      expect((await store.paymentAccounts.findByTail(p.organizationId, 'BANK', '9012'))?.id).toBe(one.id);
      expect(await store.paymentAccounts.findByTail(p.organizationId, 'CARD', '9012')).toBeNull();
      await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '9012', bankCode: '10' }), at(2));
      expect(await store.paymentAccounts.findByTail(p.organizationId, 'BANK', '9012')).toBeNull();
    });

    it('an expense names its account; setPaidWith sets or keeps it; lastPaymentForVendor answers the newest answered one', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const card = await store.paymentAccounts.create(input(p.organizationId), at(1));
      const vendor = (await store.vendors.resolve({ organizationId: p.organizationId, name: `Supplier ${unique()}` }, at(1)))!;
      const base = { organizationId: p.organizationId, amountMinor: 1000n, currency: 'ILS', title: 'x', vendor: vendor.canonicalName, vendorId: vendor.id, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: p.userId, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null } as const;
      const older = await store.expenses.create({ ...base, occurredOn: '2026-10-01', paidWith: 'CASH' }, at(2));
      const named = await store.expenses.create({ ...base, occurredOn: '2026-11-01', paidWith: 'CARD', paymentAccountId: card.id }, at(3));
      expect(named.paymentAccountId).toBe(card.id);
      expect(older.paymentAccountId ?? null).toBeNull();
      await store.expenses.create({ ...base, occurredOn: '2026-11-20' }, at(4));
      expect(await store.expenses.lastPaymentForVendor(p.organizationId, vendor.id)).toEqual({ paidWith: 'CARD', paymentAccountId: card.id });
      const kept = await store.expenses.setPaidWith(p.organizationId, named.id, named.version, 'CARD', at(5));
      expect(kept).toMatchObject({ kind: 'updated', record: { paymentAccountId: card.id } });
      if (kept.kind !== 'updated') throw new Error('unreachable');
      const cleared = await store.expenses.setPaidWith(p.organizationId, named.id, kept.record.version, 'CASH', at(6), undefined, null);
      expect(cleared).toMatchObject({ kind: 'updated', record: { paidWith: 'CASH', paymentAccountId: null } });
    });

    it('a captured payment (a settle) keeps the bank account it names; setPaymentAccount sets and clears it (MUT-1476)', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const bank = await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '0042', bankCode: '12' }), at(1));
      const base = { organizationId: p.organizationId, customerId: null, projectId: null, currency: 'ILS', amountMinor: 5000n, receivedOn: '2026-11-04', method: 'BANK' as const, reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: p.userId, origin: 'CAPTURE' as const, captureSource: null, allocations: [] };
      const named = await store.payments.create({ ...base, paymentAccountId: bank.id }, at(2));
      expect((await store.payments.getById(p.organizationId, named.payment.id))?.paymentAccountId).toBe(bank.id);
      const unnamed = await store.payments.create({ ...base, method: 'CASH' }, at(3));
      expect((await store.payments.getById(p.organizationId, unnamed.payment.id))?.paymentAccountId ?? null).toBeNull();
      const cleared = await store.payments.setPaymentAccount(p.organizationId, named.payment.id, p.userId, named.payment.version, null, at(4));
      expect(cleared).toMatchObject({ kind: 'updated', record: { paymentAccountId: null } });
    });

    it('MUT-2180: a statement read is created with the account it was pressed on (or none); the same file again changes nothing', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const card = await store.paymentAccounts.create(input(p.organizationId, { tail: '7788' }), at(1));
      const upload = (sha: string, paymentAccountId?: string | null) => {
        const id = crypto.randomUUID();
        return store.bankStatementReads.create({ id, organizationId: p.organizationId, uploadedByUserId: null as unknown as string, storageKey: `k/${id}`, fileSha256: sha.padEnd(64, '0'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: new Date(Date.UTC(2027, 2, 1)), at: at(2), ...(paymentAccountId === undefined ? {} : { paymentAccountId }) });
      };
      const sha = `p${unique()}`;
      const pressed = await upload(sha, card.id);
      expect(pressed).toMatchObject({ kind: 'created', record: { status: 'PENDING', paymentAccountId: card.id } });
      const plain = await upload(`q${unique()}`);
      if (plain.kind !== 'created') throw new Error('not created');
      expect(plain.record.paymentAccountId ?? null).toBeNull();
      if (pressed.kind !== 'created') throw new Error('not created');
      const stored = await store.bankStatementReads.get(p.organizationId, pressed.record.id);
      expect(stored?.paymentAccountId).toBe(card.id);
      const again = await upload(sha, null);
      expect(again).toMatchObject({ kind: 'exists', record: { id: pressed.record.id, paymentAccountId: card.id } });
    });

    // ---- MUT-1606 (ADR-488): the printed account and its full transfer details --------------------------------
    const full = { bankName: null, branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: 'IL720125320000000284417' };

    it('MUT-1606: one printed account per profile; moving the mark clears the old one’s full details', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const first = await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '4417', bankCode: '12', transfer: full, onDocuments: true }), at(1));
      expect(first).toMatchObject({ onDocuments: true, branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: 'IL720125320000000284417', bankName: null });
      const second = await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '9001', bankCode: null, transfer: { bankName: 'Bank of Palestine', accountNumber: '1239001' }, onDocuments: true }), at(2));
      expect(second).toMatchObject({ onDocuments: true, bankName: 'Bank of Palestine', accountNumber: '1239001' });
      expect(await store.paymentAccounts.getById(p.organizationId, first.id)).toMatchObject({ onDocuments: false, branchCode: null, accountNumber: null, holderName: null, iban: null, version: 2 });
      const back = await store.paymentAccounts.update(p.organizationId, first.id, 2, { onDocuments: true, transfer: { accountNumber: '284417' } }, at(3));
      expect(back).toMatchObject({ kind: 'updated', record: { onDocuments: true, accountNumber: '284417' } });
      expect(await store.paymentAccounts.getById(p.organizationId, second.id)).toMatchObject({ onDocuments: false, accountNumber: null, bankName: 'Bank of Palestine' });
    });

    it('MUT-1606: archiving or unmarking the printed account clears its mark and full details', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const printed = await store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '4417', bankCode: '12', transfer: full, onDocuments: true }), at(1));
      const unmarked = await store.paymentAccounts.update(p.organizationId, printed.id, printed.version, { onDocuments: false }, at(2));
      expect(unmarked).toMatchObject({ kind: 'updated', record: { onDocuments: false, accountNumber: null, iban: null, tail: '4417', bankCode: '12' } });
      if (unmarked.kind !== 'updated') throw new Error('unreachable');
      const again = await store.paymentAccounts.update(p.organizationId, printed.id, unmarked.record.version, { onDocuments: true, transfer: full }, at(3));
      if (again.kind !== 'updated') throw new Error('unreachable');
      const archived = await store.paymentAccounts.update(p.organizationId, printed.id, again.record.version, { archived: true }, at(4));
      expect(archived).toMatchObject({ kind: 'updated', record: { onDocuments: false, accountNumber: null, holderName: null } });
    });

    it('MUT-1606: full details off the printed account, or on a card, are refused (the CHECKs)', async () => {
      const store = await makeStore();
      const p = await profile(store);
      await expect(store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '4417', bankCode: '12', transfer: full }), at(1))).rejects.toThrow();
      await expect(store.paymentAccounts.create(input(p.organizationId, { kind: 'CARD', tail: '4417', transfer: { bankName: 'Isracard' } }), at(2))).rejects.toThrow();
      await expect(store.paymentAccounts.create(input(p.organizationId, { kind: 'BANK', tail: '1111', bankCode: '12', transfer: full, onDocuments: true }), at(3))).rejects.toThrow();
      expect(await store.paymentAccounts.list(p.organizationId, { includeArchived: true })).toEqual([]);
    });

    it('MUT-2088: a chosen statement day round-trips, null goes back to learning, and 0 or 29 is refused', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const card = await store.paymentAccounts.create(input(p.organizationId), at(1));
      expect(card.statementDay ?? null).toBeNull();
      const chosen = await store.paymentAccounts.update(p.organizationId, card.id, card.version, { statementDay: 28 }, at(2));
      if (chosen.kind !== 'updated') throw new Error('unreachable');
      expect(chosen.record).toMatchObject({ statementDay: 28, version: 2 });
      expect((await store.paymentAccounts.getById(p.organizationId, card.id))?.statementDay).toBe(28);
      const cleared = await store.paymentAccounts.update(p.organizationId, card.id, 2, { statementDay: null }, at(3));
      if (cleared.kind !== 'updated') throw new Error('unreachable');
      expect(cleared.record.statementDay).toBeNull();
      for (const bad of [0, 29]) await expect(store.paymentAccounts.update(p.organizationId, card.id, 3, { statementDay: bad }, at(4))).rejects.toThrow();
      expect((await store.paymentAccounts.getById(p.organizationId, card.id))?.version).toBe(3);
    });

    it('MUT-2088: scheduleReads gives the profile’s DONE, REVIEW and CONFIRMED reads that name an account, newest first, without their rows', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const other = await profile(store);
      const card = await store.paymentAccounts.create(input(p.organizationId), at(1));
      const theirs = await store.paymentAccounts.create(input(other.organizationId), at(1));
      const reading = { kind: 'bank', accountTail: null, statementDate: null, currency: 'ILS', transactions: [], unreadable: [], undecided: [], checks: [] } as never;
      const make = async (organizationId: string, minute: number, finish: 'DONE' | 'FAILED' | 'PENDING', accountId: string | null) => {
        const id = crypto.randomUUID();
        const created = await store.bankStatementReads.create({ id, organizationId, uploadedByUserId: null as unknown as string, storageKey: `k/${id}`, fileSha256: unique().padEnd(64, '0'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: new Date(Date.UTC(2027, 2, 1)), at: at(minute) });
        if (created.kind !== 'created') throw new Error('not created');
        if (finish === 'DONE') await store.bankStatementReads.finish(id, created.record.version, { status: 'DONE', result: reading, pagesDone: 1, pagesTotal: 1 }, at(minute));
        if (finish === 'FAILED') await store.bankStatementReads.finish(id, created.record.version, { status: 'FAILED', failReason: 'UNREADABLE' }, at(minute));
        if (accountId) await store.bankStatementReads.setPaymentAccount(organizationId, id, accountId, at(minute));
        return id;
      };
      const older = await make(p.organizationId, 10, 'DONE', card.id);
      const newer = await make(p.organizationId, 20, 'DONE', card.id);
      await make(p.organizationId, 30, 'FAILED', card.id);
      await make(p.organizationId, 31, 'PENDING', card.id);
      await make(p.organizationId, 32, 'DONE', null);
      await make(other.organizationId, 33, 'DONE', theirs.id);
      const rows = await store.bankStatementReads.scheduleReads(p.organizationId);
      expect(rows.map((r) => r.id)).toEqual([newer, older]);
      expect(rows[0]).toEqual({ id: newer, paymentAccountId: card.id, status: 'DONE', createdAt: at(20), periodTo: null });
      expect(Object.keys(rows[0]!).sort()).toEqual(['createdAt', 'id', 'paymentAccountId', 'periodTo', 'status']);
    });

    it('customers.listRecent (MUT-2163): the newest ACTIVE customers of the profile, newest first, capped', async () => {
      const store = await makeStore();
      const p = await profile(store);
      const other = await profile(store);
      const mk = (organizationId: string, name: string, minute: number) => store.customers.create({ organizationId, name, email: null, phone: null, notes: null, taxId: null }, at(minute));
      const c1 = await mk(p.organizationId, 'One', 1);
      const c2 = await mk(p.organizationId, 'Two', 2);
      const gone = await mk(p.organizationId, 'Gone', 3);
      const c4 = await mk(p.organizationId, 'Four', 4);
      await mk(other.organizationId, 'Elsewhere', 5);
      await store.customers.archive(p.organizationId, gone.id, at(6));
      expect((await store.customers.listRecent(p.organizationId, 10)).map((c) => c.id)).toEqual([c4.id, c2.id, c1.id]);
      expect((await store.customers.listRecent(p.organizationId, 2)).map((c) => c.id)).toEqual([c4.id, c2.id]);
    });
  });
}
