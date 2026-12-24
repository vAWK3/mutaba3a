import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { composeDocument } from '../../issuing/compose.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import { parseSearchTerm, shownNumber, textFound, type SearchHit, type SearchKind, type SearchScope } from '../../search/global-search.js';
import type { LedgerStore } from '../ports.js';
import { FOLD_VECTORS } from './store-contract-document-search.js';
import { at, noAudit } from './tenant-isolation-values.js';
import { cheque, inputs, readyReceipt } from './tenant-isolation-world.js';

type Method = SearchKind | 'quoteDrafts';
const METHODS: readonly Method[] = ['customers', 'suppliers', 'quotes', 'quoteDrafts', 'documents', 'expenses', 'bills', 'cheques', 'projects'];

export async function searchedBook(store: LedgerStore) {
  const slug = randomUUID().slice(0, 12);
  const { user, personalOrganization } = await store.users.create({ email: `find-${slug}@firm.ps`, displayName: 'Owner', passwordHash: 'x', locale: 'ar', personal: { name: 'Studio', slug: `find-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
  const org = personalOrganization.id;
  const make = inputs(org, user.id, 'x');
  let n = 0;
  const customer = (name: string, over: { phone?: string; contactName?: string; taxId?: string } = {}) => store.customers.create({ organizationId: org, name, email: null, phone: null, notes: 'SECRET NOTE', ...over }, at(++n));
  const ids = new Map<string, string>();
  const idOf = async (name: string) => {
    if (!ids.has(name)) ids.set(name, (await customer(name)).id);
    return ids.get(name)!;
  };
  const issue = async (docType: 'TAX_INVOICE' | 'PAYMENT_REQUEST' | 'QUOTE', name: string, over: { net?: bigint; date?: string; line?: string; replaces?: string } = {}) => {
    const documentDate = over.date ?? '2026-12-08';
    const result = await store.issuing.issue(
      make.document(await idOf(name), {
        docType, documentDate, customer: { name }, notes: 'SECRET NOTE',
        composed: composeDocument({ pack: IL_PACK, docType, currency: 'ILS', documentDate, dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: over.line ?? 'Work', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: over.net ?? 100_000n, discountMinor: 0n }] }),
        ...(docType === 'QUOTE' ? { validUntil: '2027-01-08' } : {}),
        ...(over.replaces ? { replacesQuoteId: over.replaces } : {}),
      }),
      at(++n),
    );
    if (result.kind !== 'issued') throw new Error(result.kind);
    return result.document;
  };
  const vendor = async (name: string, registrationNo?: string) => (await store.vendors.resolve({ organizationId: org, name, ...(registrationNo ? { registrationNo } : {}) }, at(++n)))!;
  const expense = (title: string, over: Parameters<typeof make.expense>[0] = {}) => store.expenses.create(make.expense({ title, notes: 'SECRET NOTE', ...over }), at(++n));
  const bill = async (vendorId: string, over: Parameters<typeof make.bill>[1] = {}) => {
    const made = await store.bills.create(make.bill(vendorId, { notes: 'SECRET NOTE', ...over }), at(++n), noAudit);
    if (made.kind !== 'created') throw new Error(made.kind);
    return made.bill;
  };
  return { org, user: user.id, make, customer, issue, vendor, expense, bill, at: () => at(++n) };
}

const label = (h: SearchHit): string => [h.name, h.detail, shownNumber(h)].filter((x) => x !== null).join(' | ');

/** MUT-2546: `store.search`, the same on the memory store and Postgres, held to search/global-search.ts. */
export function describeLedgerStoreSearchContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore search contract (MUT-2546)`, () => {
    const hits = (store: LedgerStore, method: Method, scopes: string | SearchScope[], q: string, limit = 50) => {
      const term = parseSearchTerm(q);
      return term ? store.search[method](typeof scopes === 'string' ? [{ organizationId: scopes }] : scopes, term, limit) : Promise.resolve([]);
    };
    const found = async (store: LedgerStore, method: Method, scopes: string | SearchScope[], q: string, limit?: number) => (await hits(store, method, scopes, q, limit)).map(label);

    it('customers: name, contact, phone in any spacing or +972, and a registration number’s start', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      await b.customer('أحمد الخطيب', { phone: '+972 54-123 4567', taxId: '514321098' });
      await b.customer('Dana Khoury', { contactName: 'Rima Saleh', phone: '٠٥٢ ٩٩٩ ٨٨٧٧' });
      await b.customer('שרה לוי');
      const only = (q: string) => found(store, 'customers', b.org, q);
      for (const q of ['احمد', 'أَحْمَد', '0541234567', '+972541234567', '00972 54 123 4567', '٠٥٤١٢٣٤٥٦٧', '123-4567', '5143', '514321098']) expect([q, await only(q)]).toEqual([q, ['أحمد الخطيب']]);
      for (const q of ['KHOURY', 'rima', '052-999-8877', '+972529998877']) expect([q, await only(q)]).toEqual([q, ['Dana Khoury']]);
      expect(await only('שרה')).toEqual(['שרה לוי']);
      for (const q of ['4321098', 'SECRET', 'd', '1']) expect([q, await only(q)]).toEqual([q, []]);
    });

    it('folds as the shared vectors say; %, _ and quotes are ordinary characters', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      const names = [...new Set([...FOLD_VECTORS.text.map((v) => v.in), 'Save 100% Ltd', 'a_b\t  c', 'AXB c', "O'Brien \\ Sons"])].filter((x) => x.trim() !== '');
      for (const x of names) await b.customer(x);
      for (const q of [...FOLD_VECTORS.text.flatMap((v) => [v.in, v.out]), '100%', 'a_b c', '%_%', '%%', "o'brien", '\\ sons', "'; DROP TABLE customers; --"]) {
        const term = parseSearchTerm(q);
        const expected = term ? names.filter((x) => textFound(term, [x])) : [];
        expect([q, (await hits(store, 'customers', b.org, q, 100)).map((h) => h.name).sort()]).toEqual([q, expected.sort()]);
      }
    });

    it('people and projects: the closest name first, then by name; cut at the limit', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      for (const x of ['Al Noor', 'Noor Trading', 'Noor', 'Noor Books']) await b.customer(x);
      expect(await found(store, 'customers', b.org, 'noor')).toEqual(['Noor', 'Noor Books', 'Noor Trading', 'Al Noor']);
      expect(await found(store, 'customers', b.org, 'noor', 2)).toEqual(['Noor', 'Noor Books']);
      const c = await b.customer('Gulf Hotels');
      await store.projects.create({ organizationId: b.org, customerId: c.id, name: 'Website', currency: 'ILS' }, b.at());
      expect(await found(store, 'projects', b.org, 'web')).toEqual(['Website | Gulf Hotels']);
      expect(await found(store, 'projects', b.org, 'gulf')).toEqual([]);
    });

    it('suppliers: any of their names; an accountant’s only with a receipted expense or an open bill', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      const [gulf, paz, unseen] = [await b.vendor('Gulf Feed', '512345678'), await b.vendor('Feed Paz'), await b.vendor('Feed Unseen')];
      await store.vendors.learnName(b.org, gulf.id, 'علف الخليج', b.at());
      await b.bill(gulf.id);
      const e = await b.expense('Fuel', { vendorId: paz.id });
      await b.expense('No receipt', { vendorId: unseen.id });
      await readyReceipt(store, b.org, b.make.receipt(e.id));
      expect(await found(store, 'suppliers', b.org, 'علف')).toEqual(['Gulf Feed']);
      expect(await found(store, 'suppliers', b.org, '5123')).toEqual(['Gulf Feed']);
      expect(await found(store, 'suppliers', b.org, 'feed')).toEqual(['Feed Paz', 'Feed Unseen', 'Gulf Feed']);
      expect(await found(store, 'suppliers', [{ organizationId: b.org, withReceipt: true }], 'feed')).toEqual(['Feed Paz', 'Gulf Feed']);
    });

    it('documents: the customer, the number as stored and as shown, the exact total; newest first, never a quote', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      await b.issue('TAX_INVOICE', 'Acme', { date: '2026-12-01' });
      await b.issue('TAX_INVOICE', 'Acme', { date: '2026-12-02', net: 200_000n });
      await b.issue('PAYMENT_REQUEST', 'Acme', { date: '2026-12-03', net: 300_000n });
      await b.issue('QUOTE', 'Acme', { date: '2026-12-04' });
      const all = await hits(store, 'documents', b.org, 'acme');
      expect(all.map((h) => [h.docType, h.on])).toEqual([['PAYMENT_REQUEST', '2026-12-03'], ['TAX_INVOICE', '2026-12-02'], ['TAX_INVOICE', '2026-12-01']]);
      expect(await found(store, 'documents', b.org, 'PR-0001')).toEqual(['Acme | PR-0001']);
      for (const q of ['1180', '1,180.00', '₪1,180', '١١٨٠']) expect([q, (await hits(store, 'documents', b.org, q)).map((h) => h.on)]).toEqual([q, ['2026-12-01']]);
      for (const q of ['118', 'SECRET']) expect(await found(store, 'documents', b.org, q)).toEqual([]);
    });

    it('quotes: one row per negotiation, its latest round, by any round’s number, a line or the amount', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      for (let i = 0; i < 9; i++) await b.issue('QUOTE', 'Filler', { net: 1_000n });
      const first = await b.issue('QUOTE', 'Gulf Hotels', { net: 500_000n, line: 'Website and booking' });
      await b.issue('QUOTE', 'Gulf Hotels', { net: 460_000n, line: 'Website', replaces: first.id });
      const row = ['Gulf Hotels | Website | QT-0011'];
      for (const q of ['gulf', 'website', '10', 'QT-0010', '11', '5428']) expect([q, await found(store, 'quotes', b.org, q)]).toEqual([q, row]);
      expect((await hits(store, 'quotes', b.org, 'gulf'))[0]!.round).toBe(2);
      expect(await found(store, 'quotes', b.org, '5900')).toEqual([]);
      expect(await found(store, 'documents', b.org, 'gulf')).toEqual([]);
    });

    it('quote drafts: the title, the customer, the amount', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      const c = await b.customer('Dana Khoury');
      const draft = { organizationId: b.org, replacesQuoteId: null, currency: 'ILS', validUntil: null, body: { notes: 'SECRET NOTE' }, createdByUserId: b.user };
      await store.quoteDrafts.create({ ...draft, id: randomUUID(), customerId: c.id, title: 'Branding', grossMinor: 250_000n, createdAt: b.at() });
      await store.quoteDrafts.create({ ...draft, id: randomUUID(), customerId: null, title: 'Branding too', grossMinor: null, createdAt: b.at() });
      expect(await found(store, 'quoteDrafts', b.org, 'brand')).toEqual(['Branding too', 'Dana Khoury | Branding']);
      for (const q of ['khoury', '2500']) expect(await found(store, 'quoteDrafts', b.org, q)).toEqual(['Dana Khoury | Branding']);
      expect(await found(store, 'quoteDrafts', b.org, 'secret')).toEqual([]);
    });

    it('expenses: title, supplier, amount; a person’s own, the receipted ones, and never a deleted one', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      const other = await searchedBook(store);
      const paz = await b.vendor('Paz');
      const mine = await b.expense('Diesel', { vendorId: paz.id, vendor: 'PAZ LTD', amountMinor: 12_345n, occurredOn: '2026-12-02' });
      await b.expense('Diesel for the van', { occurredOn: '2026-12-03', createdByUserId: other.user });
      const gone = await b.expense('Diesel deleted');
      await store.expenses.softDelete(b.org, gone.id, b.at(), 'unlink');
      expect(await found(store, 'expenses', b.org, 'diesel')).toEqual(['Diesel for the van', 'Paz | Diesel']);
      for (const q of ['paz', '123.45']) expect(await found(store, 'expenses', b.org, q)).toEqual(['Paz | Diesel']);
      expect(await found(store, 'expenses', [{ organizationId: b.org, createdByUserId: b.user }], 'diesel')).toEqual(['Paz | Diesel']);
      expect(await found(store, 'expenses', [{ organizationId: b.org, withReceipt: true }], 'diesel')).toEqual([]);
      await readyReceipt(store, b.org, b.make.receipt(mine.id));
      expect(await found(store, 'expenses', [{ organizationId: b.org, withReceipt: true }], 'diesel')).toEqual(['Paz | Diesel']);
      expect(await found(store, 'expenses', b.org, 'secret')).toEqual([]);
    });

    it('bills: title, supplier, reference, amount', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      const v = await b.vendor('Landlord');
      await b.bill(v.id, { title: 'Office rent', reference: 'INV-7788', grossMinor: 117_000n });
      for (const q of ['rent', 'landlord', 'inv-7788', '7788', '1170']) expect([q, await found(store, 'bills', b.org, q)]).toEqual([q, ['Landlord | Office rent | INV-7788']]);
      for (const q of ['77', 'secret']) expect(await found(store, 'bills', b.org, q)).toEqual([]);
    });

    it('cheques: the number with or without its zeros, its start, the amount, either side', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      const c = await b.customer('Hadad Farm');
      const v = await b.vendor('Gulf Feed');
      await store.payments.create(b.make.payment({ customerId: c.id, method: 'CHEQUE', amountMinor: 400_000n, cheque: cheque({ number: '0001182', drawerName: 'Drawer Co', maturityOn: '2026-12-28' }) }), b.at());
      const owed = await b.bill(v.id, { grossMinor: 50_000n });
      const paid = await store.bills.recordPayment({ organizationId: b.org, currency: 'ILS', amountMinor: 50_000n, paidOn: '2026-12-08', method: 'CHEQUE', reference: null, notes: null, allocations: [{ billId: owed.id, amountMinor: 50_000n }], vendorId: v.id, createdByUserId: b.user, requestId: null, clientRequestKey: null, cheque: cheque({ number: '77', drawerName: null }) }, b.at(), noAudit);
      expect(paid.kind).toBe('recorded');
      for (const q of ['1182', '0001182', '118', '١١٨٢', 'hadad', 'drawer', '4000']) expect([q, await found(store, 'cheques', b.org, q)]).toEqual([q, ['Hadad Farm | 0001182']]);
      for (const q of ['77', 'gulf', '500']) expect([q, await found(store, 'cheques', b.org, q)]).toEqual([q, ['Gulf Feed | 77']]);
      for (const q of ['11', '182']) expect([q, await found(store, 'cheques', b.org, q)]).toEqual([q, []]);
    });

    it('answers only for the profiles named, each by its own scope, in one order', async () => {
      const store = await makeStore();
      const [a, b] = [await searchedBook(store), await searchedBook(store)];
      for (const [x, day] of [[a, '01'], [b, '02'], [a, '03']] as const) await x.expense(`Shared ${day}`, { occurredOn: `2026-12-${day}` });
      for (const x of [a, b]) await x.customer('Shared');
      const both = [{ organizationId: a.org }, { organizationId: b.org }];
      expect(await found(store, 'expenses', both, 'shared')).toEqual(['Shared 03', 'Shared 02', 'Shared 01']);
      expect(await found(store, 'expenses', both, 'shared', 2)).toEqual(['Shared 03', 'Shared 02']);
      expect(await found(store, 'expenses', [{ organizationId: a.org, createdByUserId: b.user }, { organizationId: b.org }], 'shared')).toEqual(['Shared 02']);
      expect((await hits(store, 'customers', both, 'shared')).map((h) => h.organizationId).sort()).toEqual([a.org, b.org].sort());
      for (const method of METHODS) {
        expect(await found(store, method, [], 'shared')).toEqual([]);
        expect(await found(store, method, randomUUID(), 'shared')).toEqual([]);
      }
    });

    it('what a customer owes and what is to pay a supplier, per currency, only in their own profile', async () => {
      const store = await makeStore();
      const b = await searchedBook(store);
      const [c, v] = [await b.customer('Dana'), await b.vendor('Gulf Feed')];
      const owed = (over: object = {}) => store.receivables.createAdjustment({ ...b.make.owed(c.id), ...over }, b.at());
      await owed();
      await owed({ grossMinor: 5_000n, netMinor: 5_000n });
      await owed({ currency: 'USD' });
      await owed({ postingDate: '2027-06-01', dueDate: '2027-06-01' });
      await b.bill(v.id);
      const asOf = '2026-12-08';
      expect(await store.search.owedBy([{ organizationId: b.org, id: c.id, asOf }])).toEqual([{ organizationId: b.org, id: c.id, currency: 'ILS', minor: 15_000n }, { organizationId: b.org, id: c.id, currency: 'USD', minor: 10_000n }]);
      expect(await store.search.toPayTo([{ organizationId: b.org, id: v.id }])).toEqual([{ organizationId: b.org, id: v.id, currency: 'ILS', minor: 20_000n }]);
      const other = await searchedBook(store);
      expect(await store.search.owedBy([{ organizationId: other.org, id: c.id, asOf }])).toEqual([]);
      expect(await store.search.toPayTo([{ organizationId: other.org, id: v.id }])).toEqual([]);
      expect(await store.search.owedBy([])).toEqual([]);
    });
  });
}
