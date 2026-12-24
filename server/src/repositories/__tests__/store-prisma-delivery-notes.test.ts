import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { composeDocument } from '../../issuing/compose.js';
import { deriveStates } from '../../issuing/derive-states.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import type { IssueDocumentInput, IssuedDocumentFilter, IssuerDetailsInput, LedgerStore } from '../ports.js';
import { MemoryLedgerStore } from '../memory.js';
import { PrismaLedgerStore } from '../prisma.js';

/**
 * MUT-2143 (ADR-639): delivery notes on both stores: units and the exit time round-trip, nothing is posted, the
 * cancellation, the document-type switches and the learned signals; on Postgres the view gives a delivery note no
 * settlement (as settlement.ts) and the CHECK keeps the exit time on delivery notes only.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const unique = () => Math.random().toString(36).slice(2, 10);
const at = (ms: number) => new Date(Date.UTC(2026, 11, 16, 3, 0, 0, ms));

const ISSUER: IssuerDetailsInput = {
  legalName: 'Sheep Farm', vatId: '123456782', vatIdScheme: 'IL_TAX_ID', country: 'IL', dealerType: 'LICENSED', address: null, city: null, phone: null, email: null, website: null,
  pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'ar', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true,
  defaultDocumentsPreference: 'ON_PAYMENT', offerSendAfterIssue: false, accent: null, signLine: false, signerName: null,
};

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

function describeDeliveryNoteStore(name: string, makeStore: () => Promise<LedgerStore>) {
  describe(`${name}: delivery notes (MUT-2143)`, () => {
    it('round-trips the unit and the exit time, posts nothing and has no settlement', async () => {
      const store = await makeStore();
      const w = await world(store);
      const note = await w.issued();
      expect(note).toMatchObject({ docType: 'DELIVERY_NOTE', number: 1, exitTime: '05:40', receivableId: null, paymentId: null, grossMinor: 0n });
      expect(note.lines[0]).toMatchObject({ unit: 'head', quantityMilli: 12_000n });
      const read = (await store.issuing.getById(w.org.id, note.id))!;
      expect(read.exitTime).toBe('05:40');
      expect(read.lines[0]!.unit).toBe('head');
      const [d] = await deriveStates(store, w.org.id, [read], '2026-12-16');
      expect(d!.state).toMatchObject({ settlement: null, settledMinor: null, outstandingMinor: null });
      expect(d!.cancellation).toBeNull();
      const invoice = await w.issued({ docType: 'TAX_INVOICE', price: 100_00n });
      expect(invoice.lines[0]!.unit ?? null).toBeNull();
      expect(invoice.exitTime ?? null).toBeNull();
    });

    it('is cancelled by a record and read back cancelled', async () => {
      const store = await makeStore();
      const w = await world(store);
      const note = await w.issued();
      const r = await store.issuing.cancelPaymentRequest(w.org.id, note.id, { reason: null, requestKey: `c-${unique()}`, userId: w.user.id }, at(50));
      expect(r.kind).toBe('cancelled');
      expect((await store.issuing.cancellationsOf(w.org.id, [note.id])).get(note.id)).toMatchObject({ documentId: note.id });
      const [d] = await deriveStates(store, w.org.id, [note], '2026-12-16');
      expect(d!.cancellation).not.toBeNull();
    });

    // MUT-2539 (ADR-763): the note an invoice bills, the lists that keep or leave it, and the written-off bills.
    it('is to invoice until a live invoice names it, and lists apart from the bills on given Owed', async () => {
      const store = await makeStore();
      const w = await world(store);
      const list = async (filter: IssuedDocumentFilter) => (await store.issuing.list(w.org.id, filter, { limit: 50, cursor: null })).items.map((d) => d.id).sort();
      const note = await w.issued();
      const cancelled = await w.issued();
      await store.issuing.cancelPaymentRequest(w.org.id, cancelled.id, { reason: null, requestKey: `c-${unique()}`, userId: w.user.id }, at(40));
      const other = await w.issued({ docType: 'TAX_INVOICE', price: 50_00n });
      expect(await list({ notesToInvoice: 'only' })).toEqual([note.id]);
      expect(await list({ billing: true })).toEqual([other.id]);
      expect(await list({ billing: true, notesToInvoice: 'with' })).toEqual([note.id, other.id].sort());

      const refused = async (over: Partial<IssueDocumentInput>) => (await store.issuing.issue(w.input({ docType: 'TAX_INVOICE', price: 10_00n, ...over }), at(45))) as { kind: string; reason?: string };
      expect(await refused({ deliveryNoteId: cancelled.id })).toMatchObject({ kind: 'delivery_note_refused', reason: 'DELIVERY_NOTE_CANCELLED' });
      expect(await refused({ deliveryNoteId: other.id })).toMatchObject({ kind: 'delivery_note_refused', reason: 'DELIVERY_NOTE_NOT_FOUND' });
      const request = await w.issued({ docType: 'PAYMENT_REQUEST', price: 100_00n, deliveryNoteId: note.id });
      expect(request.originalId).toBe(note.id);
      expect(await list({ notesToInvoice: 'only' })).toEqual([]);
      expect(await refused({ deliveryNoteId: note.id })).toMatchObject({ kind: 'delivery_note_refused', reason: 'DELIVERY_NOTE_INVOICED' });
      await store.issuing.cancelPaymentRequest(w.org.id, request.id, { reason: null, requestKey: `c-${unique()}`, userId: w.user.id }, at(41));
      expect(await list({ notesToInvoice: 'only' })).toEqual([note.id]);
      const invoice = await w.issued({ docType: 'TAX_INVOICE', price: 100_00n, deliveryNoteId: note.id });
      expect(await list({ notesToInvoice: 'only' })).toEqual([]);
      await w.issued({ docType: 'CREDIT_NOTE', price: 40_00n, originalId: invoice.id });
      expect(await list({ notesToInvoice: 'only' })).toEqual([]);
      await w.issued({ docType: 'CREDIT_NOTE', price: 60_00n, originalId: invoice.id });
      expect(await list({ notesToInvoice: 'only' })).toEqual([note.id]);

      const onOwed = (mode: 'only' | 'without') => ({ billing: true, onOwed: { ids: [other.receivableId!], mode } });
      expect(await list(onOwed('only'))).toEqual([other.id]);
      expect(await list(onOwed('without'))).toEqual([invoice.id]);
      expect(await list({ billing: true, onOwed: { ids: [], mode: 'only' } })).toEqual([]);
      const due = await store.issuing.dueInputs(w.org.id);
      expect(due.receivables.every((r) => r.projectId === null)).toBe(true);
    });

    // MUT-2568 (ADR-770): the mark beside a note, and the race with making its invoice.
    it('marks a note not for invoice and back; its invoice clears the mark, and a refused one keeps it', async () => {
      const store = await makeStore();
      const w = await world(store);
      const toInvoice = async () => (await store.issuing.list(w.org.id, { notesToInvoice: 'only' }, { limit: 50, cursor: null })).items.map((d) => d.id);
      const mark = (id: string, value: boolean) => store.issuing.setNoteNotForInvoice(w.org.id, id, value, w.user.id, at(60));
      const marks = async (id: string) => (await store.issuing.noteMarksOf(w.org.id, [id])).has(id);
      const note = await w.issued();
      expect(await mark(note.id, true)).toEqual({ kind: 'done', changed: true });
      expect(await mark(note.id, true)).toEqual({ kind: 'done', changed: false });
      expect(await toInvoice()).toEqual([]);
      expect(await marks(note.id)).toBe(true);
      expect(await mark(note.id, false)).toEqual({ kind: 'done', changed: true });
      expect(await mark(note.id, false)).toEqual({ kind: 'done', changed: false });
      expect(await toInvoice()).toEqual([note.id]);

      await mark(note.id, true);
      const refused = await store.issuing.issue(w.input({ docType: 'TAX_INVOICE', price: 10_00n, deliveryNoteId: note.id, customerId: null, customer: { name: 'Someone' } }), at(61));
      expect(refused.kind).not.toBe('issued');
      expect(await marks(note.id)).toBe(true);
      await w.issued({ docType: 'TAX_INVOICE', price: 100_00n, deliveryNoteId: note.id });
      expect(await marks(note.id)).toBe(false);
      expect(await mark(note.id, true)).toEqual({ kind: 'invoiced' });

      const cancelled = await w.issued();
      await store.issuing.cancelPaymentRequest(w.org.id, cancelled.id, { reason: null, requestKey: `c-${unique()}`, userId: w.user.id }, at(62));
      expect(await mark(cancelled.id, true)).toEqual({ kind: 'cancelled' });
      const invoice = await w.issued({ docType: 'TAX_INVOICE', price: 10_00n });
      expect(await mark(invoice.id, true)).toEqual({ kind: 'not_found' });
      const other = await world(store);
      expect(await other.issued()).toBeTruthy();
      expect(await store.issuing.setNoteNotForInvoice(other.org.id, note.id, true, other.user.id, at(63))).toEqual({ kind: 'not_found' });
    });

    it('marking and invoicing the same note at once never leaves it both invoiced and marked', async () => {
      const store = await makeStore();
      const w = await world(store);
      for (let i = 0; i < 5; i += 1) {
        const note = await w.issued();
        const [, issued] = await Promise.all([
          store.issuing.setNoteNotForInvoice(w.org.id, note.id, true, w.user.id, at(70)),
          store.issuing.issue(w.input({ docType: 'TAX_INVOICE', price: 10_00n, deliveryNoteId: note.id }), at(71 + i)),
        ]);
        expect(issued.kind).toBe('issued');
        expect((await store.issuing.noteMarksOf(w.org.id, [note.id])).size).toBe(0);
      }
    });

    it('keeps the switches on the issuer details and learns from the documents', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.issuing.documentTypeSwitches(w.org.id)).toBeNull();
      expect(await store.issuing.setDocumentTypeSwitches(w.org.id, { DELIVERY_NOTE: true }, at(1))).toBeNull();
      await store.issuing.putIssuer(w.org.id, ISSUER, null, at(2));
      expect(await store.issuing.documentTypeSwitches(w.org.id)).toEqual({});
      expect(await store.issuing.learnedSignals(w.org.id)).toEqual({ documents: 0, goodsLines: false, deliveryNotes: false });
      expect(await store.issuing.setDocumentTypeSwitches(w.org.id, { DELIVERY_NOTE: false }, at(3))).toEqual({ DELIVERY_NOTE: false });
      expect(await store.issuing.documentTypeSwitches(w.org.id)).toEqual({ DELIVERY_NOTE: false });
      // A later save of the issuer details leaves the switches alone.
      const current = (await store.issuing.getIssuer(w.org.id))!;
      await store.issuing.putIssuer(w.org.id, { ...ISSUER, city: 'Nazareth' }, current.version, at(4));
      expect(await store.issuing.documentTypeSwitches(w.org.id)).toEqual({ DELIVERY_NOTE: false });
      expect(await store.issuing.setDocumentTypeSwitches(w.org.id, { DELIVERY_NOTE: null }, at(5))).toEqual({});
      await w.issued();
      expect(await store.issuing.learnedSignals(w.org.id)).toEqual({ documents: 1, goodsLines: true, deliveryNotes: true });
    });
  });
}

describeDeliveryNoteStore('Memory', async () => new MemoryLedgerStore());

if (!url) {
  describe.skip('Prisma delivery notes (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const raw = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await store.disconnect();
    await raw.$disconnect();
  });
  describeDeliveryNoteStore('Prisma', async () => store);

  describe('Postgres: delivery notes (MUT-2143)', () => {
    it('the view gives a delivery note no settlement, priced or not (as settlement.ts)', async () => {
      const w = await world(store);
      for (const note of [await w.issued(), await w.issued({ price: 120_000n })]) {
        const [row] = await raw.$queryRaw<Array<{ settlement: string | null; settledMinor: bigint | null; outstandingMinor: bigint | null }>>`SELECT "settlement", "settledMinor", "outstandingMinor" FROM "issued_document_states" WHERE "documentId" = ${note.id}::uuid`;
        expect(row).toEqual({ settlement: null, settledMinor: null, outstandingMinor: null });
      }
    });

    it('the CHECK refuses an exit time on any other type, or one not HH:mm', async () => {
      const w = await world(store);
      const invoice = await w.issued({ docType: 'TAX_INVOICE', price: 100_00n });
      await expect(store.issuing.issue(w.input({ docType: 'TAX_INVOICE', price: 100_00n, exitTime: '05:40' }), at(90))).rejects.toThrow();
      await expect(store.issuing.issue(w.input({ exitTime: '5:40' }), at(91))).rejects.toThrow();
      expect(invoice.exitTime ?? null).toBeNull();
    });
  });
}
