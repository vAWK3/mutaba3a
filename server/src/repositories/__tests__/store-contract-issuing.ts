import { walkInSalesCustomerIdOf } from '../../customers/walk-in.js';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { composeDocument, type ComposeInput } from '../../issuing/compose.js';
import { documentsDue } from '../../issuing/documents-due.js';
import { grantedAllocator } from '../../issuing/allocation-grant.js';
import { buildStatement } from '../../statements/build.js';
import { ledgerEntries } from '../../statements/lines.js';
import { summarizePeriod } from '../../statements/period.js';
import type { IssueDocumentInput, LedgerStore, Organization } from '../ports.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';

const ISSUER_DEFAULTS = { country: 'IL', vatIdScheme: 'IL_TAX_ID', ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, accent: null, signLine: false, signerName: null, defaultDocumentsPreference: 'ON_PAYMENT' as const };

/** MUT-568 (ADR-260) storage contract: issued documents, gap-free numbers, their ledger rows, copies and gaps. */
export function describeLedgerStoreIssuingContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 10, 22, 10, 0, 0, ms));
  const shekels = (n: number): bigint => BigInt(Math.round(n * 100));
  const org = (store: LedgerStore, label = 'Firm'): Promise<Organization> =>
    store.organizations.create({ name: label, slug: `${label.toLowerCase()}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });

  async function world(store: LedgerStore) {
    const a = await org(store, 'A');
    const b = await org(store, 'B');
    const { user } = await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'Basel', passwordHash: 'x', locale: 'en', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const customer = await store.customers.create({ organizationId: a.id, name: 'Acme Digital Ltd.', email: null, phone: null, notes: null }, at(0));
    const other = await store.customers.create({ organizationId: a.id, name: 'Galil Services', email: null, phone: null, notes: null }, at(0));
    const compose = (over: Partial<ComposeInput> = {}) =>
      composeDocument({ pack: IL_PACK,
        docType: 'TAX_INVOICE',
        currency: 'ILS',
        documentDate: '2026-11-22',
        dealerType: 'COMPANY',
        documentDiscountMinor: 0n,
        pricesIncludeVat: false,
        lines: [{ description: 'Sprint 3', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: shekels(1_000), discountMinor: 0n }],
        ...over,
      });
    const issue = (over: Partial<IssueDocumentInput> & { amount?: number } = {}): IssueDocumentInput => {
      const docType = over.docType ?? 'TAX_INVOICE';
      const documentDate = over.documentDate ?? '2026-11-22';
      const { amount = 1_000, ...rest } = over;
      return {
        organizationId: a.id,
        docType,
        documentDate,
        currency: 'ILS',
        composed: compose({ docType, documentDate, lines: [{ description: 'Sprint 3', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: shekels(amount), discountMinor: 0n }] }),
        issuer: { legalName: 'Barmajiyat Ltd.', vatId: '123456789', dealerType: 'COMPANY' },
        customerId: customer.id,
        customer: { name: 'Acme Digital Ltd.' },
        language: 'he',
        style: 'PROFESSIONAL',
        ink: 'BLACK',
        notes: null,
        dueDate: '2026-12-22',
        originalId: null,
        payment: docType === 'TAX_INVOICE_RECEIPT' || docType === 'RECEIPT' ? { method: 'BANK', reference: 'TRX-1', receivedOn: documentDate } : null,
        appliesToDocumentId: null,
        fromEntry: null,
        allocationNumber: null,
        titlePrefix: 'חשבונית מס',
        coreVersion: '1.0.0',
        jurisdiction: 'IL',
        jurisdictionPackVersion: '1.0.0',
        createdByUserId: user.id,
        requestKey: `key-${unique()}`,
        requestId: null,
        ...rest,
      };
    };
    const issued = async (store2: LedgerStore, input: IssueDocumentInput, ms = 1) => {
      const result = await store2.issuing.issue(input, at(ms));
      if (result.kind !== 'issued') throw new Error(`expected issued, got ${result.kind}`);
      return result.document;
    };
    return { a, b, user, customer, other, issue, issued };
  }

  describe(`${name} LedgerStore issuing contract (MUT-568)`, () => {
    it('MUT-1176: keeps the partner device that asked, and none on a person’s document', async () => {
      const store = await makeStore();
      const w = await world(store);
      const device = { id: '0b8f1d8e-3a53-4a6c-9a5e-6a1f0c2d7e11', number: 3, name: 'קופה 3' };
      const byDevice = await w.issued(store, w.issue({ device }));
      expect(byDevice.device).toEqual(device);
      expect((await store.issuing.getById(byDevice.organizationId, byDevice.id))?.device).toEqual(device);
      expect((await w.issued(store, w.issue(), 2)).device ?? null).toBeNull();
    });

    it('MUT-711: a manual allocation number is kept with source MANUAL; one requested for a taken number rolls back, no gap', async () => {
      const store = await makeStore();
      const w = await world(store);
      const manual = (allocationNumber: string, forNumber: number) => async (n: number) =>
        n === forNumber ? ({ kind: 'allocated', number: allocationNumber, source: 'MANUAL' } as const) : ({ kind: 'number_moved', requestedFor: forNumber, next: n } as const);
      const first = await w.issued(store, w.issue({ allocate: manual('123456789', 1) }));
      expect(first).toMatchObject({ number: 1, allocationNumber: '123456789', allocationSource: 'MANUAL' });
      const moved = await store.issuing.issue(w.issue({ allocate: manual('222222222', 1) }), at(2));
      expect(moved).toEqual({ kind: 'allocation_failed', outcome: { kind: 'number_moved', requestedFor: 1, next: 2 } });
      const second = await w.issued(store, w.issue({ allocate: manual('333333333', 2) }), 3);
      expect(second).toMatchObject({ number: 2, allocationNumber: '333333333', allocationSource: 'MANUAL' });
      expect(await store.issuing.getById(w.a.id, second.id)).toMatchObject({ allocationSource: 'MANUAL' });
      const plain = await w.issued(store, w.issue(), 4);
      expect(plain).toMatchObject({ number: 3, allocationNumber: null, allocationSource: null });
      expect((await store.issuing.gaps(w.a.id)).find((g) => g.docType === 'TAX_INVOICE')).toMatchObject({ last: 3, missing: [] });
    });

    it('MUT-924 (ADR-552): a granted allocation is also a clearance row (kind from the pack, source kept); no number, no row', async () => {
      const store = await makeStore();
      const w = await world(store);
      const manual = (allocationNumber: string, forNumber: number) => async (n: number) =>
        n === forNumber ? ({ kind: 'allocated', number: allocationNumber, source: 'MANUAL' } as const) : ({ kind: 'number_moved', requestedFor: forNumber, next: n } as const);
      const viaApi = async () => ({ kind: 'allocated', number: '444444444', source: 'API' } as const);
      const first = await w.issued(store, w.issue({ allocate: manual('123456789', 1) }));
      expect(await store.issuing.clearances(w.a.id, first.id)).toEqual([expect.objectContaining({ documentId: first.id, organizationId: w.a.id, jurisdiction: 'IL', kind: 'IL_ALLOCATION', reference: '123456789', source: 'MANUAL' })]);
      const second = await w.issued(store, w.issue({ allocate: viaApi }), 2);
      expect(await store.issuing.clearances(w.a.id, second.id)).toMatchObject([{ kind: 'IL_ALLOCATION', reference: '444444444', source: 'API' }]);
      // A given number (the route's own path) is a clearance too, sourced API when the input names none.
      const given = await w.issued(store, w.issue({ allocationNumber: '555555555' }), 3);
      expect(await store.issuing.clearances(w.a.id, given.id)).toMatchObject([{ reference: '555555555', source: 'API' }]);
      // The document's own column stays what readers use, equal to the clearance's reference.
      expect(await store.issuing.getById(w.a.id, first.id)).toMatchObject({ allocationNumber: '123456789' });
      const plain = await w.issued(store, w.issue(), 4);
      expect(await store.issuing.clearances(w.a.id, plain.id)).toEqual([]);
    });

    it('MUT-924: a held or refused allocation records no clearance and no document; another profile reads none of them', async () => {
      const store = await makeStore();
      const w = await world(store);
      const held = await store.issuing.issue(w.issue({ allocate: async () => ({ kind: 'held', message: 'CONTINUE' }) }), at(1));
      expect(held).toMatchObject({ kind: 'allocation_failed', outcome: { kind: 'held' } });
      const refused = await store.issuing.issue(w.issue({ allocate: async () => ({ kind: 'refused', errors: [{ code: 12, message: 'no', param: null }] }) }), at(2));
      expect(refused).toMatchObject({ kind: 'allocation_failed', outcome: { kind: 'refused' } });
      const doc = await w.issued(store, w.issue({ allocate: async () => ({ kind: 'allocated', number: '666666666', source: 'API' }) }), 3);
      expect(doc.number).toBe(1); // neither refusal took a number
      expect(await store.issuing.clearances(w.b.id, doc.id)).toEqual([]);
    });

    describe('MUT-1953 (ADR-556): a granted allocation number survives a failed issue', () => {
      const ctx = (w: Awaited<ReturnType<typeof world>>, requestKey: string) => ({ organizationId: w.a.id, requestKey, invoiceId: 'f'.repeat(40), docType: 'TAX_INVOICE' });
      const counting = (number = '555555555') => {
        const calls: number[] = [];
        return { calls, ask: async (n: number) => (calls.push(n), ({ kind: 'allocated', number, source: 'API' }) as const) };
      };

      it('AC1: a failure after the approval, then a retry, issues with the first number and asks the Tax Authority once', async () => {
        const store = await makeStore();
        const w = await world(store);
        const requestKey = `key-${unique()}`;
        const ta = counting();
        // First try: the Tax Authority answers, then the issue fails (a database error, a timeout, a deploy).
        const failing = grantedAllocator(store.issuing, ctx(w, requestKey), at(1), async (n) => {
          const outcome = await ta.ask(n);
          return outcome;
        });
        await expect(
          store.issuing.issue(w.issue({ requestKey, allocate: async (n) => { await failing(n); throw new Error('connection lost'); } }), at(1)),
        ).rejects.toThrow('connection lost');
        expect(await store.issuing.allocationGrant(w.a.id, requestKey)).toMatchObject({ number: '555555555', documentNumber: 1, invoiceId: 'f'.repeat(40) });
        // The retry, same key: the same grant is reused, no second call.
        const retry = grantedAllocator(store.issuing, ctx(w, requestKey), at(2), ta.ask);
        const doc = await w.issued(store, w.issue({ requestKey, allocate: retry }), 2);
        expect(doc).toMatchObject({ number: 1, allocationNumber: '555555555', allocationSource: 'API' });
        expect(ta.calls).toEqual([1]);
        expect(await store.issuing.clearances(w.a.id, doc.id)).toMatchObject([{ reference: '555555555', source: 'API' }]);
      });

      it('a grant that has a document is not an orphan; one without is, only after the cut-off', async () => {
        const store = await makeStore();
        const w = await world(store);
        const keep = `key-${unique()}`;
        const lost = `key-${unique()}`;
        await w.issued(store, w.issue({ requestKey: keep, allocate: grantedAllocator(store.issuing, ctx(w, keep), at(1), counting('111111111').ask) }), 1);
        await grantedAllocator(store.issuing, ctx(w, lost), at(2), counting('222222222').ask)(2);
        const orphans = async (ms: number) => (await store.issuing.orphanedAllocationGrants(at(ms), 100)).filter((g) => g.organizationId === w.a.id);
        expect(await orphans(1)).toEqual([]);
        expect(await orphans(5)).toMatchObject([{ requestKey: lost, number: '222222222', documentNumber: 2 }]);
        // The same key issued later: it stops being an orphan.
        await w.issued(store, w.issue({ requestKey: lost, allocate: grantedAllocator(store.issuing, ctx(w, lost), at(6), counting().ask) }), 6);
        expect(await orphans(9)).toEqual([]);
      });

      it('a retry that would take another document number is refused, not issued under a number the Tax Authority never saw', async () => {
        const store = await makeStore();
        const w = await world(store);
        const requestKey = `key-${unique()}`;
        const ta = counting();
        await grantedAllocator(store.issuing, ctx(w, requestKey), at(1), ta.ask)(1);
        await w.issued(store, w.issue(), 2); // another document takes number 1
        const result = await store.issuing.issue(w.issue({ requestKey, allocate: grantedAllocator(store.issuing, ctx(w, requestKey), at(3), ta.ask) }), at(3));
        expect(result).toMatchObject({ kind: 'allocation_failed', outcome: { kind: 'grant_number_moved', grantedFor: 1, next: 2 } });
        expect(ta.calls).toEqual([1]);
      });

      it('keeps one grant per request key, the first, and never another profile’s', async () => {
        const store = await makeStore();
        const w = await world(store);
        const requestKey = `key-${unique()}`;
        const first = await store.issuing.saveAllocationGrant({ ...ctx(w, requestKey), documentNumber: 1, number: '123456789' }, at(1));
        const second = await store.issuing.saveAllocationGrant({ ...ctx(w, requestKey), documentNumber: 1, number: '987654321' }, at(2));
        expect(second).toMatchObject({ id: first.id, number: '123456789' });
        expect(await store.issuing.allocationGrant(w.b.id, requestKey)).toBeNull();
      });

      it('does not keep a manual number, a held answer or a refusal', async () => {
        const store = await makeStore();
        const w = await world(store);
        const requestKey = `key-${unique()}`;
        const held = grantedAllocator(store.issuing, ctx(w, requestKey), at(1), async () => ({ kind: 'held', message: null }));
        expect(await held(1)).toEqual({ kind: 'held', message: null });
        const manual = grantedAllocator(store.issuing, ctx(w, requestKey), at(1), async () => ({ kind: 'allocated', number: '123456789', source: 'MANUAL' }));
        await manual(1);
        expect(await store.issuing.allocationGrant(w.a.id, requestKey)).toBeNull();
      });
    });

    describe('MUT-1952 (ADR-560): a held issue is kept for the accountant’s decision', () => {
      const hold = (w: Awaited<ReturnType<typeof world>>, requestKey: string) => ({ organizationId: w.a.id, requestKey, docType: 'TAX_INVOICE', currency: 'ILS', documentDate: '2026-11-05', grossMinor: 708_000n, customerName: 'Acme', message: 'held', requestedByUserId: null });

      it('keeps one hold per request key (the first), HELD, and never another profile’s', async () => {
        const store = await makeStore();
        const w = await world(store);
        const requestKey = `key-${unique()}`;
        const first = await store.issuing.saveAllocationHold(hold(w, requestKey), at(1));
        const second = await store.issuing.saveAllocationHold({ ...hold(w, requestKey), message: 'again' }, at(2));
        expect(first).toMatchObject({ status: 'HELD', grossMinor: 708_000n, customerName: 'Acme', decidedVia: null });
        expect(second).toMatchObject({ id: first.id, message: 'held' });
        expect(await store.issuing.allocationHold(w.b.id, requestKey)).toBeNull();
        expect(await store.issuing.allocationHolds(w.a.id, ['HELD'], 10)).toMatchObject([{ requestKey }]);
        expect(await store.issuing.allocationHolds(w.b.id, ['HELD'], 10)).toEqual([]);
      });

      it('MUT-2542: the holds of several named profiles, newest first and bounded; one not named, or decided, is never read', async () => {
        const store = await makeStore();
        const [w, stranger] = [await world(store), await world(store)];
        const [one, two, other, decided] = [0, 1, 2, 3].map(() => `key-${unique()}`) as [string, string, string, string];
        await store.issuing.saveAllocationHold(hold(w, one), at(1));
        await store.issuing.saveAllocationHold({ ...hold(w, two), organizationId: w.b.id }, at(2));
        await store.issuing.saveAllocationHold(hold(stranger, other), at(3));
        await store.issuing.saveAllocationHold(hold(w, decided), at(4));
        await store.issuing.decideAllocationHold({ organizationId: w.a.id, requestKey: decided, from: ['HELD'], to: 'CANCELLED', decision: { byUserId: w.user.id, via: 'ACCOUNTANT' }, at: at(5) });
        expect((await store.issuing.allocationHoldsAcross([w.a.id, w.b.id], ['HELD'], 10)).map((h) => h.requestKey)).toEqual([two, one]);
        expect((await store.issuing.allocationHoldsAcross([w.a.id, w.b.id], ['HELD'], 1)).map((h) => h.requestKey)).toEqual([two]);
        expect(await store.issuing.allocationHoldsAcross([], ['HELD'], 10)).toEqual([]);
      });

      it('a decision moves a hold only from the statuses it starts from, once, and names who decided', async () => {
        const store = await makeStore();
        const w = await world(store);
        const requestKey = `key-${unique()}`;
        await store.issuing.saveAllocationHold(hold(w, requestKey), at(1));
        const decision = { byUserId: w.user.id, via: 'ACCOUNTANT' as const };
        expect(await store.issuing.decideAllocationHold({ organizationId: w.a.id, requestKey, from: ['REVIEW_REQUESTED'], to: 'CANCELLED', decision, at: at(2) })).toBeNull();
        const approved = await store.issuing.decideAllocationHold({ organizationId: w.a.id, requestKey, from: ['HELD', 'REVIEW_REQUESTED'], to: 'CONTINUE_APPROVED', decision, at: at(3) });
        expect(approved).toMatchObject({ status: 'CONTINUE_APPROVED', decidedVia: 'ACCOUNTANT', decidedByUserId: w.user.id });
        expect(await store.issuing.decideAllocationHold({ organizationId: w.a.id, requestKey, from: ['HELD', 'REVIEW_REQUESTED'], to: 'CANCELLED', decision, at: at(4) })).toBeNull();
        // Closing it as issued keeps the decision.
        const issued = await store.issuing.decideAllocationHold({ organizationId: w.a.id, requestKey, from: ['CONTINUE_APPROVED'], to: 'ISSUED', at: at(5) });
        expect(issued).toMatchObject({ status: 'ISSUED', decidedVia: 'ACCOUNTANT', decidedByUserId: w.user.id });
        expect(await store.issuing.allocationHolds(w.a.id, ['HELD', 'REVIEW_REQUESTED', 'CONTINUE_APPROVED'], 10)).toEqual([]);
        expect(await store.issuing.decideAllocationHold({ organizationId: w.b.id, requestKey, from: ['ISSUED'], to: 'CANCELLED', decision, at: at(6) })).toBeNull();
      });

      it('MUT-2004: a hold keeps its entry; the open holds of entries, newest first, never a decided one, another entry’s or another profile’s', async () => {
        const store = await makeStore();
        const w = await world(store);
        const owedId = randomUUID();
        const otherId = randomUUID();
        const shareOf = randomUUID();
        const [old, first, second, other, share, closed] = [`key-${unique()}`, `key-${unique()}`, `key-${unique()}`, `key-${unique()}`, `key-${unique()}`, `key-${unique()}`];
        // A hold written before MUT-2004 has no entry.
        expect(await store.issuing.saveAllocationHold(hold(w, old), at(1))).toMatchObject({ entry: null });
        expect(await store.issuing.saveAllocationHold({ ...hold(w, first), entry: { kind: 'owed', id: owedId, shareOf: null } }, at(2))).toMatchObject({ entry: { kind: 'owed', id: owedId, shareOf: null } });
        await store.issuing.saveAllocationHold({ ...hold(w, second), entry: { kind: 'owed', id: owedId, shareOf: null } }, at(3));
        await store.issuing.saveAllocationHold({ ...hold(w, other), entry: { kind: 'owed', id: otherId, shareOf: null } }, at(4));
        await store.issuing.saveAllocationHold({ ...hold(w, share), entry: { kind: 'received', id: otherId, shareOf } }, at(5));
        await store.issuing.saveAllocationHold({ ...hold(w, closed), entry: { kind: 'owed', id: owedId, shareOf: null } }, at(6));
        await store.issuing.decideAllocationHold({ organizationId: w.a.id, requestKey: closed, from: ['HELD'], to: 'CANCELLED', decision: { byUserId: w.user.id, via: 'OWNER' }, at: at(7) });
        expect(await store.issuing.allocationHold(w.a.id, share)).toMatchObject({ entry: { kind: 'received', id: otherId, shareOf } });
        expect((await store.issuing.openHoldsForEntries(w.a.id, [owedId])).map((h) => h.requestKey)).toEqual([second, first]);
        expect((await store.issuing.openHoldsForEntries(w.a.id, [owedId, otherId])).map((h) => h.requestKey)).toEqual([share, other, second, first]);
        expect(await store.issuing.openHoldsForEntries(w.a.id, [])).toEqual([]);
        expect(await store.issuing.openHoldsForEntries(w.b.id, [owedId, otherId])).toEqual([]);
      });
    });

    it('issues a tax invoice: number 1, its lines, and an Owed posted under the document', async () => {
      const store = await makeStore();
      const w = await world(store);
      const doc = await w.issued(store, w.issue());
      expect(doc).toMatchObject({ docType: 'TAX_INVOICE', number: 1, netMinor: shekels(1_000), vatMinor: shekels(180), grossMinor: shekels(1_180), coreVersion: '1.0.0', jurisdiction: 'IL', jurisdictionPackVersion: '1.0.0' });
      expect(doc.lines).toHaveLength(1);
      expect(doc.lines[0]).toMatchObject({ index: 1, description: 'Sprint 3', netMinor: shekels(1_000), vatMinor: shekels(180) });
      const owed = await store.receivables.getById(w.a.id, doc.receivableId!);
      expect(owed).toMatchObject({ origin: 'ISSUED_DOCUMENT', originId: doc.id, customerId: w.customer.id, grossMinor: shekels(1_180), vatMinor: shekels(180), status: 'OPEN', title: 'חשבונית מס 1', dueDate: '2026-12-22', postingDate: '2026-11-22' });
      expect(await store.issuing.getById(w.a.id, doc.id)).toEqual(doc);
      expect(await store.issuing.getById(w.b.id, doc.id)).toBeNull();
    });

    it('numbers each type on its own, one after another, from its starting number', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.issuing.setStartingNumber(w.a.id, 'TAX_INVOICE', 1040)).toMatchObject({ kind: 'set' });
      const numbers = [];
      for (let i = 0; i < 3; i += 1) numbers.push((await w.issued(store, w.issue(), i)).number);
      expect(numbers).toEqual([1040, 1041, 1042]);
      expect((await w.issued(store, w.issue({ docType: 'RECEIPT', customerId: null }))).number).toBe(1);
      expect(await store.issuing.setStartingNumber(w.a.id, 'TAX_INVOICE', 5000)).toEqual({ kind: 'has_documents' });
      expect((await w.issued(store, w.issue({ organizationId: w.b.id, customerId: null, docType: 'RECEIPT' }))).number).toBe(1);
    });

    it('never duplicates or skips a number under concurrent issues (AC2)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const docs = await Promise.all(Array.from({ length: 25 }, (_, i) => w.issued(store, w.issue(), i)));
      expect(docs.map((d) => d.number).sort((x, y) => x - y)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
      expect(await store.issuing.gaps(w.a.id)).toEqual([{ docType: 'TAX_INVOICE', start: 1, last: 25, missing: [] }]);
    });

    it('MUT-1177: walk-in sales at once share one hidden client; the documents name none', async () => {
      const store = await makeStore();
      const w = await world(store);
      const walkIn = () => w.issue({ docType: 'TAX_INVOICE_RECEIPT', customerId: null, customer: { walkIn: true }, walkIn: true, dueDate: null });
      const [one, two] = await Promise.all([w.issued(store, walkIn(), 1), w.issued(store, walkIn(), 2)]);
      const id = walkInSalesCustomerIdOf(w.a.id);
      expect([one.customerId, two.customerId]).toEqual([null, null]);
      expect(await store.receivables.getById(w.a.id, one.receivableId!)).toMatchObject({ customerId: id, status: 'SETTLED' });
      expect(await store.payments.getById(w.a.id, two.paymentId!)).toMatchObject({ customerId: id });
      expect(await store.customers.getById(w.a.id, id)).toBeNull();
      expect((await store.customers.list(w.a.id, {}, { limit: 50, cursor: null })).items.map((c) => c.name).sort()).toEqual(['Acme Digital Ltd.', 'Galil Services']);
      expect((await store.customers.listRecent(w.a.id, 10)).map((c) => c.id)).not.toContain(id);
      // Home's "no tax ID" card counts only clients a person can open (MUT-2414).
      const visible = (await store.customers.list(w.a.id, {}, { limit: 50, cursor: null })).items;
      expect((await store.customers.withoutTaxId(w.a.id)).count).toBe(visible.filter((c) => !c.taxId).length);
      // Crediting it, money back included, works with no client on either document.
      const note = await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', customerId: null, customer: { walkIn: true }, walkIn: true, originalId: one.id, dueDate: null, payment: null, paidPart: { mode: 'REFUND', refundedOn: one.documentDate, method: 'CARD', reference: null } }), 3);
      expect(note).toMatchObject({ customerId: null, refundId: expect.any(String) });
    });

    it('MUT-1274: issues running during closes land in exactly one close, with no gap; a day closes once', async () => {
      const store = await makeStore();
      const w = await world(store);
      const close = (businessDate: string, key: string) =>
        store.dayCloses.close({ organizationId: w.a.id, businessDate, closedByUserId: w.user.id, closedByDeviceId: null, cash: { currency: 'ILS', openingFloatMinor: null }, countedCashMinor: null, requestKey: key }, at(9));
      const sale = () => w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', dueDate: null }), 1);
      await sale();
      const [first] = await Promise.all([close('2026-11-22', 'z1'), ...Array.from({ length: 6 }, sale)]);
      const second = await close('2026-11-23', 'z2');
      if (first.kind !== 'closed' || second.kind !== 'closed') throw new Error('both close');
      const ranges = [first.close.ranges.TAX_INVOICE_RECEIPT, second.close.ranges.TAX_INVOICE_RECEIPT];
      expect([first.close.number, second.close.number]).toEqual([1, 2]);
      expect(ranges[0]!.count + ranges[1]!.count).toBe(7);
      expect(ranges[0]!.from).toBe(1);
      if (ranges[1]!.count > 0) expect(ranges[1]!.from).toBe(ranges[0]!.to! + 1);
      expect(ranges[1]!.to).toBe(7);
      const two = await Promise.all([close('2026-11-24', 'z3'), close('2026-11-24', 'z4')]);
      expect(two.map((r) => r.kind).sort()).toEqual(['already_closed', 'closed']);
      expect((await store.dayCloses.list(w.a.id, { limit: 10 })).map((c) => c.number)).toEqual([3, 2, 1]);
      expect(await store.dayCloses.list(w.b.id, { limit: 10 })).toEqual([]);
    });

    it('a refused issue takes no number', async () => {
      const store = await makeStore();
      const w = await world(store);
      await w.issued(store, w.issue({ documentDate: '2026-11-22' }));
      expect(await store.issuing.issue(w.issue({ documentDate: '2026-11-21' }), at(2))).toEqual({ kind: 'date_before_last', lastDate: '2026-11-22' });
      expect(await store.issuing.issue(w.issue({ customerId: '00000000-0000-4000-8000-000000000000' }), at(3))).toEqual({ kind: 'customer_not_found' });
      expect((await w.issued(store, w.issue(), 4)).number).toBe(2);
      expect((await store.issuing.gaps(w.a.id))[0]!.missing).toEqual([]);
    });

    it('returns the same document for the same request key, with no second number (idempotent)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const input = w.issue();
      const first = await store.issuing.issue(input, at(1));
      const again = await store.issuing.issue(input, at(2));
      expect(first).toMatchObject({ kind: 'issued', created: true });
      expect(again).toMatchObject({ kind: 'issued', created: false });
      if (first.kind === 'issued' && again.kind === 'issued') expect(again.document).toEqual(first.document);
      expect((await w.issued(store, w.issue(), 3)).number).toBe(2);
    });

    it('an invoice-receipt posts an Owed and a Received that pays it in full', async () => {
      const store = await makeStore();
      const w = await world(store);
      const doc = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT' }));
      const owed = await store.receivables.getById(w.a.id, doc.receivableId!);
      const received = await store.payments.getById(w.a.id, doc.paymentId!);
      expect(owed).toMatchObject({ origin: 'ISSUED_DOCUMENT', grossMinor: shekels(1_180), paidMinor: shekels(1_180), status: 'SETTLED' });
      expect(received).toMatchObject({ origin: 'ISSUED_DOCUMENT', amountMinor: shekels(1_180), allocatedMinor: shekels(1_180), method: 'BANK', reference: 'TRX-1', receivedOn: '2026-11-22', customerId: w.customer.id });
      expect(doc.paymentDetails).toEqual({ method: 'BANK', reference: 'TRX-1', receivedOn: '2026-11-22' });
    });

    it('MUT-1481: an invoice-receipt in three lines posts one Received per line, all paying its Owed; the lines read back as written', async () => {
      const store = await makeStore();
      const w = await world(store);
      const cheque = { number: '777', bankCode: '12', branch: '600', account: '987654', maturityOn: '2026-12-20' };
      const base = { reference: null, cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, receivedOn: '2026-11-22' };
      const paymentLines = [
        { ...base, method: 'CASH' as const, amountMinor: shekels(180), tenderedMinor: shekels(200) },
        { ...base, method: 'CARD' as const, amountMinor: shekels(500), cardLast4: '1234', cardIssuer: 'Isracard' },
        { ...base, method: 'CHEQUE' as const, amountMinor: shekels(500), cheque },
      ];
      const input = w.issue({ docType: 'TAX_INVOICE_RECEIPT', payment: { method: 'CASH', reference: null, receivedOn: '2026-11-22' }, paymentLines });
      const doc = await w.issued(store, input);
      expect(doc.paymentLines.map((l) => [l.index, l.method, l.amountMinor, l.tenderedMinor, l.cardLast4])).toEqual([[0, 'CASH', shekels(180), shekels(200), null], [1, 'CARD', shekels(500), null, '1234'], [2, 'CHEQUE', shekels(500), null, null]]);
      expect(doc.paymentLines[2]!.cheque).toEqual(cheque);
      expect(doc.paymentLines[2]!.chequeId).toBeTruthy();
      expect(doc.paymentId).toBe(doc.paymentLines[0]!.paymentId);
      const owed = await store.receivables.getById(w.a.id, doc.receivableId!);
      expect(owed).toMatchObject({ grossMinor: shekels(1_180), paidMinor: shekels(1_180), status: 'SETTLED' });
      for (const l of doc.paymentLines) {
        // Change is never money in: each Received is its line's amount.
        expect(await store.payments.getById(w.a.id, l.paymentId!)).toMatchObject({ origin: 'ISSUED_DOCUMENT', method: l.method, amountMinor: l.amountMinor, allocatedMinor: l.amountMinor });
        expect(await store.issuing.moneyDocumentOn(w.a.id, l.paymentId!)).toMatchObject({ id: doc.id });
      }
      expect(await store.issuing.getById(w.a.id, doc.id)).toEqual(doc);
      const again = await store.issuing.issue(input, at(5));
      expect(again).toMatchObject({ kind: 'issued', created: false });
      if (again.kind === 'issued') expect(again.document).toEqual(doc);
      expect((await store.payments.list(w.a.id, {}, { limit: 50, cursor: null })).items).toHaveLength(3);
      expect((await store.issuing.inRange(w.a.id, '2026-11-01', '2026-11-30'))[0]!.paymentLines).toHaveLength(3);
    });

    it('MUT-1481: a single-payment document reads back one line for its gross', async () => {
      const store = await makeStore();
      const w = await world(store);
      const doc = await w.issued(store, w.issue({ docType: 'RECEIPT' }));
      expect(doc.paymentLines).toEqual([{ index: 0, method: 'BANK', amountMinor: shekels(1_000), receivedOn: '2026-11-22', reference: 'TRX-1', cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, paymentId: doc.paymentId, chequeId: null }]);
      expect((await store.issuing.getById(w.a.id, doc.id))!.paymentLines).toEqual(doc.paymentLines);
    });

    it('R14 rows (MUT-1662): a written-off tax invoice reaches the books check with its number, only when asked, never another profile\'s', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const bounds = { expensesFrom: '2026-01-01', conversionsFrom: '2025-12-29', receiptsCreatedSince: new Date('2026-01-01T00:00:00Z') } as const;
      expect((await store.booksCheck.snapshot(w.a.id, { ...bounds, withWrittenOff: true })).writtenOff).toEqual([]);
      const written = await store.receivables.writeOff(w.a.id, invoice.receivableId!, { date: '2026-11-25', reason: null }, at(5));
      expect(written.kind).toBe('done');
      const rows = (await store.booksCheck.snapshot(w.a.id, { ...bounds, withWrittenOff: true })).writtenOff;
      expect(rows).toEqual([expect.objectContaining({ id: invoice.receivableId, writtenOffOn: '2026-11-25', taxInvoiceNumber: invoice.number, currency: 'ILS' })]);
      expect(rows[0]!.writtenOffMinor).toBeGreaterThan(0n);
      expect((await store.booksCheck.snapshot(w.a.id, bounds)).writtenOff).toEqual([]);
      expect((await store.booksCheck.snapshot(w.a.id, { ...bounds, expensesFrom: '2026-12-01', withWrittenOff: true })).writtenOff).toEqual([]);
      // The accountant's desk counts it after the last filed period's end, and stops once that period reaches the write-off.
      const desk = await store.entries.clientDeskCounts([{ organizationId: w.a.id, after: null, firm: false }]);
      expect(desk.get(w.a.id)!.writtenOffInvoiced).toBe(1);
      expect((await store.entries.clientDeskCounts([{ organizationId: w.a.id, after: '2026-11-30', firm: false }])).get(w.a.id)!.writtenOffInvoiced).toBe(0);
      await store.receivables.undoWriteOff(w.a.id, invoice.receivableId!, { amountMinor: null }, at(6));
      expect((await store.booksCheck.snapshot(w.a.id, { ...bounds, withWrittenOff: true })).writtenOff).toEqual([]);
    });

    it('a receipt pays an open tax invoice, up to what it still owes', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      expect(await store.issuing.issue(w.issue({ docType: 'RECEIPT', amount: 2_000, appliesToDocumentId: invoice.id }), at(2))).toMatchObject({ kind: 'exceeds_outstanding', outstandingMinor: shekels(1_180) });
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 500, appliesToDocumentId: invoice.id }), 3);
      expect(receipt.vatMinor).toBe(0n);
      expect(await store.receivables.getById(w.a.id, invoice.receivableId!)).toMatchObject({ paidMinor: shekels(500), status: 'OPEN' });
      expect(await store.payments.getById(w.a.id, receipt.paymentId!)).toMatchObject({ allocatedMinor: shekels(500) });
    });

    it('MUT-2027: linkedDocuments finds the documents on an Owed and a payment, a later payment line, and one hop by originalId', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 500, appliesToDocumentId: invoice.id }), 2);
      const note = await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', amount: 100, originalId: invoice.id, titlePrefix: 'חשבונית זיכוי' }), 3);
      const base = { reference: null, cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, receivedOn: '2026-11-22' };
      const lines = [{ ...base, method: 'CASH' as const, amountMinor: shekels(590) }, { ...base, method: 'BANK' as const, amountMinor: shekels(590) }];
      const split = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', payment: { method: 'CASH', reference: null, receivedOn: '2026-11-22' }, paymentLines: lines }), 4);
      const byOwed = await store.issuing.linkedDocuments(w.a.id, { receivableIds: [invoice.receivableId!], paymentIds: [], documentIds: [] });
      // The invoice on the Owed, then one hop: the credit note on it (and the receipt when it names the invoice).
      expect(byOwed.map((d) => d.id)).toEqual(expect.arrayContaining([invoice.id, note.id]));
      expect(byOwed.find((d) => d.id === note.id)).toMatchObject({ docType: 'CREDIT_NOTE', originalId: invoice.id, paymentLineIds: [] });
      expect(byOwed.find((d) => d.id === invoice.id)).toMatchObject({ documentDate: invoice.documentDate });
      const byPayment = await store.issuing.linkedDocuments(w.a.id, { receivableIds: [], paymentIds: [receipt.paymentId!], documentIds: [] });
      expect(byPayment.map((d) => d.id)).toContain(receipt.id);
      const later = split.paymentLines[1]!.paymentId!;
      const byLine = await store.issuing.linkedDocuments(w.a.id, { receivableIds: [], paymentIds: [later], documentIds: [] });
      expect(byLine.find((d) => d.id === split.id)).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', paymentId: split.paymentId, paymentLineIds: [later] });
      // MUT-2845: a charge is fixed by its own document; one with none is not, and another business sees none of it.
      const byHand = await recorded(store, w, 590);
      expect(await store.issuing.documentedReceivables(w.a.id, [invoice.receivableId!, byHand.id])).toEqual([invoice.receivableId]);
      expect(await store.issuing.documentedReceivables(w.b.id, [invoice.receivableId!])).toEqual([]);
      expect(await store.issuing.linkedDocuments(w.a.id, { receivableIds: [], paymentIds: [], documentIds: [invoice.id] })).toEqual(expect.arrayContaining([expect.objectContaining({ id: invoice.id, receivableId: invoice.receivableId, number: invoice.number })]));
      expect(await store.issuing.linkedDocuments(w.b.id, { receivableIds: [invoice.receivableId!], paymentIds: [receipt.paymentId!], documentIds: [invoice.id] })).toEqual([]);
      expect(await store.issuing.linkedDocuments(w.a.id, { receivableIds: [], paymentIds: [], documentIds: [] })).toEqual([]);
    });

    it('a credit note credits its tax invoice up to what is still owed (AC3, R-D2)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const note = await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', amount: 400, originalId: invoice.id, titlePrefix: 'חשבונית זיכוי' }), 2);
      expect(note).toMatchObject({ number: 1, originalId: invoice.id, grossMinor: shekels(472) });
      expect(await store.receivables.getById(w.a.id, invoice.receivableId!)).toMatchObject({ creditedMinor: shekels(472), status: 'OPEN' });
      const credits = await store.receivables.listCredits(w.a.id, invoice.receivableId!);
      expect(credits).toHaveLength(1);
      expect(credits[0]).toMatchObject({ id: note.creditId, amountMinor: shekels(472), netMinor: shekels(400), vatMinor: shekels(72), reasonCode: 'OTHER', reason: 'חשבונית זיכוי 1', effectiveDate: '2026-11-22' });
      // MUT-643: nothing was paid, so the cap (gross less earlier credit notes) is what is still owed.
      expect(await store.issuing.issue(w.issue({ docType: 'CREDIT_NOTE', amount: 1_000, originalId: invoice.id }), at(3))).toEqual({ kind: 'credit_exceeds_original', maximumMinor: shekels(708) });
    });

    it('refuses a credit note on another customer, another profile, or anything but a tax invoice or invoice-receipt', async () => {
      const store = await makeStore();
      const w = await world(store);
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT' }));
      const invoice = await w.issued(store, w.issue(), 2);
      expect(await store.issuing.issue(w.issue({ docType: 'CREDIT_NOTE', amount: 100, originalId: receipt.id }), at(3))).toEqual({ kind: 'original_not_found' });
      expect(await store.issuing.issue(w.issue({ docType: 'CREDIT_NOTE', amount: 100, originalId: invoice.id, customerId: w.other.id }), at(4))).toEqual({ kind: 'original_not_found' });
      expect(await store.issuing.issue(w.issue({ organizationId: w.b.id, docType: 'CREDIT_NOTE', amount: 100, originalId: invoice.id, customerId: null }), at(5))).toEqual({ kind: 'original_not_found' });
    });

    describe('MUT-643: a credit note reaching what was already paid', () => {
      const note = (originalId: string, amount: number, paidPart: IssueDocumentInput['paidPart'] = null) =>
        ({ docType: 'CREDIT_NOTE' as const, amount, originalId, titlePrefix: 'חשבונית זיכוי', paidPart });
      const refund = { mode: 'REFUND' as const, refundedOn: '2026-11-22', method: 'BANK' as const, reference: 'RF-1' };

      it('AC1: a fully paid invoice-receipt credited in full with a refund: the Owed is credited, the money is refunded, not unallocated', async () => {
        const store = await makeStore();
        const w = await world(store);
        const paid = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT' }));
        const credit = await w.issued(store, w.issue(note(paid.id, 1_000, refund)), 2);
        expect(credit.refundId).not.toBeNull();
        expect(await store.receivables.getById(w.a.id, paid.receivableId!)).toMatchObject({ paidMinor: 0n, creditedMinor: shekels(1_180) });
        // Refunded money counts as used: the Received stays fully allocated, its refund explains it.
        expect(await store.payments.getById(w.a.id, paid.paymentId!)).toMatchObject({ allocatedMinor: shekels(1_180) });
        const refunds = await store.refunds.list(w.a.id, { customerId: w.customer.id });
        expect(refunds).toEqual([
          expect.objectContaining({ id: credit.refundId, issuedDocumentId: credit.id, amountMinor: shekels(1_180), refundedOn: '2026-11-22', method: 'BANK', reference: 'RF-1', currency: 'ILS', customerId: w.customer.id, sources: [{ paymentId: paid.paymentId, amountMinor: shekels(1_180) }] }),
        ]);
        // The statement: charge, payment, credit, refund; it ends at 0, and the period's Received is net of the refund.
        const sources = await store.receivables.statementSources(w.a.id, w.customer.id, 'ILS');
        const page = buildStatement(sources, { asOf: '2026-11-30', timezone: 'Asia/Jerusalem', from: null, to: null, projectId: null }, { limit: 50, cursor: null });
        expect(page.lines.map((l) => l.kind)).toEqual(['CHARGE', 'PAYMENT', 'CREDIT', 'REFUND']);
        expect(page.closingMinor).toBe(0n);
        const period = summarizePeriod(ledgerEntries(await store.receivables.periodSources(w.a.id, 'ILS'), { asOf: '2026-11-30', timezone: 'Asia/Jerusalem' }), { from: '2026-11-01', to: '2026-11-30' }, 'ILS')[0]!;
        expect(period).toMatchObject({ paymentsMinor: shekels(1_180), refundsMinor: shekels(1_180), closingMinor: 0n });
      });

      it('AC3: kept as credit, the paid part goes back to the Received as unallocated money; no refund is written', async () => {
        const store = await makeStore();
        const w = await world(store);
        const invoice = await w.issued(store, w.issue());
        const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 1_180, appliesToDocumentId: invoice.id }), 2);
        const credit = await w.issued(store, w.issue(note(invoice.id, 400, { mode: 'KEEP' })), 3);
        expect(credit.refundId).toBeNull();
        expect(await store.receivables.getById(w.a.id, invoice.receivableId!)).toMatchObject({ paidMinor: shekels(708), creditedMinor: shekels(472) });
        expect(await store.payments.getById(w.a.id, receipt.paymentId!)).toMatchObject({ allocatedMinor: shekels(708) });
        expect(await store.refunds.list(w.a.id, { customerId: w.customer.id })).toEqual([]);
      });

      it('credits what is still owed first; only the rest is the paid part, and it needs a choice', async () => {
        const store = await makeStore();
        const w = await world(store);
        const invoice = await w.issued(store, w.issue());
        await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 500, appliesToDocumentId: invoice.id }), 2);
        expect(await store.issuing.issue(w.issue(note(invoice.id, 1_000)), at(3))).toEqual({ kind: 'original_paid', outstandingMinor: shekels(680), paidMinor: shekels(500) });
        const credit = await w.issued(store, w.issue(note(invoice.id, 1_000, refund)), 4);
        expect(await store.receivables.getById(w.a.id, invoice.receivableId!)).toMatchObject({ paidMinor: 0n, creditedMinor: shekels(1_180) });
        expect((await store.refunds.list(w.a.id, {}))[0]).toMatchObject({ id: credit.refundId, amountMinor: shekels(500) });
      });

      it('releases the newest payment first, across two payments', async () => {
        const store = await makeStore();
        const w = await world(store);
        const invoice = await w.issued(store, w.issue());
        const older = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 680, appliesToDocumentId: invoice.id }), 2);
        const newer = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 500, appliesToDocumentId: invoice.id }), 3);
        await w.issued(store, w.issue(note(invoice.id, 600, { mode: 'KEEP' })), 4);
        // 708 paid back: all 500 of the newer receipt, then 208 of the older one.
        expect(await store.payments.getById(w.a.id, newer.paymentId!)).toMatchObject({ allocatedMinor: 0n });
        expect(await store.payments.getById(w.a.id, older.paymentId!)).toMatchObject({ allocatedMinor: shekels(472) });
        expect(await store.receivables.getById(w.a.id, invoice.receivableId!)).toMatchObject({ paidMinor: shekels(472), creditedMinor: shekels(708) });
      });

      it('AC2: the credit notes on one original never add up to more than its total', async () => {
        const store = await makeStore();
        const w = await world(store);
        const paid = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT' }));
        await w.issued(store, w.issue(note(paid.id, 700, refund)), 2);
        expect(await store.issuing.issue(w.issue(note(paid.id, 400, refund)), at(3))).toEqual({ kind: 'credit_exceeds_original', maximumMinor: shekels(354) });
        await w.issued(store, w.issue(note(paid.id, 300, refund)), 4);
        expect(await store.issuing.issue(w.issue(note(paid.id, 1, refund)), at(5))).toEqual({ kind: 'credit_exceeds_original', maximumMinor: 0n });
      });

      it('an Owed the document does not own keeps the old rule: only what is still owed (MUT-730)', async () => {
        const store = await makeStore();
        const w = await world(store);
        const owed = await recorded(store, w, 1_416, 236);
        const invoice = await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }));
        const money = await captured(store, w, 1_180);
        expect(await store.payments.allocate(w.a.id, money.id, [{ receivableId: owed.id, amountMinor: shekels(1_180) }], at(2))).not.toBeNull();
        expect(await store.issuing.issue(w.issue(note(invoice.id, 100, refund)), at(3))).toEqual({ kind: 'original_paid', outstandingMinor: 0n });
      });

      it('a retry of the same request returns the same credit note and writes one refund', async () => {
        const store = await makeStore();
        const w = await world(store);
        const paid = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT' }));
        const input = w.issue(note(paid.id, 1_000, refund));
        const first = await w.issued(store, input, 2);
        const again = await store.issuing.issue(input, at(3));
        expect(again).toMatchObject({ kind: 'issued', created: false, document: { id: first.id } });
        expect(await store.refunds.list(w.a.id, {})).toHaveLength(1);
      });

      it('AC5: a payment a refund drew on cannot be reversed', async () => {
        const store = await makeStore();
        const w = await world(store);
        const invoice = await w.issued(store, w.issue());
        await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 1_180, appliesToDocumentId: invoice.id }), 2);
        const refunded = (await store.refunds.list(w.a.id, {}))[0];
        expect(refunded).toBeUndefined();
        await w.issued(store, w.issue(note(invoice.id, 1_000, refund)), 3);
        const [made] = await store.refunds.list(w.a.id, {});
        const source = made!.sources[0]!.paymentId;
        await expect(store.payments.reverse(w.a.id, source, 'bounced', at(4))).rejects.toMatchObject({ name: 'StateConflict', reason: 'PAYMENT_HAS_REFUND' });
        expect(await store.payments.getById(w.a.id, source)).toMatchObject({ status: 'POSTED', allocatedMinor: shekels(1_180) });
      });
    });

    it('records copies: the first is the original, every later one a copy (AC4)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const doc = await w.issued(store, w.issue());
      const copy = { producedByUserId: w.user.id, channel: 'DOWNLOAD' };
      const indexes = await Promise.all([0, 1, 2, 3].map((i) => store.issuing.recordCopy(w.a.id, doc.id, copy, at(10 + i))));
      expect(indexes.map((r) => r!.copyIndex).sort()).toEqual([0, 1, 2, 3]);
      expect(await store.issuing.recordCopy(w.b.id, doc.id, copy, at(20))).toBeNull();
      // MUT-640: the same request key gets the same copy back, and takes no new index.
      const keyed = await store.issuing.recordCopy(w.a.id, doc.id, { ...copy, requestKey: 'download-1' }, at(21));
      expect(await store.issuing.recordCopy(w.a.id, doc.id, { ...copy, requestKey: 'download-1' }, at(22))).toEqual(keyed);
      expect(keyed).toEqual({ copyIndex: 4 });
      // Review fix 6: another person, or a day later, reusing the key gets a new copy, never the earlier one back.
      expect(await store.issuing.recordCopy(w.a.id, doc.id, { producedByUserId: '00000000-0000-4000-8000-0000000000ff', channel: 'EMAIL', requestKey: 'download-1' }, at(23))).toEqual({ copyIndex: 5 });
      const dayLater = new Date(at(21).getTime() + 25 * 60 * 60 * 1000);
      expect(await store.issuing.recordCopy(w.a.id, doc.id, { ...copy, requestKey: 'download-1' }, dayLater)).toEqual({ copyIndex: 6 });
    });

    it('SEND copies need a GIVEN consent, or write one with the copy (MUT-1184)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const doc = await w.issued(store, w.issue());
      const statement = { customerId: null, contactKind: 'EMAIL' as const, contact: 'dana@example.com', state: 'GIVEN' as const, givenAt: at(1), method: 'ELECTRONIC' as const, wordingVersion: 'v1', source: 'test', recordedByUserId: w.user.id };
      const send = { producedByUserId: w.user.id, requestKey: 'send-1', contactKind: 'EMAIL' as const, recipient: 'dana@example.com', consent: null };
      expect(await store.issuing.recordSend(w.a.id, doc.id, send, at(10))).toEqual({ kind: 'consent_required' });
      expect(await store.issuing.recordSend(w.b.id, doc.id, send, at(10))).toBeNull();
      // A document with no copy has no entry (MUT-1641: Postgres reads the copies table only).
      expect(await store.issuing.copiesOf(w.a.id, [doc.id])).toEqual(new Map());
      const inline = await store.issuing.recordSend(w.a.id, doc.id, { ...send, consent: { ...statement, requestKey: 'consent-1' } }, at(11));
      expect(inline).toMatchObject({ kind: 'recorded', copyIndex: 0 });
      // The same key replays: no second copy, no second consent.
      expect(await store.issuing.recordSend(w.a.id, doc.id, { ...send, consent: { ...statement, requestKey: 'consent-2' } }, at(12))).toEqual({ ...inline, replayed: true });
      expect(await store.issuing.consentHistory(w.a.id, { contactKind: 'EMAIL', contact: 'dana@example.com' })).toHaveLength(1);
      // A later send needs no inline consent; a withdrawal blocks it again.
      expect(await store.issuing.recordSend(w.a.id, doc.id, { ...send, requestKey: 'send-2' }, at(13))).toMatchObject({ kind: 'recorded', copyIndex: 1 });
      await store.issuing.recordConsent(w.a.id, { ...statement, state: 'WITHDRAWN', requestKey: 'consent-3' }, at(14));
      expect((await store.issuing.latestConsent(w.a.id, 'EMAIL', 'dana@example.com'))?.state).toBe('WITHDRAWN');
      expect(await store.issuing.recordSend(w.a.id, doc.id, { ...send, requestKey: 'send-3' }, at(15))).toEqual({ kind: 'consent_required' });
      expect((await store.issuing.copiesOf(w.a.id, [doc.id])).get(doc.id)).toMatchObject([{ channel: 'SEND', recipient: 'dana@example.com' }, { channel: 'SEND' }]);
    });

    it('keeps the delivery state of an emailed copy: retry counts, a bounce wins (MUT-1435)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const doc = await w.issued(store, w.issue());
      expect(await store.issuing.deliveryOf(w.a.id, doc.id, 0)).toBeNull();
      expect(await store.issuing.saveDelivery(w.a.id, doc.id, 0, { state: 'FAILED' }, at(1))).toMatchObject({ state: 'FAILED', attempts: 1, providerMessageId: null });
      expect(await store.issuing.saveDelivery(w.a.id, doc.id, 0, { state: 'SENT', providerMessageId: 'msg-1', retry: true }, at(2))).toMatchObject({ state: 'SENT', attempts: 2, providerMessageId: 'msg-1' });
      expect(await store.issuing.deliveryOf(w.b.id, doc.id, 0)).toBeNull();
      expect(await store.issuing.applyDeliveryEvent('msg-1', 'DELIVERED', at(3))).toBe(true);
      expect((await store.issuing.deliveryOf(w.a.id, doc.id, 0))?.state).toBe('DELIVERED');
      expect(await store.issuing.applyDeliveryEvent('msg-1', 'BOUNCED', at(4))).toBe(true);
      expect(await store.issuing.applyDeliveryEvent('msg-1', 'DELIVERED', at(5))).toBe(true);
      expect((await store.issuing.deliveryOf(w.a.id, doc.id, 0))?.state).toBe('BOUNCED');
      expect(await store.issuing.applyDeliveryEvent('nope', 'BOUNCED', at(6))).toBe(false);
    });

    it('keeps a signed original once: the first kept is what every later call gets (MUT-641)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const doc = await w.issued(store, w.issue());
      expect(await store.issuing.getOriginalPdf(w.a.id, doc.id)).toBeNull();
      const first = { bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 1]), sha256: '1'.repeat(64), copyIndex: 0 };
      expect(await store.issuing.originalCopyIndex(w.a.id, doc.id)).toBeNull();
      const kept = await store.issuing.keepOriginalPdf(w.a.id, doc.id, first, at(30));
      expect(kept).toMatchObject({ documentId: doc.id, organizationId: w.a.id, sha256: first.sha256, copyIndex: 0 });
      expect(await store.issuing.originalCopyIndex(w.a.id, doc.id)).toBe(0);
      expect([...kept!.bytes]).toEqual([...first.bytes]);
      // A racing twin (or a later call) never replaces it: it gets the first one back.
      const twin = await store.issuing.keepOriginalPdf(w.a.id, doc.id, { bytes: new Uint8Array([9]), sha256: '2'.repeat(64), copyIndex: 1 }, at(31));
      expect(twin).toMatchObject({ sha256: first.sha256, copyIndex: 0 });
      expect([...(await store.issuing.getOriginalPdf(w.a.id, doc.id))!.bytes]).toEqual([...first.bytes]);
      // Another profile sees nothing and can keep nothing.
      expect(await store.issuing.getOriginalPdf(w.b.id, doc.id)).toBeNull();
      expect(await store.issuing.originalCopyIndex(w.b.id, doc.id)).toBeNull();
      expect(await store.issuing.keepOriginalPdf(w.b.id, doc.id, first, at(32))).toBeNull();
    });

    it('lists newest first, paginated, filtered by type and customer, inside one profile only', async () => {
      const store = await makeStore();
      const w = await world(store);
      const made = [];
      for (let i = 0; i < 5; i += 1) made.push(await w.issued(store, w.issue(i === 2 ? { customerId: w.other.id } : {}), i));
      made.push(await w.issued(store, w.issue({ docType: 'RECEIPT', customerId: null }), 9));
      const seen: string[] = [];
      let cursor = null;
      do {
        const page = await store.issuing.list(w.a.id, {}, { limit: 2, cursor });
        seen.push(...page.items.map((d) => d.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen).toEqual([...made].reverse().map((d) => d.id));
      expect((await store.issuing.list(w.a.id, { docType: 'RECEIPT' }, { limit: 10, cursor: null })).items.map((d) => d.id)).toEqual([made[5]!.id]);
      expect((await store.issuing.list(w.a.id, { customerId: w.other.id }, { limit: 10, cursor: null })).items.map((d) => d.id)).toEqual([made[2]!.id]);
      expect((await store.issuing.list(w.b.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
    });

    it('MUT-569: reads the documents dated in a range, both ends inclusive, by type code then number, with their lines', async () => {
      const store = await makeStore();
      const w = await world(store);
      const first = await w.issued(store, w.issue({ documentDate: '2026-11-01' }), 1);
      const second = await w.issued(store, w.issue({ documentDate: '2026-11-10' }), 2);
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', customerId: null, documentDate: '2026-11-05' }), 3);
      const third = await w.issued(store, w.issue({ documentDate: '2026-11-20' }), 4);
      const found = await store.issuing.inRange(w.a.id, '2026-11-05', '2026-11-20');
      expect(found.map((d) => d.id)).toEqual([second.id, third.id, receipt.id]);
      expect(found[0]!.lines).toEqual(second.lines);
      expect((await store.issuing.inRange(w.a.id, '2026-11-01', '2026-11-01')).map((d) => d.id)).toEqual([first.id]);
      expect(await store.issuing.inRange(w.b.id, '2026-01-01', '2026-12-31')).toEqual([]);
    });

    it('MUT-875: pages the documents of one type in a range by number or by date, keyset, whole', async () => {
      const store = await makeStore();
      const w = await world(store);
      const dates = ['2026-11-01', '2026-11-05', '2026-11-05', '2026-11-12', '2026-11-12', '2026-11-12', '2026-11-20'];
      const invoices: Awaited<ReturnType<typeof w.issued>>[] = [];
      for (const [i, documentDate] of dates.entries()) invoices.push(await w.issued(store, w.issue({ documentDate }), i + 1));
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', customerId: null, documentDate: '2026-11-12' }), 20);
      const range = { from: '2026-11-02', to: '2026-11-20' };
      const walk = async (by: 'number' | 'date', limit: number, docType: 'TAX_INVOICE' | 'RECEIPT' = 'TAX_INVOICE') => {
        const pages: string[][] = [];
        let after: { documentDate: string; number: number } | null = null;
        for (;;) {
          const page = await store.issuing.inRangePage(w.a.id, { ...range, docType, by, after, limit });
          if (page.length === 0) break;
          pages.push(page.map((d) => d.id));
          if (page.length < limit) break;
          const last = page[page.length - 1]!;
          after = { documentDate: last.documentDate, number: last.number };
        }
        return pages;
      };
      // The range keeps the second to the seventh invoice; either order, pages of 2 then of 100 hold the same documents.
      const inRange = invoices.slice(1).map((d) => d.id);
      expect(await walk('number', 2)).toEqual([inRange.slice(0, 2), inRange.slice(2, 4), inRange.slice(4)]);
      expect((await walk('date', 2)).flat()).toEqual(inRange);
      expect(await walk('date', 100)).toEqual([inRange]);
      expect(await walk('number', 6)).toEqual([inRange]);
      expect(await walk('date', 1, 'RECEIPT')).toEqual([[receipt.id]]);
      const page = await store.issuing.inRangePage(w.a.id, { ...range, docType: 'TAX_INVOICE', by: 'date', after: null, limit: 3 });
      expect(page).toEqual((await store.issuing.inRange(w.a.id, range.from, range.to)).filter((d) => d.docType === 'TAX_INVOICE').slice(0, 3));
      expect(page[0]!.lines.length).toBeGreaterThan(0);
      expect(await store.issuing.inRangePage(w.b.id, { ...range, docType: 'TAX_INVOICE', by: 'number', after: null, limit: 10 })).toEqual([]);
    });

    it('MUT-1170: counts the documents dated in a range, both ends inclusive, issued by a moment', async () => {
      const store = await makeStore();
      const w = await world(store);
      const first = await w.issued(store, w.issue({ documentDate: '2026-11-01' }), 1);
      await w.issued(store, w.issue({ documentDate: '2026-11-10' }), 2);
      await w.issued(store, w.issue({ documentDate: '2026-12-01' }), 3);
      const late = new Date('2999-01-01T00:00:00Z');
      expect(await store.issuing.countInRange(w.a.id, '2026-11-01', '2026-11-30', late)).toBe(2);
      expect(await store.issuing.countInRange(w.a.id, '2026-11-02', '2026-12-01', late)).toBe(2);
      expect(await store.issuing.countInRange(w.a.id, '2026-11-01', '2026-11-30', new Date(first.issuedAt.getTime() - 1))).toBe(0);
      expect(await store.issuing.countInRange(w.b.id, '2026-01-01', '2026-12-31', late)).toBe(0);
    });

    it('keeps the business’s own tax until a save names it, and never half of one (MUT-2419)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const input = { legalName: 'Olive Ltd', vatId: '', vatIdScheme: 'FREE_TEXT', country: 'GB', dealerType: 'COMPANY' as const, address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, defaultDocumentsPreference: 'ON_PAYMENT' as const, accent: null, signLine: false, signerName: null };
      await store.issuing.putIssuer(w.a.id, { ...input, taxName: 'VAT', taxRateBasisPoints: 2000 }, null, at(1));
      expect((await store.issuing.putIssuer(w.a.id, { ...input, city: 'Leeds' }, 1, at(2)))).toMatchObject({ kind: 'updated', record: { taxName: 'VAT', taxRateBasisPoints: 2000 } });
      expect((await store.issuing.putIssuer(w.a.id, { ...input, taxName: null, taxRateBasisPoints: null }, 2, at(3)))).toMatchObject({ kind: 'updated', record: { taxName: null, taxRateBasisPoints: null } });
    });

    it('the rules’ facts: the confirmed billing country, else the issuer’s (MUT-2639)', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect((await store.issuing.rulesFactsOf([w.a.id])).get(w.a.id)).toEqual({ country: null, confirmed: false, timezone: 'Asia/Jerusalem', defaultCurrency: 'ILS' });
      await store.billingDetails.save({ organizationId: w.a.id, details: { legalName: 'Olive Ltd', addressLine1: '1 High St', city: 'Leeds', postalCode: null, country: 'GB', taxNumber: null }, expectedVersion: 0, userId: w.user.id, at: at(1) });
      const facts = await store.issuing.rulesFactsOf([w.a.id, w.b.id]);
      expect([facts.get(w.a.id), facts.get(w.b.id)]).toMatchObject([{ country: 'GB', confirmed: true }, { country: null, confirmed: false }]);
    });

    it('keeps issuer details with If-Match versions', async () => {
      const store = await makeStore();
      const w = await world(store);
      const input = { legalName: 'Barmajiyat Ltd.', vatId: '123456789', dealerType: 'COMPANY' as const, address: null, city: 'Nazareth', phone: null, email: null, website: null, pricesIncludeVat: false, ...ISSUER_DEFAULTS };
      const created = await store.issuing.putIssuer(w.a.id, input, null, at(1));
      expect(created).toMatchObject({ kind: 'created', record: { legalName: 'Barmajiyat Ltd.', ink: 'BLACK', documentStyle: 'PROFESSIONAL', version: 1 } });
      expect(await store.issuing.putIssuer(w.a.id, input, null, at(2))).toMatchObject({ kind: 'stale' });
      expect(await store.issuing.putIssuer(w.a.id, { ...input, city: 'Haifa' }, 1, at(3))).toMatchObject({ kind: 'updated', record: { city: 'Haifa', version: 2 } });
      expect(await store.issuing.putIssuer(w.a.id, input, 1, at(4))).toMatchObject({ kind: 'stale', record: { version: 2 } });
      expect(await store.issuing.putIssuer(w.b.id, input, 1, at(5))).toEqual({ kind: 'not_found' });
      expect(await store.issuing.getIssuer(w.a.id)).toMatchObject({ city: 'Haifa' });
      expect(await store.issuing.putIssuer(w.a.id, { ...input, ink: 'BLUE', documentStyle: 'MINIMAL', defaultLanguage: 'ar', paymentTermsDays: 30, bankDetails: 'Bank Leumi 10-800-123456', footerNote: 'Thank you' }, 2, at(6))).toMatchObject({
        kind: 'updated',
        record: { ink: 'BLUE', documentStyle: 'MINIMAL', defaultLanguage: 'ar', paymentTermsDays: 30, bankDetails: 'Bank Leumi 10-800-123456', footerNote: 'Thank you', version: 3 },
      });
    });

    it('MUT-742: a document keeps the jurisdiction and pack version it was issued under, and reads them back', async () => {
      const store = await makeStore();
      const w = await world(store);
      const doc = await w.issued(store, w.issue({ jurisdiction: 'SA', jurisdictionPackVersion: '0.1.0' }));
      expect(doc).toMatchObject({ jurisdiction: 'SA', jurisdictionPackVersion: '0.1.0' });
      expect(await store.issuing.getById(w.a.id, doc.id)).toMatchObject({ jurisdiction: 'SA', jurisdictionPackVersion: '0.1.0' });
    });

    it('MUT-742: keeps the issuer tax ID scheme and a tax ID wider than nine digits with the details', async () => {
      const store = await makeStore();
      const w = await world(store);
      const input = { legalName: 'Barmajiyat Ltd.', vatId: 'SA-310122393500003', dealerType: 'COMPANY' as const, address: null, city: null, phone: null, email: null, website: null, pricesIncludeVat: false, ...ISSUER_DEFAULTS, vatIdScheme: 'SA_VAT' };
      expect(await store.issuing.putIssuer(w.a.id, input, null, at(1))).toMatchObject({ kind: 'created', record: { vatId: 'SA-310122393500003', vatIdScheme: 'SA_VAT' } });
      expect(await store.issuing.getIssuer(w.a.id)).toMatchObject({ vatId: 'SA-310122393500003', vatIdScheme: 'SA_VAT' });
    });

    it('MUT-740: keeps the issuer country with the details, IL by default, and replaces it with them', async () => {
      const store = await makeStore();
      const w = await world(store);
      const input = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY' as const, address: null, city: null, phone: null, email: null, website: null, pricesIncludeVat: false, ...ISSUER_DEFAULTS };
      expect(await store.issuing.putIssuer(w.a.id, input, null, at(1))).toMatchObject({ kind: 'created', record: { country: 'IL' } });
      expect(await store.issuing.putIssuer(w.a.id, { ...input, country: 'JO' }, 1, at(2))).toMatchObject({ kind: 'updated', record: { country: 'JO', version: 2 } });
      expect(await store.issuing.getIssuer(w.a.id)).toMatchObject({ country: 'JO' });
    });

    it('MUT-646: stamps each setup step once, per profile', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.issuing.getSetup(w.a.id)).toBeNull();
      expect(await store.issuing.markSetup(w.a.id, 'introSeenAt', at(1))).toMatchObject({ introSeenAt: at(1), numberingAnsweredAt: null, logoId: null });
      expect(await store.issuing.markSetup(w.a.id, 'introSeenAt', at(2))).toMatchObject({ introSeenAt: at(1) });
      expect(await store.issuing.markSetup(w.a.id, 'numberingAnsweredAt', at(3))).toMatchObject({ introSeenAt: at(1), numberingAnsweredAt: at(3), defaultsSavedAt: null });
      expect(await store.issuing.getSetup(w.b.id)).toBeNull();
    });

    it('MUT-571: one Tax Authority connection per profile; the lock runs refreshes one at a time', async () => {
      const store = await makeStore();
      const w = await world(store);
      const row = (version: string) => ({ organizationId: w.a.id, environment: 'sandbox', accessTokenSealed: `v1.a.${version}`, accessExpiresAt: at(10), refreshTokenSealed: `v1.r.${version}`, refreshExpiresAt: at(20), connectedByUserId: w.a.id, connectedAt: at(1) });
      expect(await store.issuing.getTaxConnection(w.a.id)).toBeNull();
      expect(await store.issuing.putTaxConnection(row('1'))).toMatchObject({ accessTokenSealed: 'v1.a.1', version: 1 });
      const seen: string[] = [];
      const refresh = (label: string) =>
        store.issuing.withTaxConnectionLock(w.a.id, async (current) => {
          seen.push(`${label}:${current?.refreshTokenSealed}`);
          await new Promise((resolve) => setTimeout(resolve, 20));
          return { update: current?.refreshTokenSealed === 'v1.r.1' ? row('2') : null, result: label };
        });
      expect(await Promise.all([refresh('first'), refresh('second')])).toEqual(['first', 'second']);
      // The second waited and saw the first's new refresh token, so the spent one was used once.
      expect(seen.map((entry) => entry.split(':')[1]).sort()).toEqual(['v1.r.1', 'v1.r.2']);
      expect(await store.issuing.getTaxConnection(w.a.id)).toMatchObject({ refreshTokenSealed: 'v1.r.2', version: 2 });
      expect(await store.issuing.getTaxConnection(w.b.id)).toBeNull();
      expect(await store.issuing.deleteTaxConnection(w.a.id)).toBe(true);
      expect(await store.issuing.deleteTaxConnection(w.a.id)).toBe(false);
    });

    it('MUT-647: one live external invoice per entry; removing it deletes its file’s attachment', async () => {
      const store = await makeStore();
      const w = await world(store);
      // Fresh ids per run: attachment ids are primary keys, so fixed ones collide in a database an earlier run used.
      const entryId = randomUUID();
      const [a1, a2, a3] = [randomUUID(), randomUUID(), randomUUID()];
      const fileFor = (attachmentId: string) => ({ filename: `${attachmentId}.pdf`, mimeType: 'application/pdf', sizeBytes: 10, storageKey: `attachments/${w.a.id}/${attachmentId}`, customerId: w.customer.id, paymentId: null, requestId: null });
      const input = (attachmentId: string, number: string) => ({ organizationId: w.a.id, entryKind: 'OWED' as const, entryId, attachmentId, number, documentDate: '2026-11-15', createdByUserId: w.user.id, createdAt: at(1) });
      const first = await store.issuing.attachExternal(input(a1, '3381'), fileFor(a1));
      expect(first).toMatchObject({ kind: 'attached', record: { number: '3381', entryKind: 'OWED', entryId, removedAt: null } });
      expect(await store.attachments.getById(w.a.id, a1)).toMatchObject({ kind: 'INVOICE', status: 'READY', invoiceNumber: '3381', invoiceDate: '2026-11-15', customerId: w.customer.id });
      const second = await store.issuing.attachExternal(input(a2, '3382'), fileFor(a2));
      expect(second).toMatchObject({ kind: 'exists', record: { id: first.record.id } });
      expect((await store.issuing.liveExternal(w.a.id, 'OWED', [entryId])).map((x) => x.id)).toEqual([first.record.id]);
      expect(await store.issuing.liveExternal(w.b.id, 'OWED', [entryId])).toEqual([]);
      expect(await store.issuing.removeExternal(w.b.id, first.record.id, at(2))).toBeNull();
      expect(await store.issuing.removeExternal(w.a.id, first.record.id, at(2))).toMatchObject({ removedAt: at(2) });
      expect(await store.attachments.getById(w.a.id, a1)).toBeNull();
      expect(await store.issuing.liveExternal(w.a.id, 'OWED', [entryId])).toEqual([]);
      expect(await store.issuing.removeExternal(w.a.id, first.record.id, at(3))).toBeNull();
      const again = await store.issuing.attachExternal(input(a3, '3390'), fileFor(a3));
      expect(again.kind).toBe('attached');
    });

    /** MUT-660: an Owed / Received the tests below issue for, mark and read. */
    async function recorded(store: LedgerStore, w: Awaited<ReturnType<typeof world>>, gross: number, credit = 0) {
      const owed = await store.receivables.createAdjustment(
        { organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', netMinor: shekels(gross), vatMinor: 0n, grossMinor: shekels(gross), vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: 'Sprint 3', dueDate: '2026-12-01', postingDate: '2026-11-20', postedAt: at(0), createdByUserId: w.user.id, requestId: null },
        at(0),
      );
      if (credit) await store.receivables.credit(w.a.id, owed.id, { amountMinor: shekels(credit), netMinor: shekels(credit), vatMinor: 0n, reason: 'discount', reasonCode: 'OTHER', effectiveDate: '2026-11-21', requestId: null }, at(0));
      return owed;
    }
    const captured = async (store: LedgerStore, w: Awaited<ReturnType<typeof world>>, amount: number, customerId: string | null = w.customer.id) =>
      (await store.payments.capture({ organizationId: w.a.id, customerId, projectId: null, currency: 'ILS', amountMinor: shekels(amount), receivedOn: '2026-11-21', method: 'BANK', notes: null, createdByUserId: w.user.id, requestId: null, captureSource: null }, at(0))).payment;

    it('MUT-660: a tax invoice for a credited Owed is linked: the Owed keeps its origin and money, and takes no second document', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await recorded(store, w, 1_416, 236);
      const before = (await store.receivables.getById(w.a.id, owed.id))!;
      const doc = await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }));
      expect(doc.receivableId).toBe(owed.id);
      expect(await store.receivables.getById(w.a.id, owed.id)).toMatchObject({ origin: 'ADJUSTMENT', grossMinor: shekels(1_416), creditedMinor: shekels(236), version: before.version + 1 });
      expect((await store.receivables.statementSources(w.a.id, w.customer.id, 'ILS')).receivables).toHaveLength(1);
      expect(await store.issuing.issue(w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }), at(2))).toEqual({ kind: 'entry_not_found' });
    });

    it('MUT-660: an invoice-receipt for an allocated Received (a partial payment) is linked: nothing is posted, its Owed keeps its money', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await recorded(store, w, 3_400);
      const payment = await captured(store, w, 1_180);
      await store.payments.allocate(w.a.id, payment.id, [{ receivableId: owed.id, amountMinor: shekels(1_180) }], at(0));
      const doc = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', fromEntry: { kind: 'payment', id: payment.id } }));
      expect(doc).toMatchObject({ paymentId: payment.id, receivableId: null });
      expect(await store.payments.getById(w.a.id, payment.id)).toMatchObject({ origin: 'CAPTURE', allocatedMinor: shekels(1_180) });
      expect(await store.receivables.getById(w.a.id, owed.id)).toMatchObject({ origin: 'ADJUSTMENT', grossMinor: shekels(3_400), paidMinor: shekels(1_180) });
      const sources = await store.receivables.statementSources(w.a.id, w.customer.id, 'ILS');
      expect([sources.receivables.length, sources.payments.length]).toEqual([1, 1]);
      expect(await store.issuing.issue(w.issue({ docType: 'RECEIPT', fromEntry: { kind: 'payment', id: payment.id } }), at(2))).toEqual({ kind: 'entry_not_found' });
    });

    it('MUT-660: a receipt for a Received allocated to a tax-invoiced Owed is linked and keeps its invoice; nothing is allocated twice', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await recorded(store, w, 1_416, 236);
      const invoice = await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }));
      const payment = await captured(store, w, 500);
      await store.payments.allocate(w.a.id, payment.id, [{ receivableId: owed.id, amountMinor: shekels(500) }], at(0));
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 500, appliesToDocumentId: invoice.id, fromEntry: { kind: 'payment', id: payment.id } }), 2);
      expect(receipt).toMatchObject({ originalId: invoice.id, paymentId: payment.id });
      expect(await store.receivables.getById(w.a.id, owed.id)).toMatchObject({ paidMinor: shekels(500) });
    });

    it('MUT-2828: a linked receipt puts a payment that paid nothing yet on the invoice it names, up to what is owed', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const app = async (amount: number) => (await store.payments.create({ organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', amountMinor: shekels(amount), receivedOn: '2026-11-21', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] }, at(0))).payment;
      const [payment, more] = [await app(1_180), await app(2_000)];
      const receiptFor = (id: string, amount: number) => w.issue({ docType: 'RECEIPT', amount, appliesToDocumentId: invoice.id, fromEntry: { kind: 'payment', id } });
      // More than it owes: the receipt is issued as before and only linked; the person is asked instead (MUT-2829).
      await w.issued(store, receiptFor(more.id, 2_000), 2);
      expect(await store.receivables.getById(w.a.id, invoice.receivableId!)).toMatchObject({ paidMinor: 0n, status: 'OPEN' });
      const receipt = await w.issued(store, receiptFor(payment.id, 1_180), 2);
      expect(receipt).toMatchObject({ originalId: invoice.id, paymentId: payment.id, receivableId: null });
      expect(await store.payments.getById(w.a.id, payment.id)).toMatchObject({ origin: 'INTEGRATION', status: 'POSTED', allocatedMinor: shekels(1_180) });
      expect(await store.receivables.getById(w.a.id, invoice.receivableId!)).toMatchObject({ paidMinor: shekels(1_180), status: 'SETTLED' });
      expect(await store.payments.listAllocations(w.a.id, payment.id)).toEqual([expect.objectContaining({ receivableId: invoice.receivableId, amountMinor: shekels(1_180) })]);
      expect(await store.payments.getById(w.a.id, more.id)).toMatchObject({ allocatedMinor: 0n });
      expect(await store.issuing.issue(w.issue({ docType: 'RECEIPT', amount: 1_180, appliesToDocumentId: invoice.id }), at(3))).toEqual({ kind: 'exceeds_outstanding', outstandingMinor: 0n });
    });

    it('MUT-2829: a payment that has its receipt is put on the invoice it was for, once, and taken off again', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 2_360 }), 2);
      const before = (await store.payments.getById(w.a.id, receipt.paymentId!))!;
      const on = { documentId: invoice.id, receivableId: invoice.receivableId!, paymentId: before.id };
      expect(await store.issuing.takePaymentOffInvoice(w.a.id, on, at(3))).toEqual({ kind: 'not_found' });
      const both = await Promise.all([1, 2].map(() => store.issuing.putPaymentOnInvoice(w.a.id, { ...on, expectedVersion: before.version }, at(3))));
      expect(both.map((r) => r.kind).sort()).toEqual(['done', 'stale']);
      expect(both.find((r) => r.kind === 'done')).toMatchObject({ amountMinor: shekels(1_180), payment: { allocatedMinor: shekels(1_180) }, receivable: { status: 'SETTLED', paidMinor: shekels(1_180) } });
      expect(await store.issuing.takePaymentOffInvoice(w.a.id, { ...on, documentId: receipt.id }, at(4))).toEqual({ kind: 'not_found' });
      expect(await store.issuing.takePaymentOffInvoice(w.a.id, on, at(4))).toMatchObject({ kind: 'done', payment: { allocatedMinor: 0n }, receivable: { status: 'OPEN', paidMinor: 0n } });
      expect(await store.issuing.takePaymentOffInvoice(w.a.id, on, at(5))).toMatchObject({ kind: 'done', changed: false, payment: { allocatedMinor: 0n } });
      expect(await store.payments.listAllocations(w.a.id, before.id)).toEqual([]);
      // The receipt has a tax invoice of its own now: its money is another sale's.
      await w.issued(store, w.issue({ amount: 2_000, appliesToDocumentId: receipt.id }), 6);
      const now = (await store.payments.getById(w.a.id, before.id))!;
      expect(await store.issuing.putPaymentOnInvoice(w.a.id, { ...on, expectedVersion: now.version }, at(7))).toEqual({ kind: 'not_usable' });
    });

    it('MUT-2829: a receipt that names the invoice but did not pay it is put on it; what was written off is not paid again', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const more = (await store.payments.create({ organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', amountMinor: shekels(2_000), receivedOn: '2026-11-21', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] }, at(1))).payment;
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 2_000, appliesToDocumentId: invoice.id, fromEntry: { kind: 'payment', id: more.id } }), 2);
      expect(receipt.originalId).toBe(invoice.id);
      const part = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 600 }), 2);
      const put = async (paymentId: string, ms: number) => {
        const { version } = (await store.payments.getById(w.a.id, paymentId))!;
        return store.issuing.putPaymentOnInvoice(w.a.id, { documentId: invoice.id, receivableId: invoice.receivableId!, paymentId, expectedVersion: version }, at(ms));
      };
      expect(await put(part.paymentId!, 3)).toMatchObject({ kind: 'done', amountMinor: shekels(600) });
      expect((await store.receivables.writeOff(w.a.id, invoice.receivableId!, { date: '2026-11-25', reason: null }, at(4))).kind).toBe('done');
      expect((await store.issuing.takePaymentOffInvoice(w.a.id, { documentId: invoice.id, receivableId: invoice.receivableId!, paymentId: part.paymentId! }, at(5))).kind).toBe('done');
      expect(await put(more.id, 6)).toMatchObject({ kind: 'done', amountMinor: shekels(600), receivable: { status: 'SETTLED', paidMinor: shekels(600), writtenOffMinor: shekels(580) } });
    });

    it('MUT-2829: a receipt dated before the invoice moves its VAT, so neither month may be closed', async () => {
      const store = await makeStore();
      const w = await world(store);
      const receiptIn = (documentDate: string) => w.issued(store, w.issue({ docType: 'RECEIPT', amount: 1_180, documentDate, payment: { method: 'BANK', reference: null, receivedOn: documentDate } }), 1);
      const early = await receiptIn('2026-10-20');
      const theirs = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 1_180, customerId: w.other.id, documentDate: '2026-10-20', payment: { method: 'BANK', reference: null, receivedOn: '2026-10-20' } }), 1);
      const late = await receiptIn('2026-11-10');
      const invoice = await w.issued(store, w.issue({ documentDate: '2026-11-22' }), 2);
      const on = (paymentId: string) => ({ documentId: invoice.id, receivableId: invoice.receivableId!, paymentId });
      await store.organizations.closeMonth(w.a.id, '2026-10', null, at(3), { actorId: w.user.id, requestId: null });
      await expect(store.issuing.putPaymentOnInvoice(w.a.id, { ...on(early.paymentId!), expectedVersion: 1 }, at(4))).rejects.toMatchObject({ name: 'PeriodClosed', month: '2026-10' });
      expect(await store.receivables.getById(w.a.id, invoice.receivableId!)).toMatchObject({ paidMinor: 0n });
      expect(await store.issuing.putPaymentOnInvoice(w.a.id, { ...on(theirs.paymentId!), expectedVersion: 1 }, at(4))).toEqual({ kind: 'not_found' });
      // In the invoice's own month nothing moves, closed or not.
      await store.organizations.closeMonth(w.a.id, '2026-11', null, at(5), { actorId: w.user.id, requestId: null });
      expect((await store.issuing.putPaymentOnInvoice(w.a.id, { ...on(late.paymentId!), expectedVersion: 1 }, at(6))).kind).toBe('done');
    });

    it('MUT-2836: money a credit note freed goes on the replacement invoice, and off it, though its receipt\'s month is closed', async () => {
      const store = await makeStore();
      const w = await world(store);
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 1_180, documentDate: '2026-10-20', payment: { method: 'BANK', reference: null, receivedOn: '2026-10-20' } }), 1);
      const first = await w.issued(store, w.issue({ documentDate: '2026-10-21' }), 2);
      const on = (d: typeof first) => ({ documentId: d.id, receivableId: d.receivableId!, paymentId: receipt.paymentId! });
      const put = async (d: typeof first, ms: number) => store.issuing.putPaymentOnInvoice(w.a.id, { ...on(d), expectedVersion: (await store.payments.getById(w.a.id, receipt.paymentId!))!.version }, at(ms));
      expect((await put(first, 3)).kind).toBe('done');
      await store.organizations.closeMonth(w.a.id, '2026-10', null, at(4), { actorId: w.user.id, requestId: null });
      await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', originalId: first.id, payment: null, paidPart: { mode: 'KEEP' } }), 5);
      const second = await w.issued(store, w.issue({ documentDate: '2026-11-22' }), 6);
      expect((await put(second, 7)).kind).toBe('done');
      expect((await store.issuing.takePaymentOffInvoice(w.a.id, on(second), at(8))).kind).toBe('done');
    });

    it('MUT-2835: a receipt partly used takes a tax invoice for the rest, which posts an Owed that the rest pays', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 2_360 }), 2);
      const paymentId = receipt.paymentId!;
      const version = async () => (await store.payments.getById(w.a.id, paymentId))!.version;
      expect((await store.issuing.putPaymentOnInvoice(w.a.id, { documentId: invoice.id, receivableId: invoice.receivableId!, paymentId, expectedVersion: await version() }, at(3))).kind).toBe('done');
      const rest = (amount = 1_000) => w.issue({ amount, appliesToDocumentId: receipt.id, dueDate: null });
      expect(await store.issuing.issue(rest(2_000), at(4))).toEqual({ kind: 'original_refused', reason: 'AMOUNT_MISMATCH' });
      const both = await Promise.all([rest(), rest()].map((input) => store.issuing.issue(input, at(4))));
      expect(both.map((r) => r.kind).sort()).toEqual(['issued', 'original_refused']);
      expect(both).toContainEqual({ kind: 'original_refused', reason: 'RECEIPT_PAYS_INVOICE' });
      const own = both.flatMap((r) => (r.kind === 'issued' ? [r.document] : []))[0]!;
      expect(own).toMatchObject({ originalId: receipt.id, paymentId: null });
      expect(await store.receivables.getById(w.a.id, own.receivableId!)).toMatchObject({ origin: 'ISSUED_DOCUMENT', originId: own.id, status: 'SETTLED', paidMinor: shekels(1_180) });
      expect(await store.payments.getById(w.a.id, paymentId)).toMatchObject({ allocatedMinor: shekels(2_360) });
      // Credited and the money kept: that part is free again and takes another.
      await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', originalId: own.id, payment: null, paidPart: { mode: 'KEEP' } }), 5);
      const again = await w.issued(store, rest(), 6);
      expect(again.receivableId).not.toBeNull();
      // Both credited: all of it is free again, and the ledger holds it as the client's, so its invoice still posts an Owed.
      for (const [document, ms] of [[again, 7], [invoice, 8]] as const) await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', originalId: document.id, payment: null, paidPart: { mode: 'KEEP' } }), ms);
      expect(await store.payments.getById(w.a.id, paymentId)).toMatchObject({ allocatedMinor: 0n });
      const whole = await w.issued(store, rest(2_000), 9);
      expect(await store.receivables.getById(w.a.id, whole.receivableId!)).toMatchObject({ status: 'SETTLED', paidMinor: shekels(2_360) });
    });

    it('MUT-2835: a receipt whose money only an Undo took off keeps the tax invoice that posts nothing', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 1_180 }), 2);
      const on = { documentId: invoice.id, receivableId: invoice.receivableId!, paymentId: receipt.paymentId! };
      await store.issuing.putPaymentOnInvoice(w.a.id, { ...on, expectedVersion: (await store.payments.getById(w.a.id, on.paymentId))!.version }, at(3));
      expect((await store.issuing.takePaymentOffInvoice(w.a.id, on, at(4))).kind).toBe('done');
      expect(await w.issued(store, w.issue({ appliesToDocumentId: receipt.id, dueDate: null }), 5)).toMatchObject({ receivableId: null, paymentId: on.paymentId });
    });

    it('MUT-2829: Undo answers nothing to undo once a credit note split what was put back on the invoice', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 1_180 }), 2);
      const on = { documentId: invoice.id, receivableId: invoice.receivableId!, paymentId: receipt.paymentId! };
      const put = async (ms: number) => store.issuing.putPaymentOnInvoice(w.a.id, { ...on, expectedVersion: (await store.payments.getById(w.a.id, on.paymentId))!.version }, at(ms));
      expect((await put(3)).kind).toBe('done');
      expect((await store.issuing.takePaymentOffInvoice(w.a.id, on, at(4))).kind).toBe('done');
      expect((await put(5)).kind).toBe('done');
      await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', amount: 200, originalId: invoice.id, payment: null, paidPart: { mode: 'KEEP' } }), 6);
      expect((await store.payments.listAllocations(w.a.id, on.paymentId)).length).toBe(1);
      expect(await store.issuing.takePaymentOffInvoice(w.a.id, on, at(7))).toEqual({ kind: 'not_found' });
    });

    it('MUT-660: money received with no client takes a linked invoice-receipt (no Owed without a client)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const payment = await captured(store, w, 1_180, null);
      const doc = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', customerId: null, customer: {}, fromEntry: { kind: 'payment', id: payment.id } }));
      expect(doc).toMatchObject({ customerId: null, paymentId: payment.id, receivableId: null });
      expect(await store.payments.getById(w.a.id, payment.id)).toMatchObject({ origin: 'CAPTURE', allocatedMinor: 0n });
    });

    it('MUT-660: dueInputs hands documentsDue what it needs; issuing and the client preference change what is due', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.issuing.dueInputs(w.a.id)).toMatchObject({ dealerType: null, defaultPreference: 'ON_PAYMENT', receivables: [], payments: [] });
      const owed = await recorded(store, w, 1_180);
      const payment = await captured(store, w, 300);
      await store.customers.update(w.a.id, w.customer.id, w.customer.version, { documentsPreference: 'TAX_INVOICE_FIRST' }, at(1));
      const due = async () => documentsDue(await store.issuing.dueInputs(w.a.id), IL_PACK).map((d) => `${d.entry.kind}:${d.kind}`);
      expect(await due()).toEqual(['receivable:TAX_INVOICE', 'payment:TAX_INVOICE_RECEIPT']);
      const invoice = await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }));
      const inputs = await store.issuing.dueInputs(w.a.id);
      expect(inputs.payments.map((p) => [p.id, p.documented, p.allocations.length])).toEqual([[payment.id, false, 0]]);
      expect(inputs.receivables.find((r) => r.id === owed.id)).toMatchObject({ origin: 'ISSUED_DOCUMENT', documented: true, taxInvoiceId: invoice.id });
      expect(await due()).toEqual(['payment:RECEIPT']);
      expect(await store.issuing.dueInputs(w.b.id)).toMatchObject({ receivables: [], payments: [] });
    });

    it('MUT-2386: dueInputs carries what the income amounts read of each entry', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await recorded(store, w, 1_180);
      const payment = await captured(store, w, 300);
      const inputs = await store.issuing.dueInputs(w.a.id);
      expect(inputs.receivables.find((r) => r.id === owed.id)).toMatchObject({ writtenOffMinor: 0n, dueDate: owed.dueDate, title: owed.title, customerName: w.customer.name });
      expect(inputs.payments.find((p) => p.id === payment.id)).toMatchObject({ allocatedMinor: 0n, customerName: w.customer.name });
      const loose = await captured(store, w, 100, null);
      expect((await store.issuing.dueInputs(w.a.id)).payments.find((p) => p.id === loose.id)).toMatchObject({ customerName: null });
    });

    it('MUT-2390: the payment that corrects a document\'s later payment line is documented, as one that corrects its first line is', async () => {
      const store = await makeStore();
      const w = await world(store);
      const base = { reference: null, cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, receivedOn: '2026-11-22' };
      const paymentLines = [{ ...base, method: 'CASH' as const, amountMinor: shekels(180) }, { ...base, method: 'BANK' as const, amountMinor: shekels(1_000) }];
      const doc = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', payment: { method: 'CASH', reference: null, receivedOn: '2026-11-22' }, paymentLines }));
      const corrected = async (index: number, ms: number) => {
        const original = (await store.payments.getById(w.a.id, doc.paymentLines[index]!.paymentId!))!;
        const replacement = { organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS' as const, amountMinor: original.amountMinor, receivedOn: '2026-11-22', method: 'BANK' as const, reference: null, receiptNumber: null, notes: null, requestId: null, createdByUserId: w.user.id, origin: 'INTEGRATION' as const, captureSource: null, allocations: [] };
        return (await store.payments.correct(w.a.id, original.id, { expectedVersion: original.version, reason: 'WRONG_DATE', reasonCode: 'WRONG_DATE', replacement }, at(ms)))!.payment;
      };
      const first = await corrected(0, 10);
      const later = await corrected(1, 20);
      const inputs = await store.issuing.dueInputs(w.a.id);
      expect(inputs.payments.map((p) => p.id)).toEqual([]);
      expect(documentsDue(inputs, IL_PACK)).toEqual([]);
      const context = await store.issuing.incomeContext(w.a.id, [first.id, later.id]);
      expect([first.id, later.id].map((id) => context.payments.get(id)!.documented)).toEqual([true, true]);
    });

    it('MUT-2390: a written-off Owed is due no document; what was paid on it is, and undoing the write-off brings the Owed back', async () => {
      const store = await makeStore();
      const w = await world(store);
      await store.customers.update(w.a.id, w.customer.id, w.customer.version, { documentsPreference: 'TAX_INVOICE_FIRST' }, at(1));
      const unpaid = await recorded(store, w, 1_180);
      const due = async () => documentsDue(await store.issuing.dueInputs(w.a.id), IL_PACK).map((d) => `${d.entry.id}:${d.kind}:${d.amountMinor}`);
      expect(await due()).toEqual([`${unpaid.id}:TAX_INVOICE:118000`]);
      expect((await store.receivables.writeOff(w.a.id, unpaid.id, { date: '2026-11-25', reason: null }, at(5))).kind).toBe('done');
      expect(await due()).toEqual([]);
      await store.receivables.undoWriteOff(w.a.id, unpaid.id, { amountMinor: null }, at(6));
      expect(await due()).toEqual([`${unpaid.id}:TAX_INVOICE:118000`]);
      const payment = await captured(store, w, 472);
      await store.payments.allocate(w.a.id, payment.id, [{ receivableId: unpaid.id, amountMinor: shekels(472) }], at(7));
      expect(await due()).toEqual([`${unpaid.id}:TAX_INVOICE:118000`]);
      await store.receivables.writeOff(w.a.id, unpaid.id, { date: '2026-11-25', reason: null }, at(8));
      expect(await due()).toEqual([`${payment.id}:TAX_INVOICE_RECEIPT:47200`]);
      const doc = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', amount: 400, fromEntry: { kind: 'payment', id: payment.id } }), 9);
      expect(doc.grossMinor).toBe(shekels(472));
      expect(await due()).toEqual([]);
    });

    it('MUT-2390: new money is never due a receipt for a tax invoice whose rest was written off', async () => {
      const store = await makeStore();
      const w = await world(store);
      await store.customers.update(w.a.id, w.customer.id, w.customer.version, { documentsPreference: 'TAX_INVOICE_FIRST' }, at(1));
      // A credited Owed keeps its money when it is invoiced, so a person's payment can pay it (MUT-660).
      const owed = await recorded(store, w, 1_416, 236);
      await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }), 2);
      const part = await captured(store, w, 180);
      await store.payments.allocate(w.a.id, part.id, [{ receivableId: owed.id, amountMinor: shekels(180) }], at(3));
      await store.receivables.writeOff(w.a.id, owed.id, { date: '2026-11-25', reason: null }, at(4));
      const fresh = await captured(store, w, 500);
      const item = documentsDue(await store.issuing.dueInputs(w.a.id), IL_PACK).find((d) => d.entry.id === fresh.id);
      expect(item).toMatchObject({ kind: 'TAX_INVOICE_RECEIPT', amountMinor: shekels(500) });
      expect(item!.appliesToDocumentId).toBeUndefined();
    });

    it('MUT-2195: after a tax invoice bills a payment request\'s open amount, a payment on its Owed is due a receipt for the tax invoice, and it issues', async () => {
      const store = await makeStore();
      const w = await world(store);
      const request = await w.issued(store, w.issue({ docType: 'PAYMENT_REQUEST' }));
      const owedId = request.receivableId!;
      const pay = async (amount: number, ms: number) => {
        const payment = await captured(store, w, amount);
        await store.payments.allocate(w.a.id, payment.id, [{ receivableId: owedId, amountMinor: shekels(amount) }], at(ms));
        return payment;
      };
      const due = async () => documentsDue(await store.issuing.dueInputs(w.a.id), IL_PACK).map((d) => ({ entry: d.entry.id, kind: d.kind, appliesTo: d.appliesToDocumentId, issuable: d.issuable }));
      const first = await pay(118, 2);
      expect(await due()).toEqual([{ entry: first.id, kind: 'TAX_INVOICE_RECEIPT', appliesTo: request.id, issuable: true }]);
      await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', amount: 100, appliesToDocumentId: request.id, fromEntry: { kind: 'payment', id: first.id } }), 3);
      const invoice = await w.issued(store, w.issue({ amount: 900, appliesToDocumentId: request.id, dueDate: null }), 4);
      expect(invoice).toMatchObject({ receivableId: null, shareReceivableId: owedId });
      expect((await store.issuing.dueInputs(w.a.id)).receivables.find((r) => r.id === owedId)).toMatchObject({ documented: true, taxInvoiceId: invoice.id, paymentRequestId: request.id });
      const later = await pay(500, 5);
      expect(await due()).toEqual([{ entry: later.id, kind: 'RECEIPT', appliesTo: invoice.id, issuable: true }]);
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 500, appliesToDocumentId: invoice.id, fromEntry: { kind: 'payment', id: later.id } }), 6);
      expect(receipt).toMatchObject({ originalId: invoice.id, paymentId: later.id, vatMinor: 0n });
      expect(await due()).toEqual([]);
      // Money of a "tax invoice first" client that names no Owed yet is a receipt for that tax invoice too.
      await store.customers.update(w.a.id, w.customer.id, w.customer.version, { documentsPreference: 'TAX_INVOICE_FIRST' }, at(7));
      const loose = await captured(store, w, 200);
      expect(await due()).toEqual([{ entry: loose.id, kind: 'RECEIPT', appliesTo: invoice.id, issuable: true }]);
      await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 200, appliesToDocumentId: invoice.id, fromEntry: { kind: 'payment', id: loose.id } }), 8);
      expect(await store.receivables.getById(w.a.id, owedId)).toMatchObject({ paidMinor: shekels(818), status: 'OPEN' });
      expect(await due()).toEqual([]);
    });

    describe('MUT-2194: a credit note on a tax invoice with no Owed of its own', () => {
      const note = (w: Awaited<ReturnType<typeof world>>, originalId: string, amount = 1_000, over: Partial<IssueDocumentInput> = {}) => w.issue({ docType: 'CREDIT_NOTE', amount, originalId, titlePrefix: 'חשבונית זיכוי', dueDate: null, ...over });

      it('a receipt\'s: no ledger row moves; credited in parts up to its total, then the receipt takes a new tax invoice', async () => {
        const store = await makeStore();
        const w = await world(store);
        const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 1_180 }));
        const forReceipt = () => w.issue({ appliesToDocumentId: receipt.id, dueDate: null });
        const invoice = await w.issued(store, forReceipt(), 2);
        const before = await store.payments.getById(w.a.id, receipt.paymentId!);
        expect(await store.issuing.issue(note(w, invoice.id, 1_000, { customerId: w.other.id }), at(3))).toEqual({ kind: 'original_not_found' });
        const part = await w.issued(store, note(w, invoice.id, 400), 4);
        expect(part).toMatchObject({ originalId: invoice.id, creditId: null, refundId: null, receivableId: null, paymentId: null, grossMinor: shekels(472) });
        expect(await store.issuing.issue(forReceipt(), at(5))).toEqual({ kind: 'original_refused', reason: 'RECEIPT_ALREADY_DOCUMENTED' });
        expect(await store.issuing.issue(note(w, invoice.id, 1_000), at(6))).toEqual({ kind: 'credit_exceeds_original', maximumMinor: shekels(708) });
        await w.issued(store, note(w, invoice.id, 600), 7);
        expect(await store.payments.getById(w.a.id, receipt.paymentId!)).toEqual(before);
        expect((await store.receivables.list(w.a.id, {}, { limit: 50, cursor: null })).items).toEqual([]);
        const again = await w.issued(store, forReceipt(), 8);
        expect(again).toMatchObject({ originalId: receipt.id, paymentId: receipt.paymentId });
      });

      it('a request\'s: whole, while nothing was paid on it; the request opens again and its Owed still owes it', async () => {
        const store = await makeStore();
        const w = await world(store);
        const request = await w.issued(store, w.issue({ docType: 'PAYMENT_REQUEST' }));
        const owed = () => store.receivables.getById(w.a.id, request.receivableId!);
        const forRequest = () => w.issue({ appliesToDocumentId: request.id, dueDate: null });
        const invoice = await w.issued(store, forRequest(), 2);
        const before = await owed();
        expect(await store.issuing.issue(note(w, invoice.id, 400), at(3))).toEqual({ kind: 'original_refused', reason: 'AMOUNT_MISMATCH' });
        const credited = await w.issued(store, note(w, invoice.id), 4);
        expect(credited).toMatchObject({ originalId: invoice.id, creditId: null, grossMinor: shekels(1_180) });
        expect(await owed()).toMatchObject({ grossMinor: before!.grossMinor, paidMinor: 0n, creditedMinor: 0n, status: 'OPEN' });
        expect((await store.issuing.paymentRequestFacts(w.a.id, [request.id])).get(request.id)).toMatchObject({ status: 'UNPAID', coveredMinor: 0n });
        // The credited tax invoice takes no money and no second credit note; a payment is due the request's document again.
        expect(await store.issuing.issue(w.issue({ docType: 'RECEIPT', amount: 100, appliesToDocumentId: invoice.id }), at(5))).toEqual({ kind: 'exceeds_outstanding', outstandingMinor: 0n });
        expect(await store.issuing.issue(note(w, invoice.id), at(6))).toEqual({ kind: 'credit_exceeds_original', maximumMinor: 0n });
        expect((await store.issuing.dueInputs(w.a.id)).receivables.find((r) => r.id === request.receivableId)).toMatchObject({ documented: false, taxInvoiceId: null, paymentRequestId: request.id });
        // Billed again: a tax invoice/receipt for part, then a tax invoice for the rest, which reads its own part only.
        await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', amount: 400, appliesToDocumentId: request.id }), 7);
        const rest = await w.issued(store, w.issue({ amount: 600, appliesToDocumentId: request.id, dueDate: null }), 8);
        expect(rest).toMatchObject({ shareReceivableId: request.receivableId, grossMinor: shekels(708) });
        expect((await store.issuing.dueInputs(w.a.id)).receivables.find((r) => r.id === request.receivableId)).toMatchObject({ documented: true, taxInvoiceId: rest.id });
        await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 200, appliesToDocumentId: rest.id }), 9);
        expect(await store.issuing.issue(note(w, rest.id, 600), at(10))).toEqual({ kind: 'original_paid', outstandingMinor: shekels(508) });
      });

      it('a request can be cancelled once its tax invoice is credited', async () => {
        const store = await makeStore();
        const w = await world(store);
        const request = await w.issued(store, w.issue({ docType: 'PAYMENT_REQUEST' }));
        const invoice = await w.issued(store, w.issue({ appliesToDocumentId: request.id, dueDate: null }), 2);
        const cancel = (ms: number) => store.issuing.cancelPaymentRequest(w.a.id, request.id, { reason: null, requestKey: `cx-${unique()}`, userId: w.user.id }, at(ms));
        expect(await cancel(3)).toEqual({ kind: 'has_documents' });
        await w.issued(store, note(w, invoice.id), 4);
        expect((await cancel(5)).kind).toBe('cancelled');
      });
    });

    it('MUT-660: setNotForInvoice marks and unmarks all or nothing, is idempotent, checks versions and refuses a tax document', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await recorded(store, w, 2_000);
      const payment = await captured(store, w, 300);
      const items = [{ kind: 'receivable' as const, id: owed.id }, { kind: 'payment' as const, id: payment.id }];
      const done = await store.issuing.setNotForInvoice(w.a.id, items, true, at(1));
      expect(done).toMatchObject({ kind: 'done', changed: 2 });
      expect(await store.receivables.getById(w.a.id, owed.id)).toMatchObject({ notForInvoice: true, version: owed.version + 1 });
      expect(await store.payments.getById(w.a.id, payment.id)).toMatchObject({ notForInvoice: true, version: payment.version + 1 });
      expect(await store.issuing.setNotForInvoice(w.a.id, items, true, at(2))).toMatchObject({ kind: 'done', changed: 0 });
      expect(await store.issuing.setNotForInvoice(w.a.id, [{ kind: 'payment', id: payment.id, expectedVersion: payment.version }], false, at(3))).toMatchObject({ kind: 'stale', version: payment.version + 1 });
      expect(await store.issuing.setNotForInvoice(w.b.id, items, false, at(3))).toMatchObject({ kind: 'not_found' });
      expect(await store.issuing.setNotForInvoice(w.a.id, items, false, at(4))).toMatchObject({ kind: 'done', changed: 2 });
      const linked = await recorded(store, w, 1_416, 236);
      await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: linked.id } }));
      // One refused: nothing changes (all or nothing).
      expect(await store.issuing.setNotForInvoice(w.a.id, [...items, { kind: 'receivable', id: linked.id }], true, at(5))).toMatchObject({ kind: 'has_tax_document', item: { id: linked.id } });
      expect(await store.payments.getById(w.a.id, payment.id)).toMatchObject({ notForInvoice: false });
      // A receipt doesn't block the mark; an invoice-receipt does.
      const receiptPaid = await captured(store, w, 100, null);
      await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 100, customerId: null, customer: {}, fromEntry: { kind: 'payment', id: receiptPaid.id } }), 6);
      expect(await store.issuing.setNotForInvoice(w.a.id, [{ kind: 'payment', id: receiptPaid.id }], true, at(7))).toMatchObject({ kind: 'done', changed: 1 });
      const invoicePaid = await captured(store, w, 1_180);
      await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', fromEntry: { kind: 'payment', id: invoicePaid.id } }), 8);
      expect(await store.issuing.setNotForInvoice(w.a.id, [{ kind: 'payment', id: invoicePaid.id }], true, at(9))).toMatchObject({ kind: 'has_tax_document' });
    });

    it('MUT-660: a credit note cancelling the whole tax invoice lets its Owed be marked again', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await recorded(store, w, 1_416, 236);
      const invoice = await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }));
      await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', originalId: invoice.id, dueDate: null }), 2);
      expect(await store.issuing.setNotForInvoice(w.a.id, [{ kind: 'receivable', id: owed.id }], true, at(3))).toMatchObject({ kind: 'done', changed: 1 });
    });

    it('MUT-660: incomeContext gives the split its links, allocations and preferences', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await recorded(store, w, 2_000);
      const loose = await captured(store, w, 300);
      const allocated = await captured(store, w, 500);
      await store.payments.allocate(w.a.id, allocated.id, [{ receivableId: owed.id, amountMinor: shekels(500) }], at(0));
      const invoiced = await captured(store, w, 1_180);
      await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', fromEntry: { kind: 'payment', id: invoiced.id } }));
      await store.customers.update(w.a.id, w.customer.id, w.customer.version, { documentsPreference: 'NO_DOCUMENT' }, at(1));
      const ctx = await store.issuing.incomeContext(w.a.id, [loose.id, allocated.id, invoiced.id]);
      expect(ctx.defaultPreference).toBe('ON_PAYMENT');
      expect(ctx.preferences.get(w.customer.id)).toBe('NO_DOCUMENT');
      expect(ctx.receivables.get(owed.id)).toEqual({ customerId: w.customer.id, notForInvoice: false });
      expect(ctx.payments.get(loose.id)).toEqual({ documented: false, externalInvoice: false, allocations: [], documentedShares: [] });
      expect(ctx.payments.get(allocated.id)).toEqual({ documented: false, externalInvoice: false, allocations: [{ receivableId: owed.id, amountMinor: shekels(500) }], documentedShares: [] });
      expect(ctx.payments.get(invoiced.id)?.documented).toBe(true);
      expect((await store.issuing.incomeContext(w.b.id, [loose.id])).payments.size).toBe(0);
    });

    it('MUT-85 (ADR-372): a lump sum takes one linked document per share, and stays due for the shares without one', async () => {
      const store = await makeStore();
      const w = await world(store);
      const first = await recorded(store, w, 1_180);
      const second = await recorded(store, w, 2_360);
      const { payment } = await store.payments.create(
        { organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', amountMinor: shekels(3_540), receivedOn: '2026-11-21', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: w.user.id, origin: 'CAPTURE', captureSource: null, allocations: [{ receivableId: first.id, amountMinor: shekels(1_180) }, { receivableId: second.id, amountMinor: shekels(2_360) }] },
        at(0),
      );
      const share = (receivableId: string, amount: number, requestKey = `key-${Math.random()}`) =>
        w.issue({ docType: 'TAX_INVOICE_RECEIPT', amount, requestKey, fromEntry: { kind: 'payment', id: payment.id, shareOf: receivableId } });
      // The whole transfer's amount is not a share's.
      expect(await store.issuing.issue(share(first.id, 3_000), at(1))).toMatchObject({ kind: 'entry_mismatch', field: 'amount' });
      // An Owed the payment doesn't pay is no share of it.
      const stranger = await recorded(store, w, 1_180);
      expect(await store.issuing.issue(share(stranger.id, 1_000), at(1))).toEqual({ kind: 'entry_not_found' });

      const doc = await w.issued(store, share(first.id, 1_000), 2);
      expect(doc).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', grossMinor: shekels(1_180), paymentId: payment.id, shareReceivableId: first.id, receivableId: null });
      expect(await store.issuing.getById(w.a.id, doc.id)).toMatchObject({ shareReceivableId: first.id });
      // Linked only: the payment and both Owed keep their money.
      expect(await store.payments.getById(w.a.id, payment.id)).toMatchObject({ origin: 'CAPTURE', allocatedMinor: shekels(3_540) });
      expect(await store.receivables.getById(w.a.id, first.id)).toMatchObject({ origin: 'ADJUSTMENT', status: 'SETTLED' });
      // The same share takes no second document; the other share still can.
      expect(await store.issuing.issue(share(first.id, 1_000), at(3))).toEqual({ kind: 'entry_not_found' });
      expect(await store.issuing.moneyDocumentOn(w.a.id, payment.id, first.id)).toMatchObject({ id: doc.id });
      expect(await store.issuing.moneyDocumentOn(w.a.id, payment.id, second.id)).toBeNull();
      expect(await store.issuing.moneyDocumentOn(w.a.id, payment.id)).toMatchObject({ id: doc.id });
      // MUT-2845: only the share with its document is fixed; the other can still be corrected.
      expect(await store.issuing.documentedReceivables(w.a.id, [first.id, second.id, stranger.id])).toEqual([first.id]);

      const inputs = await store.issuing.dueInputs(w.a.id);
      expect(inputs.payments.find((p) => p.id === payment.id)).toMatchObject({ documented: false, documentedShares: [first.id] });
      const ctx = await store.issuing.incomeContext(w.a.id, [payment.id]);
      expect(ctx.payments.get(payment.id)).toMatchObject({ documented: false, documentedShares: [first.id] });

      const last = await w.issued(store, share(second.id, 2_000), 4);
      expect(last).toMatchObject({ shareReceivableId: second.id, grossMinor: shekels(2_360) });
      expect((await store.issuing.dueInputs(w.a.id)).payments.find((p) => p.id === payment.id)?.documentedShares).toEqual(expect.arrayContaining([first.id, second.id]));
      // No document for the whole transfer once its shares have theirs.
      expect(await store.issuing.issue(w.issue({ docType: 'TAX_INVOICE_RECEIPT', amount: 3_000, fromEntry: { kind: 'payment', id: payment.id } }), at(5))).toEqual({ kind: 'entry_not_found' });
    });

    it('MUT-646: keeps every logo; clearing only drops the current one', async () => {
      const store = await makeStore();
      const w = await world(store);
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
      const first = await store.issuing.addLogo(w.a.id, { contentType: 'image/png', bytes: png, sha256: 'a'.repeat(64) }, at(1));
      expect((await store.issuing.getSetup(w.a.id))?.logoId).toBe(first.id);
      const second = await store.issuing.addLogo(w.a.id, { contentType: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 9]), sha256: 'b'.repeat(64) }, at(2));
      expect((await store.issuing.getSetup(w.a.id))?.logoId).toBe(second.id);
      await store.issuing.clearLogo(w.a.id, at(3));
      expect((await store.issuing.getSetup(w.a.id))?.logoId).toBeNull();
      const kept = await store.issuing.getLogo(w.a.id, first.id);
      expect(kept).toMatchObject({ contentType: 'image/png', sha256: 'a'.repeat(64) });
      expect([...kept!.bytes]).toEqual([...png]);
      expect(await store.issuing.getLogo(w.b.id, first.id)).toBeNull();
    });

    it('MUT-1633: keeps every signature and stamp, each in its own slot; an id reads only as its own kind', async () => {
      const store = await makeStore();
      const w = await world(store);
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5, 6]);
      const signature = await store.issuing.addSignImage(w.a.id, 'signature', { contentType: 'image/png', bytes: png, sha256: 'c'.repeat(64) }, at(1));
      const stamp = await store.issuing.addSignImage(w.a.id, 'stamp', { contentType: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 9]), sha256: 'd'.repeat(64) }, at(2));
      expect(signature.kind).toBe('signature');
      expect(await store.issuing.getSetup(w.a.id)).toMatchObject({ signatureId: signature.id, stampId: stamp.id, logoId: null });
      // A signature id is never a stamp, nor the other way round; another profile never reads either.
      expect(await store.issuing.getSignImage(w.a.id, 'stamp', signature.id)).toBeNull();
      expect(await store.issuing.getSignImage(w.a.id, 'signature', stamp.id)).toBeNull();
      expect(await store.issuing.getSignImage(w.b.id, 'signature', signature.id)).toBeNull();
      await store.issuing.clearSignImage(w.a.id, 'signature', at(3));
      expect(await store.issuing.getSetup(w.a.id)).toMatchObject({ signatureId: null, stampId: stamp.id });
      const kept = await store.issuing.getSignImage(w.a.id, 'signature', signature.id);
      expect(kept).toMatchObject({ kind: 'signature', contentType: 'image/png', sha256: 'c'.repeat(64) });
      expect([...kept!.bytes]).toEqual([...png]);
    });

    it('a tax invoice from a recorded Owed takes it over: no second Owed, the document’s VAT split (I1-a)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await store.receivables.createAdjustment(
        { organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', netMinor: shekels(1_180), vatMinor: 0n, grossMinor: shekels(1_180), vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: 'Sprint 3', dueDate: '2026-12-01', postingDate: '2026-11-20', postedAt: at(0), createdByUserId: w.user.id, requestId: null },
        at(0),
      );
      const doc = await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }));
      expect(doc.receivableId).toBe(owed.id);
      expect(await store.receivables.getById(w.a.id, owed.id)).toMatchObject({ origin: 'ISSUED_DOCUMENT', originId: doc.id, netMinor: shekels(1_000), vatMinor: shekels(180), grossMinor: shekels(1_180), title: 'חשבונית מס 1', dueDate: '2026-12-22', postingDate: '2026-11-22' });
      const all = await store.receivables.statementSources(w.a.id, w.customer.id, 'ILS');
      expect(all.receivables).toHaveLength(1);
      // Taken over once: a second document can't take it again.
      expect(await store.issuing.issue(w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }), at(2))).toEqual({ kind: 'entry_not_found' });
    });

    it('refuses an entry of another customer, amount or profile, and takes no number (I1-a)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await store.receivables.createAdjustment(
        { organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', netMinor: shekels(500), vatMinor: 0n, grossMinor: shekels(500), vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: null, dueDate: '2026-12-01', postingDate: '2026-11-20', postedAt: at(0), createdByUserId: w.user.id, requestId: null },
        at(0),
      );
      expect(await store.issuing.issue(w.issue({ fromEntry: { kind: 'receivable', id: owed.id } }), at(1))).toEqual({ kind: 'entry_mismatch', field: 'amount' });
      expect(await store.issuing.issue(w.issue({ customerId: w.other.id, fromEntry: { kind: 'receivable', id: owed.id } }), at(2))).toEqual({ kind: 'entry_mismatch', field: 'customer' });
      expect(await store.issuing.issue(w.issue({ organizationId: w.b.id, customerId: null, docType: 'RECEIPT', fromEntry: { kind: 'receivable', id: owed.id } }), at(3))).toEqual({ kind: 'entry_not_found' });
      expect((await w.issued(store, w.issue(), 4)).number).toBe(1);
    });

    it('an invoice-receipt from a captured Received takes it over and it pays the document’s Owed (I1-a)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const { payment: received } = await store.payments.capture(
        { organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', amountMinor: shekels(1_180), receivedOn: '2026-11-21', method: 'BANK', notes: null, createdByUserId: w.user.id, requestId: null, captureSource: null },
        at(0),
      );
      const doc = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', fromEntry: { kind: 'payment', id: received.id }, payment: { method: 'BANK', reference: null, receivedOn: '2026-11-21' } }));
      expect(doc.paymentId).toBe(received.id);
      expect(await store.payments.getById(w.a.id, received.id)).toMatchObject({ origin: 'ISSUED_DOCUMENT', allocatedMinor: shekels(1_180) });
      expect(await store.receivables.getById(w.a.id, doc.receivableId!)).toMatchObject({ paidMinor: shekels(1_180), status: 'SETTLED' });
    });

    it('stores whether prices included VAT, on the document and each line (V1-a)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const input = w.issue();
      const composed = composeDocument({ pack: IL_PACK, docType: 'TAX_INVOICE', currency: 'ILS', documentDate: '2026-11-22', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: true, lines: [{ description: 'All in', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: shekels(1_180), discountMinor: 0n }, { description: 'Fee', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: shekels(50), discountMinor: 0n, vatExempt: true }] });
      const doc = await w.issued(store, { ...input, composed });
      expect(doc).toMatchObject({ pricesIncludeVat: true, grossMinor: shekels(1_230), vatMinor: shekels(180) });
      expect(doc.lines.map((l) => [l.pricesIncludeVat, l.vatRateBasisPoints])).toEqual([[true, 1800], [false, 0]]);
      expect(await store.issuing.getById(w.a.id, doc.id)).toEqual(doc);
    });

    it('a receipt keeps the invoice it pays; a taken-over Owed takes the document dates (review fixes 3, 5)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const receipt = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 100, appliesToDocumentId: invoice.id }), 2);
      expect(receipt.originalId).toBe(invoice.id);
      const owed = await store.receivables.createAdjustment(
        { organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', netMinor: shekels(1_180), vatMinor: 0n, grossMinor: shekels(1_180), vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: null, dueDate: '2026-10-30', postingDate: '2026-10-28', postedAt: at(0), createdByUserId: w.user.id, requestId: null },
        at(0),
      );
      await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: owed.id }, dueDate: '2026-12-22' }), 3);
      expect(await store.receivables.getById(w.a.id, owed.id)).toMatchObject({ postingDate: '2026-11-22', dueDate: '2026-12-22' });
    });

    it('the ledger refuses to credit, delete or pay a document-owned Owed outside issuing (review fix 2)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue());
      const credit = { amountMinor: shekels(10), netMinor: shekels(10), vatMinor: 0n, reason: 'x', reasonCode: 'OTHER', effectiveDate: '2026-11-22' as const, requestId: null };
      expect(await store.receivables.credit(w.a.id, invoice.receivableId!, credit, at(2))).toBeNull();
      expect((await store.receivables.softDeleteAdjustment(w.a.id, invoice.receivableId!, at(3)))?.deletedAt ?? null).toBeNull();
      await expect(
        store.payments.create(
          { organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', amountMinor: shekels(10), receivedOn: '2026-11-22', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [{ receivableId: invoice.receivableId!, amountMinor: shekels(10) }] },
          at(4),
        ),
      ).rejects.toThrow();
      expect(await store.receivables.getById(w.a.id, invoice.receivableId!)).toMatchObject({ paidMinor: 0n, creditedMinor: 0n, deletedAt: null });
    });

    it('an all-exempt document posts an EXEMPT Owed (review fix 4)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const composed = composeDocument({ pack: IL_PACK, docType: 'TAX_INVOICE', currency: 'ILS', documentDate: '2026-11-22', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: 'Fee', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: shekels(50), discountMinor: 0n, vatExempt: true }] });
      const doc = await w.issued(store, { ...w.issue(), composed });
      expect(await store.receivables.getById(w.a.id, doc.receivableId!)).toMatchObject({ vatTreatment: 'EXEMPT', vatMinor: 0n, grossMinor: shekels(50) });
    });

    it('a customer keeps a VAT number and address, updates and clears them (MUT-642)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const c = await store.customers.create({ organizationId: w.a.id, name: 'Acme', email: null, phone: null, notes: null, taxId: '516123452', address: '5 Herzl St' }, at(1));
      expect(c).toMatchObject({ taxId: '516123452', address: '5 Herzl St' });
      const updated = await store.customers.update(w.a.id, c.id, c.version, { address: 'Haifa' }, at(2));
      expect(updated).toMatchObject({ kind: 'updated', record: { taxId: '516123452', address: 'Haifa' } });
      if (updated.kind !== 'updated') return;
      expect(await store.customers.update(w.a.id, c.id, updated.record.version, { taxId: null, address: null }, at(3))).toMatchObject({ kind: 'updated', record: { taxId: null, address: null } });
    });

    /** MUT-662: a payment request (300) and the 320s that settle it. */
    const request = (w: Awaited<ReturnType<typeof world>>, over: Partial<IssueDocumentInput> & { amount?: number } = {}) => w.issue({ docType: 'PAYMENT_REQUEST', titlePrefix: 'דרישת תשלום', ...over });
    const settle = (w: Awaited<ReturnType<typeof world>>, requestId: string, amount: number) =>
      w.issue({ docType: 'TAX_INVOICE_RECEIPT', titlePrefix: 'חשבונית מס קבלה', appliesToDocumentId: requestId, dueDate: null, amount });

    it('MUT-662: a payment request with no entry has its own series and posts an ordinary Owed (ADJUSTMENT)', async () => {
      const store = await makeStore();
      const w = await world(store);
      await w.issued(store, w.issue());
      const pr = await w.issued(store, request(w), 2);
      expect(pr).toMatchObject({ docType: 'PAYMENT_REQUEST', number: 1, grossMinor: shekels(1_180), allocationNumber: null });
      expect(await store.receivables.getById(w.a.id, pr.receivableId!)).toMatchObject({ origin: 'ADJUSTMENT', originId: null, grossMinor: shekels(1_180), status: 'OPEN', title: 'דרישת תשלום 1' });
      expect((await store.issuing.paymentRequestFacts(w.a.id, [pr.id])).get(pr.id)).toMatchObject({ status: 'UNPAID', coveredMinor: 0n, cancellation: null });
    });

    it('MUT-662: from an Owed it is linked and posts nothing; a second live request on that Owed is refused', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await recorded(store, w, 1_180);
      const pr = await w.issued(store, request(w, { fromEntry: { kind: 'receivable', id: owed.id } }));
      expect(pr.receivableId).toBe(owed.id);
      expect(await store.receivables.getById(w.a.id, owed.id)).toMatchObject({ origin: 'ADJUSTMENT', grossMinor: shekels(1_180), paidMinor: 0n });
      expect(await store.issuing.issue(request(w, { fromEntry: { kind: 'receivable', id: owed.id } }), at(3))).toEqual({ kind: 'entry_not_found' });
    });

    it('MUT-662: two partial invoice-receipts settle it: PAID, the Owed paid once, never a second Owed', async () => {
      const store = await makeStore();
      const w = await world(store);
      const pr = await w.issued(store, request(w, { amount: 1_000 }));
      const first = await w.issued(store, settle(w, pr.id, 400), 2);
      expect(first).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', originalId: pr.id, receivableId: null });
      expect((await store.issuing.paymentRequestFacts(w.a.id, [pr.id])).get(pr.id)).toMatchObject({ status: 'PARTLY_PAID', coveredMinor: shekels(472) });
      expect(await store.issuing.issue(settle(w, pr.id, 700), at(3))).toMatchObject({ kind: 'exceeds_outstanding', outstandingMinor: shekels(708) });
      await w.issued(store, settle(w, pr.id, 600), 4);
      expect((await store.issuing.paymentRequestFacts(w.a.id, [pr.id])).get(pr.id)).toMatchObject({ status: 'PAID', coveredMinor: shekels(1_180) });
      expect(await store.receivables.getById(w.a.id, pr.receivableId!)).toMatchObject({ status: 'SETTLED', paidMinor: shekels(1_180) });
    });

    it('MUT-2151: openingTypeHistory is the newest opening documents, per client or for the profile, never another profile\'s', async () => {
      const store = await makeStore();
      const w = await world(store);
      const invoice = await w.issued(store, w.issue(), 1);
      await w.issued(store, request(w, { customerId: w.other.id, customer: { name: 'Galil Services' } }), 2);
      // Not opening: a credit note, a payment request that was cancelled.
      await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', amount: 100, originalId: invoice.id, titlePrefix: 'חשבונית זיכוי' }), 3);
      const cancelled = await w.issued(store, request(w), 4);
      expect(await store.issuing.cancelPaymentRequest(w.a.id, cancelled.id, { reason: 'duplicate', requestKey: `k-${unique()}`, userId: w.user.id }, at(5))).toMatchObject({ kind: 'cancelled' });
      const last = await w.issued(store, w.issue({ amount: 50 }), 6);
      expect(last.docType).toBe('TAX_INVOICE');
      expect(await store.issuing.openingTypeHistory(w.a.id, w.customer.id, 20)).toEqual([{ docType: 'TAX_INVOICE' }, { docType: 'TAX_INVOICE' }]);
      expect(await store.issuing.openingTypeHistory(w.a.id, w.other.id, 20)).toEqual([{ docType: 'PAYMENT_REQUEST' }]);
      expect(await store.issuing.openingTypeHistory(w.a.id, null, 20)).toEqual([{ docType: 'TAX_INVOICE' }, { docType: 'PAYMENT_REQUEST' }, { docType: 'TAX_INVOICE' }]);
      expect(await store.issuing.openingTypeHistory(w.a.id, null, 1)).toEqual([{ docType: 'TAX_INVOICE' }]);
      expect(await store.issuing.openingTypeHistory(w.b.id, null, 20)).toEqual([]);
    });

    it('MUT-662 (D18): cancel is refused while a live 320 refers to it; otherwise a CX record, the Owed unchanged, idempotent', async () => {
      const store = await makeStore();
      const w = await world(store);
      const paid = await w.issued(store, request(w));
      await w.issued(store, settle(w, paid.id, 100), 2);
      const cancel = (id: string, key: string) => store.issuing.cancelPaymentRequest(w.a.id, id, { reason: 'duplicate', requestKey: key, userId: w.user.id }, at(5));
      expect(await cancel(paid.id, `k-${unique()}`)).toEqual({ kind: 'has_documents' });
      const owed = await recorded(store, w, 1_180);
      const pr = await w.issued(store, request(w, { fromEntry: { kind: 'receivable', id: owed.id } }), 3);
      expect(await store.issuing.documentedReceivables(w.a.id, [owed.id])).toEqual([owed.id]);
      const before = (await store.receivables.getById(w.a.id, owed.id))!;
      const key = `k-${unique()}`;
      const done = await cancel(pr.id, key);
      expect(done).toMatchObject({ kind: 'cancelled', created: true, cancellation: { documentId: pr.id, number: 1, reason: 'duplicate' } });
      expect(await cancel(pr.id, key)).toMatchObject({ kind: 'cancelled', created: false, cancellation: { number: 1 } });
      // MUT-2845: cancelled, it no longer fixes its charge.
      expect(await store.issuing.documentedReceivables(w.a.id, [owed.id])).toEqual([]);
      expect(await cancel(pr.id, `k-${unique()}`)).toMatchObject({ kind: 'already_cancelled' });
      expect((await store.receivables.getById(w.a.id, owed.id))!.grossMinor).toBe(before.grossMinor);
      expect((await store.issuing.paymentRequestFacts(w.a.id, [pr.id])).get(pr.id)).toMatchObject({ status: 'CANCELLED', cancellation: { number: 1 } });
      // The cancelled request takes no payment; the Owed may be asked for again.
      expect(await store.issuing.issue(settle(w, pr.id, 100), at(6))).toEqual({ kind: 'original_not_found' });
      expect((await w.issued(store, request(w, { fromEntry: { kind: 'receivable', id: owed.id } }), 7)).number).toBe(3);
      const invoice = await w.issued(store, w.issue(), 8);
      expect(await cancel(invoice.id, `k-${unique()}`)).toEqual({ kind: 'not_a_payment_request' });
    });

    it("MUT-662: documents due reads an Owed's live payment request, and drops it once cancelled", async () => {
      const store = await makeStore();
      const w = await world(store);
      const owed = await recorded(store, w, 1_180);
      const pr = await w.issued(store, request(w, { fromEntry: { kind: 'receivable', id: owed.id } }));
      const row = async () => (await store.issuing.dueInputs(w.a.id)).receivables.find((r) => r.id === owed.id);
      expect(await row()).toMatchObject({ paymentRequestId: pr.id, documented: false });
      await store.issuing.cancelPaymentRequest(w.a.id, pr.id, { reason: null, requestKey: `k-${unique()}`, userId: w.user.id }, at(5));
      expect(await row()).toMatchObject({ paymentRequestId: null });
    });

    it('a document read back is a copy: changing it changes nothing stored', async () => {
      const store = await makeStore();
      const w = await world(store);
      const doc = await w.issued(store, w.issue());
      const read = (await store.issuing.getById(w.a.id, doc.id))!;
      read.lines[0]!.description = 'changed';
      (read.customer as { name: string }).name = 'changed';
      expect(await store.issuing.getById(w.a.id, doc.id)).toEqual(doc);
    });

    describe('MUT-2069 (layout C): billing keeps the documents that stand for an amount; paidByOf names what paid each', () => {
      async function billingWorld(store: LedgerStore) {
        const w = await world(store);
        const invoice = await w.issued(store, w.issue(), 1);
        const onInvoice = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 500, appliesToDocumentId: invoice.id }), 2);
        const credit = await w.issued(store, w.issue({ docType: 'CREDIT_NOTE', amount: 100, originalId: invoice.id }), 3);
        const pr = await w.issued(store, request(w), 4);
        const settles = await w.issued(store, settle(w, pr.id, 1_000), 5);
        const dropped = await w.issued(store, request(w), 6);
        await store.issuing.cancelPaymentRequest(w.a.id, dropped.id, { reason: null, requestKey: `k-${unique()}`, userId: w.user.id }, at(7));
        const own = await w.issued(store, w.issue({ docType: 'TAX_INVOICE_RECEIPT', amount: 200 }), 8);
        // A receipt on money allocated to a tax-invoiced Owed, with no reference to the invoice (MUT-660's linked receipt).
        const linkedOwed = await recorded(store, w, 1_416, 236);
        const linked = await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: linkedOwed.id } }), 9);
        const money = await captured(store, w, 500);
        await store.payments.allocate(w.a.id, money.id, [{ receivableId: linkedOwed.id, amountMinor: shekels(500) }], at(10));
        const onMoney = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 500, fromEntry: { kind: 'payment', id: money.id } }), 11);
        // A lump sum over two tax-invoiced Owed, documented by one receipt.
        const [first, second] = [await recorded(store, w, 1_416, 236), await recorded(store, w, 1_416, 236)];
        const firstInvoice = await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: first!.id } }), 12);
        const secondInvoice = await w.issued(store, w.issue({ fromEntry: { kind: 'receivable', id: second!.id } }), 13);
        const { payment: lump } = await store.payments.create(
          { organizationId: w.a.id, customerId: w.customer.id, projectId: null, currency: 'ILS', amountMinor: shekels(1_000), receivedOn: '2026-11-21', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: w.user.id, origin: 'CAPTURE', captureSource: null, allocations: [{ receivableId: first!.id, amountMinor: shekels(400) }, { receivableId: second!.id, amountMinor: shekels(600) }] },
          at(14),
        );
        const onLump = await w.issued(store, w.issue({ docType: 'RECEIPT', amount: 1_000, fromEntry: { kind: 'payment', id: lump.id } }), 15);
        return { w, invoice, onInvoice, credit, pr, settles, dropped, own, linked, onMoney, firstInvoice, secondInvoice, onLump };
      }
      const sorted = (docs: ReadonlyArray<{ id: string }>) => docs.map((d) => d.id).sort();

      it('lists bills not cancelled and money documents issued against no bill, and counts the same set', async () => {
        const store = await makeStore();
        const f = await billingWorld(store);
        const expected = sorted([f.invoice, f.pr, f.own, f.linked, f.firstInvoice, f.secondInvoice]);
        expect(sorted((await store.issuing.list(f.w.a.id, { billing: true }, { limit: 100, cursor: null })).items)).toEqual(expected);
        expect((await store.issuing.counts(f.w.a.id, { billing: true }, { today: '2026-11-22', withNotSent: false })).all).toBe(expected.length);
        expect((await store.issuing.list(f.w.a.id, {}, { limit: 100, cursor: null })).items).toHaveLength(12);
        // State filters narrow the same set: the request covered by its 320 and the 320 of its own are paid.
        const paid = await store.issuing.list(f.w.a.id, { billing: true, status: { state: 'paid', today: '2026-11-22' } }, { limit: 100, cursor: null });
        expect(sorted(paid.items)).toEqual(sorted([f.pr, f.own]));
        // Another profile sees none of it.
        expect((await store.issuing.list(f.w.b.id, { billing: true }, { limit: 100, cursor: null })).items).toEqual([]);
      });

      it('paidByOf: receipts on a bill or its Owed, oldest first; a lump sum in each bill it pays; [] for the rest', async () => {
        const store = await makeStore();
        const f = await billingWorld(store);
        const page = (await store.issuing.list(f.w.a.id, { billing: true }, { limit: 100, cursor: null })).items;
        const paidBy = await store.issuing.paidByOf(f.w.a.id, page);
        const of = (doc: { id: string }) => paidBy.get(doc.id)!.map((p) => `${p.docType} ${p.number}`);
        expect(of(f.invoice)).toEqual([`RECEIPT ${f.onInvoice.number}`]);
        expect(of(f.pr)).toEqual([`TAX_INVOICE_RECEIPT ${f.settles.number}`]);
        expect(of(f.linked)).toEqual([`RECEIPT ${f.onMoney.number}`]);
        expect(of(f.firstInvoice)).toEqual([`RECEIPT ${f.onLump.number}`]);
        expect(of(f.secondInvoice)).toEqual([`RECEIPT ${f.onLump.number}`]);
        expect(of(f.own)).toEqual([]);
        expect(await store.issuing.paidByOf(f.w.a.id, [])).toEqual(new Map());
      });
    });
  });
}
