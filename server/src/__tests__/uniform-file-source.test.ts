import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { DOC_TYPE_RANK } from '../issuing/types.js';
import { storeUniformFileSource } from '../issuing/uniform-file-source.js';
import type { UniformFilePage } from '../jurisdictions/index.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import type { IssuedDocumentRecord, LedgerStore } from '../repositories/ports.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read } from './helpers/accountants.js';
import { expectStreamedFile } from './helpers/uniform-reference.js';

/**
 * MUT-875 (TD-323): the uniform file's documents a page at a time. On the memory store always, and on Postgres (test:db)
 * where the keyset queries run: `inRangePage` by number and by date, in pages of 3, gives the documents of `inRange` in the
 * file's order and the journal's order, whole (lines and payment lines), and the route's streamed file is the in-memory
 * builder's, byte for byte.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const PAGE = 3;
const ISSUER = { legalName: 'סטודיו לדוגמה בע״מ', vatId: '515151512', dealerType: 'COMPANY', address: 'שדרות יפו 12', city: 'נצרת', phone: '0501234567' };
const day = (offset: number) => new Date(Date.UTC(2026, 9, 1 + offset)).toISOString().slice(0, 10);

async function pagesOf(pages: AsyncIterable<UniformFilePage>): Promise<UniformFilePage[]> {
  const out: UniformFilePage[] = [];
  for await (const page of pages) out.push(page);
  return out;
}

const byFile = (a: IssuedDocumentRecord, b: IssuedDocumentRecord) => DOC_TYPE_RANK[a.docType] - DOC_TYPE_RANK[b.docType] || a.number - b.number;
const byJournal = (a: IssuedDocumentRecord, b: IssuedDocumentRecord) => (a.documentDate < b.documentDate ? -1 : a.documentDate > b.documentDate ? 1 : 0) || byFile(a, b);

function suite(name: string, makeStore: () => LedgerStore & { disconnect?: () => Promise<void> }) {
  describe(name, () => {
    const store = makeStore();
    afterAll(async () => store.disconnect?.());

    it('pages in the file’s order and the journal’s order, whole, and the streamed file is the in-memory file', async () => {
      const h = accountantHarness({ store: store as MemoryLedgerStore });
      h.setNow(new Date('2026-11-06T09:00:00Z'));
      const owner = await person(h, { email: `uf-${randomUUID()}@studio.ps`, displayName: 'Basel Sader' });
      for (const feature of ['invoicing']) expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/${feature}`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
      const profileId = await businessOf(h, owner, 'Sample Studio');
      const on = owner.on(profileId);
      expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
      expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
      const customer = (await read(await h.app.request('/v1/customers', json({ name: 'שירותי ענן הגליל בע״מ', taxId: '514713288' }, { ...on, ...idem() })))).id as string;
      const issue = async (body: Record<string, unknown>) => {
        const res = await h.app.request('/v1/issued-documents', json({ currency: 'ILS', language: 'he', customerId: customer, ...body }, { ...on, ...idem() }));
        expect(res.status, await res.clone().text()).toBe(201);
        return read(res);
      };
      const line = (n: number) => ({ description: `Item ${n % 4}`, kind: n % 3 ? 'SERVICE' : 'GOODS', quantity: String(1 + (n % 3)), unitPrice: `${100 + n}.50` });
      // Several documents a day, of different types (a type's dates never go back, so the journal's order is a merge of the types).
      const dates = [0, 3, 3, 5, 7, 7, 9, 9, 11, 15, 20, 22, 28, 30];
      const invoices: string[] = [];
      for (const [i, d] of dates.entries()) {
        invoices.push((await issue({ docType: 'TAX_INVOICE', documentDate: day(d), lines: [line(i), line(i + 1)] })).id);
        await issue({ docType: 'TAX_INVOICE_RECEIPT', documentDate: day(d), payment: { method: i % 2 ? 'BANK' : 'CASH', receivedOn: day(d) }, lines: [line(i)] });
        if (i % 2) await issue({ docType: 'RECEIPT', documentDate: day(d), payment: { method: 'CASH', receivedOn: day(d) }, lines: [line(i)] });
        if (i % 3 === 0) await issue({ docType: 'PAYMENT_REQUEST', documentDate: day(d), dueDate: day(d + 10), lines: [line(i)] });
        if (i % 4 === 1) await issue({ docType: 'CREDIT_NOTE', documentDate: day(d + 1), originalId: invoices[i], lines: [{ description: 'זיכוי', kind: 'SERVICE', quantity: '1', unitPrice: '20.00' }] });
      }

      const range = { from: day(5), to: day(28) };
      const all = await store.issuing.inRange(profileId, range.from, range.to);
      const history = await store.issuing.inRange(profileId, '2000-01-01', day(4));
      expect(all.length).toBeGreaterThan(20);
      expect(history.length).toBeGreaterThan(3);

      const source = storeUniformFileSource(store, profileId, range, PAGE);
      const filePages = await pagesOf(source.fileOrder());
      expect(filePages.flatMap((p) => p.documents.map((d) => d.id))).toEqual(all.map((d) => d.id));
      expect(filePages.every((p) => p.documents.length <= PAGE)).toBe(true);
      // Whole documents: the lines and payment lines are the ones `inRange` reads.
      expect(filePages.flatMap((p) => p.documents)).toEqual(all);

      const journalPages = await pagesOf(source.journalOrder());
      expect(journalPages.flatMap((p) => p.documents.map((d) => d.id))).toEqual([...all].sort(byJournal).map((d) => d.id));
      expect(journalPages.every((p) => p.documents.length <= PAGE)).toBe(true);
      expect(journalPages.length).toBeGreaterThan(5);

      expect((await pagesOf(source.history())).flatMap((p) => p.documents.map((d) => d.id))).toEqual(history.map((d) => d.id));
      expect(await pagesOf(storeUniformFileSource(store, profileId, { from: '2000-01-01', to: day(28) }, PAGE).history())).toEqual([]);

      // A credit note's page names its tax invoice, wherever the invoice is; an invoice with no Owed behind it is settled.
      const credit = filePages.flatMap((p) => p.documents.map((d) => ({ d, p }))).find(({ d }) => d.docType === 'CREDIT_NOTE')!;
      expect(credit.p.originals.get(credit.d.originalId!)).toMatchObject({ docType: 'TAX_INVOICE' });

      // MUT-1926: so does the history's, for the opening balances.
      const historyNotes = (await pagesOf(source.history())).flatMap((p) => p.documents.filter((d) => d.docType === 'CREDIT_NOTE').map((d) => p.originals.get(d.originalId!)?.docType));
      expect(historyNotes.every((docType) => docType === 'TAX_INVOICE')).toBe(true);

      // The route (pages of 500) holds the same file as the in-memory builder over the same documents.
      for (const asked of [range, { from: day(0), to: day(30) }, { from: day(20), to: day(30) }]) {
        const res = await h.app.request(`/v1/issuing/uniform-file?from=${asked.from}&to=${asked.to}&lang=he`, { headers: on });
        expect(res.status, await res.clone().text()).toBe(200);
        await expectStreamedFile(store, profileId, { zip: new Uint8Array(await res.arrayBuffer()), range: asked, producedAt: h.now() });
      }
    }, 120_000);
  });
}

suite('uniform file source on the memory store (MUT-875)', () => new MemoryLedgerStore());

if (url) suite('uniform file source on Postgres (MUT-875)', () => PrismaLedgerStore.connect(url));
