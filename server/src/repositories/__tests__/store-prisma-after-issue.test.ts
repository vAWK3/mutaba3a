import { afterAll, describe, expect, it } from 'vitest';
import { composeDocument } from '../../issuing/compose.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import type { IssueDocumentInput, LedgerStore } from '../ports.js';
import { MemoryLedgerStore } from '../memory.js';
import { PrismaLedgerStore } from '../prisma.js';

/**
 * MUT-2799, MUT-2800 on both stores: the documents still without an allocation number, the one added after issuing, and
 * the original that is owed again after a download broke off.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const unique = () => Math.random().toString(36).slice(2, 10);
const at = (ms: number) => new Date(Date.UTC(2026, 11, 16, 3, 0, 0, ms));

async function world(store: LedgerStore) {
  const org = await store.organizations.create({ name: 'Farm', slug: `farm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const { user } = await store.users.create({ email: `dn-${unique()}@farm.ps`, displayName: 'Basel', passwordHash: 'x', locale: 'en', organizationId: org.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
  const customer = await store.customers.create({ organizationId: org.id, name: 'Butcher', email: null, phone: null, notes: null }, at(0));
  let clock = 1;
  const input = (over: Partial<IssueDocumentInput> & { price?: bigint } = {}): IssueDocumentInput => {
    const { price = 0n, ...rest } = over;
    const docType = over.docType ?? 'DELIVERY_NOTE';
    return {
      organizationId: org.id,
      docType,
      documentDate: '2026-12-16',
      currency: 'ILS',
      composed: composeDocument({ pack: IL_PACK, docType, currency: 'ILS', documentDate: '2026-12-16', dealerType: 'LICENSED', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: 'Awassi ram', kind: 'GOODS', quantityMilli: 12_000n, unitPriceMinor: price, discountMinor: 0n, ...(docType === 'DELIVERY_NOTE' ? { unit: 'head' } : {}) }] }),
      issuer: { legalName: 'Sheep Farm', vatId: '123456782', dealerType: 'LICENSED' },
      customerId: customer.id,
      customer: { name: 'Butcher' },
      language: 'ar',
      style: 'PROFESSIONAL',
      ink: 'BLACK',
      notes: null,
      dueDate: null,
      exitTime: docType === 'DELIVERY_NOTE' ? '05:40' : null,
      originalId: null,
      payment: null,
      appliesToDocumentId: null,
      fromEntry: null,
      allocationNumber: null,
      titlePrefix: 'תעודת משלוח',
      coreVersion: '1.0.0',
      jurisdiction: 'IL',
      jurisdictionPackVersion: '1.6.0',
      createdByUserId: user.id,
      requestKey: `key-${unique()}`,
      requestId: null,
      ...rest,
    };
  };
  const issued = async (over: Partial<IssueDocumentInput> & { price?: bigint } = {}) => {
    const r = await store.issuing.issue(input(over), at((clock += 1)));
    if (r.kind !== 'issued') throw new Error(`expected issued, got ${r.kind}`);
    return r.document;
  };
  return { org, user, customer, input, issued };
}

function describeAfterIssueStore(name: string, makeStore: () => Promise<LedgerStore>) {
  describe(`${name}: after issuing (MUT-2799, MUT-2800)`, () => {
    const invoice = (w: Awaited<ReturnType<typeof world>>, price: bigint) => w.issued({ docType: 'TAX_INVOICE', price });
    const candidates = (store: LedgerStore, organizationId: string, ids?: string[]) => store.issuing.allocationCandidates(organizationId, { docTypes: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT'], minNetMinor: 100_000n, ids });

    it('lists what is large enough and unnumbered; a number added later stays, and another business sees none of it', async () => {
      const store = await makeStore();
      const w = await world(store);
      const other = await world(store);
      const small = await invoice(w, 1_00n);
      const large = await invoice(w, 1_000_00n);
      expect((await candidates(store, w.org.id)).map((d) => d.id)).toEqual([large.id]);
      expect(await candidates(store, w.org.id, [small.id])).toEqual([]);
      expect(await candidates(store, w.org.id, [])).toEqual([]);
      expect(await candidates(store, other.org.id, [large.id])).toEqual([]);
      const clearance = { jurisdiction: 'IL', kind: 'IL_ALLOCATION', reference: '123456789', source: 'MANUAL' as const };
      expect(await store.issuing.recordClearance(other.org.id, large.id, clearance, at(20))).toBeNull();
      expect(await store.issuing.recordClearance(w.org.id, large.id, clearance, at(21))).toEqual({ reference: '123456789', created: true });
      expect(await store.issuing.recordClearance(w.org.id, large.id, { ...clearance, reference: '987654321' }, at(22))).toEqual({ reference: '123456789', created: false });
      expect((await store.issuing.clearanceReferences(w.org.id, [large.id], 'IL_ALLOCATION')).get(large.id)).toBe('123456789');
      expect((await store.issuing.clearanceReferences(other.org.id, [large.id], 'IL_ALLOCATION')).size).toBe(0);
      expect(await candidates(store, w.org.id)).toEqual([]);
    });

    it('an undelivered original is claimed once, by the next copy', async () => {
      const store = await makeStore();
      const w = await world(store);
      const other = await world(store);
      const doc = await invoice(w, 1_00n);
      const copy = (over: { keepOwed?: boolean; mark?: 'COPY' } = {}) => store.issuing.recordCopy(w.org.id, doc.id, { producedByUserId: w.user.id, channel: 'DOWNLOAD', ...over }, at(30));
      const first = (await copy())!;
      await store.issuing.keepOriginalPdf(w.org.id, doc.id, { copyIndex: first.copyIndex, bytes: new Uint8Array([1]), sha256: "0".repeat(64) }, at(31));
      await store.issuing.markOriginalsUndelivered(other.org.id, [doc.id], at(32));
      expect((await store.issuing.originalsOf(w.org.id, [doc.id])).get(doc.id)).toMatchObject({ copyIndex: 0, undelivered: false });
      await store.issuing.markOriginalsUndelivered(w.org.id, [doc.id], at(33));
      const kept = (await copy({ keepOwed: true, mark: 'COPY' }))!;
      expect(await store.issuing.copyMarkOf(w.org.id, doc.id, kept.copyIndex)).toBe('COPY');
      expect((await store.issuing.originalsOf(w.org.id, [doc.id])).get(doc.id)?.undelivered).toBe(true);
      const both = await Promise.all([copy({ mark: 'COPY' }), copy({ mark: 'COPY' })]);
      const marks = await Promise.all(both.map((c) => store.issuing.copyMarkOf(w.org.id, doc.id, c!.copyIndex)));
      expect(marks.sort()).toEqual(['COPY', 'ORIGINAL']);
      expect((await store.issuing.originalsOf(w.org.id, [doc.id])).get(doc.id)?.undelivered).toBe(false);
      expect((await store.issuing.originalsOf(other.org.id, [doc.id])).size).toBe(0);
    });
  });
}

describeAfterIssueStore('memory', async () => new MemoryLedgerStore());

if (!url) {
  describe.skip('Prisma after issuing (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(async () => {
    await store.disconnect();
  });
  describeAfterIssueStore('prisma', async () => store);
}
