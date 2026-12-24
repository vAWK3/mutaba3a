import { describe, expect, it } from 'vitest';
import type { BillFilter, CreateBillInput, CreateExpenseInput, ExpenseFilter, LedgerStore, Organization, ReceivableFilter } from '../ports.js';
import { amountRangeOf, listSearchOf } from '../../search/list-search.js';

/**
 * MUT-1988 storage contract: the search, `paidWith`, supplier and amount-range filters of the expense and receivable
 * lists, and the receivables' bounded count. Memory and Postgres answer the same.
 */
export function describeListSearchContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 9, 11, 10, 0, 0, ms));
  const page = { limit: 100, cursor: null };

  async function world(store: LedgerStore) {
    const a: Organization = await store.organizations.create({ name: 'A', slug: `a-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const expense = (over: Partial<CreateExpenseInput> = {}): CreateExpenseInput => ({
      organizationId: a.id,
      occurredOn: '2026-10-05',
      amountMinor: 12_345n,
      currency: 'ILS',
      title: null,
      vendor: null,
      categoryId: null,
      customerId: null,
      projectId: null,
      notes: null,
      vatTreatment: null,
      vatRateBasisPoints: null,
      netMinor: null,
      vatMinor: null,
      allocationNumber: null,
      createdByUserId: user.id,
      ...over,
    });
    const titles = async (filter: ExpenseFilter) => (await store.expenses.list(a.id, filter, page)).items.map((e) => e.title ?? e.vendor ?? e.notes).sort();
    return { a, user, expense, titles };
  }

  describe(`${name} LedgerStore expense search contract (MUT-1988)`, () => {
    it('matches the title, notes, the vendor as typed and the supplier name, case-insensitively, in any script', async () => {
      const store = await makeStore();
      const w = await world(store);
      const supplier = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Carmel Print' }, at(0)))!;
      await store.expenses.create(w.expense({ title: 'Printer toner' }), at(1));
      await store.expenses.create(w.expense({ title: 'Lunch', notes: 'with the TONER rep' }), at(2));
      await store.expenses.create(w.expense({ title: 'Paper', vendor: 'carmel print ltd', vendorId: null }), at(3));
      await store.expenses.create(w.expense({ title: 'Ink', vendor: 'x', vendorId: supplier.id }), at(4));
      await store.expenses.create(w.expense({ title: 'مصاريف مكتب' }), at(5));
      await store.expenses.create(w.expense({ title: 'הוצאות משרד' }), at(6));
      await store.expenses.create(w.expense({ title: 'Unrelated' }), at(7));
      expect(await w.titles({ search: listSearchOf('toner')! })).toEqual(['Lunch', 'Printer toner']);
      expect(await w.titles({ search: listSearchOf('Carmel')! })).toEqual(['Ink', 'Paper']);
      expect(await w.titles({ search: listSearchOf('مكتب')! })).toEqual(['مصاريف مكتب']);
      expect(await w.titles({ search: listSearchOf('משרד')! })).toEqual(['הוצאות משרד']);
    });

    it('reads a supplier by its name key: tashkeel and hamza forms are folded', async () => {
      const store = await makeStore();
      const w = await world(store);
      const supplier = (await store.vendors.resolve({ organizationId: w.a.id, name: 'مكتبة الأمل' }, at(0)))!;
      await store.expenses.create(w.expense({ title: 'Books', vendor: 'مكتبة الأمل', vendorId: supplier.id }), at(1));
      await store.expenses.create(w.expense({ title: 'Other' }), at(2));
      expect(await w.titles({ search: listSearchOf('مَكْتَبَة')! })).toEqual(['Books']);
      expect(await w.titles({ search: listSearchOf('الامل')! })).toEqual(['Books']);
    });

    it('reads an amount typed with or without separators, Western or Arabic-Indic digits, and keeps `%` and `_` literal', async () => {
      const store = await makeStore();
      const w = await world(store);
      await store.expenses.create(w.expense({ title: 'Fee', amountMinor: 125_000n }), at(1));
      await store.expenses.create(w.expense({ title: '100% cotton' }), at(2));
      await store.expenses.create(w.expense({ title: 'snake_case' }), at(3));
      await store.expenses.create(w.expense({ title: 'Plain text' }), at(4));
      for (const q of ['1250', '1,250.00', '١٢٥٠']) expect(await w.titles({ search: listSearchOf(q)! }), q).toEqual(['Fee']);
      expect(await w.titles({ search: listSearchOf('%')! })).toEqual(['100% cotton']);
      expect(await w.titles({ search: listSearchOf('_')! })).toEqual(['snake_case']);
      expect(await w.titles({ search: listSearchOf('100%')! })).toEqual(['100% cotton']);
    });

    it('filters by how it was paid (any of several), by supplier and by an amount range in one currency, and combines them', async () => {
      const store = await makeStore();
      const w = await world(store);
      const s1 = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Supplier One' }, at(0)))!;
      await store.expenses.create(w.expense({ title: 'cash small', paidWith: 'CASH', amountMinor: 1_000n, vendorId: s1.id }), at(1));
      await store.expenses.create(w.expense({ title: 'card mid', paidWith: 'CARD', amountMinor: 5_000n, vendorId: s1.id }), at(2));
      await store.expenses.create(w.expense({ title: 'bank big', paidWith: 'BANK', amountMinor: 90_000n }), at(3));
      await store.expenses.create(w.expense({ title: 'unanswered', amountMinor: 5_000n }), at(4));
      await store.expenses.create(w.expense({ title: 'usd', currency: 'USD', paidWith: 'CARD', amountMinor: 5_000n }), at(5));
      expect(await w.titles({ paidWith: ['CASH', 'BANK'] })).toEqual(['bank big', 'cash small']);
      expect(await w.titles({ vendorId: s1.id })).toEqual(['card mid', 'cash small']);
      expect(await w.titles({ currency: 'ILS', amountRange: amountRangeOf({ currency: 'ILS', amountMin: '10.00', amountMax: '50.00' }) })).toEqual(['card mid', 'cash small', 'unanswered']);
      expect(await w.titles({ currency: 'ILS', amountRange: amountRangeOf({ currency: 'ILS', amountMin: '50.00' }) })).toEqual(['bank big', 'card mid', 'unanswered']);
      expect(await w.titles({ currency: 'ILS', paidWith: ['CARD'], vendorId: s1.id, amountRange: amountRangeOf({ currency: 'ILS', amountMax: '50.00' }), search: listSearchOf('mid')! })).toEqual(['card mid']);
    });

    it('pages stay stable with a search: every row once, in order, and the counts agree with the pages', async () => {
      const store = await makeStore();
      const w = await world(store);
      for (let i = 0; i < 7; i++) await store.expenses.create(w.expense({ title: `Invoice ${i}`, occurredOn: i % 2 ? '2026-10-05' : '2026-10-06' }), at(i + 1));
      await store.expenses.create(w.expense({ title: 'Other' }), at(20));
      const filter: ExpenseFilter = { search: listSearchOf('invoice')! };
      const seen: string[] = [];
      let cursor = null as Awaited<ReturnType<typeof store.expenses.list>>['nextCursor'];
      do {
        const p = await store.expenses.list(w.a.id, filter, { limit: 3, cursor });
        seen.push(...p.items.map((e) => e.id));
        cursor = p.nextCursor;
      } while (cursor);
      expect(new Set(seen).size).toBe(7);
      expect(seen).toHaveLength(7);
      expect((await store.expenses.totalsByCurrency(w.a.id, filter)).reduce((n, t) => n + t.count, 0)).toBe(7);
    });
  });

  describe(`${name} LedgerStore receivable search contract (MUT-1988)`, () => {
    async function owedWorld(store: LedgerStore) {
      const a: Organization = await store.organizations.create({ name: 'A', slug: `a-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const { user } = await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
      const haddad = await store.customers.create({ organizationId: a.id, name: 'Haddad Law', email: null, phone: null, notes: null }, at(0));
      const arabic = await store.customers.create({ organizationId: a.id, name: 'شركة الأمل', email: null, phone: null, notes: null }, at(0));
      const owe = (customerId: string, title: string | null, grossMinor: bigint, postingDate = '2026-10-08', currency = 'ILS') =>
        store.receivables.createAdjustment({ organizationId: a.id, customerId, projectId: null, currency, netMinor: grossMinor, vatMinor: 0n, grossMinor, vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title, dueDate: '2026-11-15', postingDate, postedAt: at(20), createdByUserId: user.id, requestId: null }, at(20));
      return { a, haddad, arabic, owe };
    }

    it('searches the title, the customer name and the gross, filters by posting date and gross range, and counts to a cap', async () => {
      const store = await makeStore();
      const w = await owedWorld(store);
      await w.owe(w.haddad.id, 'Consult', 300_000n, '2026-10-08');
      await w.owe(w.haddad.id, null, 50_000n, '2026-11-02');
      await w.owe(w.arabic.id, 'Retainer 100%', 10_000n, '2026-09-30');
      await w.owe(w.arabic.id, 'Plain', 10_000n, '2026-10-01', 'USD');
      const titles = async (filter: ReceivableFilter) => (await store.receivables.list(w.a.id, filter, page)).items.map((r) => r.title ?? '-').sort();
      expect(await titles({ search: listSearchOf('haddad')! })).toEqual(['-', 'Consult']);
      expect(await titles({ search: listSearchOf('الأمل')! })).toEqual(['Plain', 'Retainer 100%']);
      expect(await titles({ search: listSearchOf('consult')! })).toEqual(['Consult']);
      expect(await titles({ search: listSearchOf('٣٠٠٠')! })).toEqual(['Consult']);
      expect(await titles({ search: listSearchOf('%')! })).toEqual(['Retainer 100%']);
      expect(await titles({ postedFrom: '2026-10-01', postedTo: '2026-10-31' })).toEqual(['Consult', 'Plain']);
      expect(await titles({ currency: 'ILS', amountRange: amountRangeOf({ currency: 'ILS', amountMin: '100.00', amountMax: '600.00' }) })).toEqual(['-', 'Retainer 100%']);
      expect(await titles({ search: listSearchOf('haddad')!, status: 'OPEN', currency: 'ILS' })).toEqual(['-', 'Consult']);
      expect(await store.receivables.count(w.a.id, { search: listSearchOf('haddad')! }, 9999)).toBe(2);
      expect(await store.receivables.count(w.a.id, {}, 3)).toBe(3);
      expect(await store.receivables.count(w.a.id, { currency: 'EUR' }, 9999)).toBe(0);
    });
  });

  describe(`${name} LedgerStore supplier summaries contract (MUT-1990)`, () => {
    it('lists live-expense suppliers with count and last date, newest first, paged without gaps or repeats, scoped to the profile and the caller', async () => {
      const store = await makeStore();
      const w = await world(store);
      const other = await world(store);
      const { user: second } = await store.users.create({ email: `q-${unique()}@firm.ps`, displayName: 'Omar', passwordHash: 'x', locale: 'en', organizationId: w.a.id, personal: { name: 'P2', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
      const make = async (n: string, org = w.a.id) => (await store.vendors.resolve({ organizationId: org, name: n }, at(0)))!;
      const alpha = await make('Alpha Supplies');
      const beta = await make('Beta Print');
      const gamma = await make('Gamma Ltd');
      const tie1 = await make('Tie One');
      const tie2 = await make('Tie Two');
      await make('Never Used');
      const foreign = await make('Foreign Co', other.a.id);
      await store.expenses.create(w.expense({ title: 'a1', vendorId: alpha.id, occurredOn: '2026-10-01' }), at(1));
      await store.expenses.create(w.expense({ title: 'a2', vendorId: alpha.id, occurredOn: '2026-10-09' }), at(2));
      await store.expenses.create(w.expense({ title: 'b1', vendorId: beta.id, occurredOn: '2026-10-05', createdByUserId: second.id }), at(3));
      const deleted = await store.expenses.create(w.expense({ title: 'g1', vendorId: gamma.id, occurredOn: '2026-10-20' }), at(4));
      await store.expenses.softDelete(w.a.id, deleted.id, at(5), 'unlink');
      await store.expenses.create(w.expense({ title: 't1', vendorId: tie1.id, occurredOn: '2026-09-01' }), at(6));
      await store.expenses.create(w.expense({ title: 't2', vendorId: tie2.id, occurredOn: '2026-09-01' }), at(7));
      await store.expenses.create(w.expense({ title: 'typed only', vendor: 'Typed Only', vendorId: null, occurredOn: '2026-10-30' }), at(8));
      await store.expenses.create(other.expense({ title: 'f1', vendorId: foreign.id, occurredOn: '2026-10-30' }), at(9));

      const everything = await store.expenses.supplierSummaries(w.a.id, {}, { limit: 100, cursor: null, nameKey: null });
      expect(everything.nextCursor).toBeNull();
      expect(everything.items.map((s) => [s.name, s.expenseCount, s.lastOccurredOn])).toEqual([
        ['Alpha Supplies', 2, '2026-10-09'],
        ['Beta Print', 1, '2026-10-05'],
        ...[tie1, tie2].sort((x, y) => (x.id < y.id ? 1 : -1)).map((v) => [v.canonicalName, 1, '2026-09-01']),
      ]);

      const seen: string[] = [];
      let cursor = null as Awaited<ReturnType<typeof store.expenses.supplierSummaries>>['nextCursor'];
      do {
        const p = await store.expenses.supplierSummaries(w.a.id, {}, { limit: 1, cursor, nameKey: null });
        seen.push(...p.items.map((s) => s.vendorId));
        cursor = p.nextCursor;
      } while (cursor);
      expect(seen).toEqual(everything.items.map((s) => s.vendorId));

      // A submitter counts only their own rows; an unknown supplier of theirs is absent.
      const own = await store.expenses.supplierSummaries(w.a.id, { createdByUserId: second.id }, { limit: 100, cursor: null, nameKey: null });
      expect(own.items.map((s) => [s.name, s.expenseCount])).toEqual([['Beta Print', 1]]);
      expect((await store.expenses.supplierSummaries(w.a.id, { withReceipt: true }, { limit: 100, cursor: null, nameKey: null })).items).toEqual([]);

      // MUT-2551: the Suppliers list's reads: every vendor with its name keys, and live spend per vendor and currency in a range.
      const vendors = await store.vendors.listWithNames(w.a.id);
      expect(vendors.map((v) => v.canonicalName).sort()).toEqual(['Alpha Supplies', 'Beta Print', 'Gamma Ltd', 'Never Used', 'Tie One', 'Tie Two']);
      expect(vendors.every((v) => v.nameKeys.length > 0)).toBe(true);
      await store.expenses.create(w.expense({ title: 'usd', vendorId: alpha.id, occurredOn: '2026-10-02', currency: 'USD' }), at(10));
      const spent = async (filter: Parameters<typeof store.expenses.spentByVendor>[1]) => (await store.expenses.spentByVendor(w.a.id, filter)).map((s) => [s.vendorId, s.currency, s.count]).sort((x, y) => (`${x}` < `${y}` ? -1 : 1));
      const sorted = (rows: unknown[][]) => rows.sort((x, y) => (`${x}` < `${y}` ? -1 : 1));
      expect(await spent({ from: '2026-10-01', to: '2026-10-31' })).toEqual(sorted([[alpha.id, 'ILS', 2], [alpha.id, 'USD', 1], [beta.id, 'ILS', 1]]));
      expect(await spent({ createdByUserId: second.id })).toEqual([[beta.id, 'ILS', 1]]);
      expect(await spent({ withReceipt: true })).toEqual([]);
    });

    it('searches by name key: case, tashkeel, hamza forms and a legal suffix fold; punctuation never acts as a wildcard', async () => {
      const store = await makeStore();
      const w = await world(store);
      const make = async (n: string) => (await store.vendors.resolve({ organizationId: w.a.id, name: n }, at(0)))!;
      for (const [i, n] of ['مكتبة الأمل', 'Carmel Print Ltd', 'שמש בע"מ', '100% Cotton', 'Snake_Case'].entries()) {
        const v = await make(n);
        await store.expenses.create(w.expense({ title: n, vendorId: v.id }), at(i + 1));
      }
      const names = async (q: string) => (await store.expenses.supplierSummaries(w.a.id, {}, { limit: 100, cursor: null, nameKey: listSearchOf(q)!.nameKey })).items.map((s) => s.name);
      expect(await names('مَكْتَبَة')).toEqual(['مكتبة الأمل']);
      expect(await names('الامل')).toEqual(['مكتبة الأمل']);
      expect(await names('CARMEL print')).toEqual(['Carmel Print Ltd']);
      expect(await names('carmel print ltd')).toEqual(['Carmel Print Ltd']);
      expect(await names('שמש')).toEqual(['שמש בע"מ']);
      // Punctuation is ignored by the name key, so `%` and `_` never act as wildcards: a punctuation-only term has no key.
      expect(listSearchOf('%')!.nameKey).toBe('');
      expect(await names('cotton')).toEqual(['100% Cotton']);
      expect(await names('nothing')).toEqual([]);
    });
  });
  describe(`${name} LedgerStore bill search contract (MUT-2014)`, () => {
    const noAudit = () => [];
    async function billWorld(store: LedgerStore) {
      const w = await world(store);
      const carmel = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Carmel Print' }, at(0)))!;
      const amal = (await store.vendors.resolve({ organizationId: w.a.id, name: 'مكتبة الأمل' }, at(0)))!;
      const bill = (over: Partial<CreateBillInput> = {}): CreateBillInput => ({
        organizationId: w.a.id,
        vendorId: carmel.id,
        vendor: 'Carmel Print',
        currency: 'ILS',
        grossMinor: 125_000n,
        vatTreatment: null,
        vatRateBasisPoints: null,
        netMinor: null,
        vatMinor: null,
        issueDate: '2026-10-01',
        dueDate: '2026-10-31',
        title: null,
        reference: null,
        notes: null,
        categoryId: null,
        createdByUserId: w.user.id,
        receiptId: null,
        ...over,
      });
      const create = async (over: Partial<CreateBillInput>, ms: number) => {
        const r = await store.bills.create(bill(over), at(ms), noAudit);
        if (r.kind !== 'created') throw new Error(r.kind);
        return r.bill;
      };
      const titles = async (filter: BillFilter) => (await store.bills.list(w.a.id, filter, page)).items.map((b) => b.title).sort();
      return { ...w, carmel, amal, create, titles };
    }

    it('matches the title, reference, notes, the supplier as typed, its name and name key, or the gross', async () => {
      const store = await makeStore();
      const w = await billWorld(store);
      await w.create({ title: 'Toner', reference: 'INV-4471' }, 1);
      await w.create({ title: 'Paper', notes: 'monthly PAPER run', grossMinor: 30_000n }, 2);
      await w.create({ title: 'Books', vendorId: w.amal.id, vendor: 'مكتبة الأمل', grossMinor: 9_900n }, 3);
      await w.create({ title: '100% cotton', grossMinor: 4_000n }, 4);
      expect(await w.titles({ search: listSearchOf('carmel')! })).toEqual(['100% cotton', 'Paper', 'Toner']);
      expect(await w.titles({ search: listSearchOf('inv-4471')! })).toEqual(['Toner']);
      expect(await w.titles({ search: listSearchOf('paper')! })).toEqual(['Paper']);
      expect(await w.titles({ search: listSearchOf('الامل')! })).toEqual(['Books']);
      expect(await w.titles({ search: listSearchOf('١٢٥٠')! })).toEqual(['Toner']);
      expect(await w.titles({ search: listSearchOf('%')! })).toEqual(['100% cotton']);
    });

    it('filters by status, category and an amount range in one currency, combined with the search; counts agree with the pages', async () => {
      const store = await makeStore();
      const w = await billWorld(store);
      const cat = await store.expenseCategories.create(w.a.id, { name: 'Printing', color: null }, at(0));
      await w.create({ title: 'small', grossMinor: 1_000n, categoryId: cat.id }, 1);
      await w.create({ title: 'mid', grossMinor: 5_000n, categoryId: cat.id }, 2);
      await w.create({ title: 'big', grossMinor: 90_000n }, 3);
      await w.create({ title: 'usd', currency: 'USD', grossMinor: 5_000n }, 4);
      expect(await w.titles({ categoryId: cat.id })).toEqual(['mid', 'small']);
      expect(await w.titles({ currency: 'ILS', amountRange: amountRangeOf({ currency: 'ILS', amountMin: '10.00', amountMax: '50.00' }) })).toEqual(['mid', 'small']);
      expect(await w.titles({ status: 'OPEN', currency: 'ILS', categoryId: cat.id, amountRange: amountRangeOf({ currency: 'ILS', amountMin: '20.00' }), search: listSearchOf('carmel')! })).toEqual(['mid']);
      expect(await store.bills.count(w.a.id, { search: listSearchOf('carmel')! }, 9999)).toBe(4);
      expect(await store.bills.count(w.a.id, { search: listSearchOf('carmel')! }, 2)).toBe(2);
      expect(await store.bills.count(w.a.id, { currency: 'USD' }, 9999)).toBe(1);
    });
  });
}
