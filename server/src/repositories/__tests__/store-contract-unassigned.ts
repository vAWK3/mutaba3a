import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';
import { seedStatusFixtures } from './store-contract-issued-states.js';

const at = (ms: number) => new Date(Date.UTC(2026, 11, 24, 10, 0, 0, ms));
const PAGE = { limit: 20, cursor: null };

/** MUT-2547 (ADR-762): what Unassigned reads and writes, one contract for the memory store and Postgres. */
export function describeUnassignedContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name}: files a person doesn't know (MUT-2547)`, () => {
    async function world() {
      const store = await makeStore();
      const { org, other, userId, docs } = await seedStatusFixtures(store);
      const receipt = async () => {
        const made = await store.expenseReceipts.create({ organizationId: org.id, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-12-24', suggested: { readerVersion: 't', vendorName: { value: 'Read', source: 'ocr', confidence: 0.9 }, registrationNo: { value: '514123456', source: 'ocr', confidence: 0.9 } }, uploadedByUserId: userId, requestId: null } as never, at(1));
        await store.expenseReceipts.setKey(org.id, made.id, `r/${made.id}`);
        return (await store.expenseReceipts.complete(org.id, made.id, at(2)))!;
      };
      return { store, org, other, userId, docs, receipt };
    }

    it('a marked receipt is apart from the others in the list and the count, and back at the next version', async () => {
      const { store, org, other, receipt } = await world();
      const [a, b] = [await receipt(), await receipt()];
      expect(await store.expenseReceipts.setUnknown(other.id, a.id, a.version, at(5))).toEqual({ kind: 'not_found' });
      expect(await store.expenseReceipts.setUnknown(org.id, a.id, a.version + 1, at(5))).toMatchObject({ kind: 'stale' });
      expect(await store.expenseReceipts.setUnknown(org.id, a.id, a.version, at(5))).toMatchObject({ kind: 'updated', record: { unknownAt: at(5), filingStatus: 'TO_REVIEW', version: a.version + 1 } });
      const ids = async (unknown?: boolean) => (await store.expenseReceipts.list(org.id, { filingStatus: 'TO_REVIEW', ...(unknown === undefined ? {} : { unknown }) }, PAGE)).items.map((r) => r.id).sort();
      expect(await ids(true)).toEqual([a.id]);
      expect(await ids(false)).toEqual([b.id]);
      expect(await ids()).toEqual([a.id, b.id].sort());
      expect(await store.expenseReceipts.countUnknown(org.id)).toBe(1);
      expect(await store.expenseReceipts.countUnknown(other.id)).toBe(0);
      expect(await store.expenseReceipts.countByFilingStatus(org.id)).toMatchObject({ toReview: 2 });
      expect(await store.expenseReceipts.countByFilingStatus(org.id, { unknown: false })).toMatchObject({ toReview: 1 });
      expect(await store.expenseReceipts.getById(org.id, a.id, { unknown: false })).toBeNull();
      expect(await store.expenseReceipts.setUnknown(org.id, a.id, a.version + 1, null)).toMatchObject({ kind: 'updated', record: { unknownAt: null } });
      expect(await store.expenseReceipts.countUnknown(org.id)).toBe(0);
    });

    it('the party a person says replaces the read one, clears a number given as null, and ends the mark', async () => {
      const { store, org, receipt } = await world();
      const r = await receipt();
      await store.expenseReceipts.setUnknown(org.id, r.id, r.version, at(5));
      const set = await store.expenseReceipts.setParty(org.id, r.id, r.version + 1, { name: 'Paz', registrationNo: null, phone: '052-1234567' });
      expect(set).toMatchObject({ kind: 'updated', record: { unknownAt: null, suggested: { readerVersion: 't', vendorName: { value: 'Paz' }, phone: { value: '052-1234567' } } } });
      expect((await store.expenseReceipts.getById(org.id, r.id))!.suggested!.registrationNo).toBeUndefined();
      expect(await store.expenseReceipts.setParty(org.id, r.id, r.version, { name: 'X' })).toMatchObject({ kind: 'stale' });
    });

    it('a moved receipt arrives with no mark', async () => {
      const { store, org, other, receipt } = await world();
      const r = await receipt();
      await store.expenseReceipts.setUnknown(org.id, r.id, r.version, at(5));
      expect(await store.expenseReceipts.moveToProfile({ organizationId: org.id, receiptId: r.id, targetOrganizationId: other.id, storageKey: 'moved' })).toMatchObject({ kind: 'moved' });
      expect(await store.expenseReceipts.countUnknown(other.id)).toBe(0);
    });

    it('a marked invoice copy leaves the direction counts; only while To review, at its version', async () => {
      const { store, org, userId } = await world();
      const id = randomUUID();
      const attachmentId = randomUUID();
      await store.incomeInvoices.startUploads({ organizationId: org.id, uploadedByUserId: userId, uploadBatchId: null, files: [{ id, attachmentId, storageKey: `i/${id}`, filename: 'i.pdf', mimeType: 'application/pdf', sizeBytes: 10, contentSha256: 'b'.repeat(64) }], at: at(1) });
      await store.incomeInvoices.complete({ organizationId: org.id, id, at: at(2), generation: null, usage: null });
      const { version } = (await store.incomeInvoices.getById(org.id, id))!;
      const total = async () => Object.values(await store.incomeInvoices.directionCounts(org.id)).reduce((n, x) => n + x, 0);
      expect(await total()).toBe(1);
      expect(await store.incomeInvoices.setUnknown(org.id, id, version + 1, at(5))).toMatchObject({ kind: 'stale' });
      expect(await store.incomeInvoices.setUnknown(org.id, id, version, at(5))).toMatchObject({ kind: 'updated', record: { unknownAt: at(5), status: 'TO_REVIEW' } });
      expect(await total()).toBe(0);
      expect(await store.incomeInvoices.countUnknown(org.id)).toBe(1);
      expect((await store.incomeInvoices.list(org.id, { status: 'TO_REVIEW', unknown: true }, PAGE)).items.map((r) => r.id)).toEqual([id]);
      expect((await store.incomeInvoices.list(org.id, { status: 'TO_REVIEW', unknown: false }, PAGE)).items).toEqual([]);
      await store.incomeInvoices.discard(org.id, id, at(6), at(7));
      expect(await store.incomeInvoices.countUnknown(org.id)).toBe(0);
      expect(await store.incomeInvoices.setUnknown(org.id, id, version + 2, null)).toMatchObject({ kind: 'not_reviewable' });
    });

    it('a file on nothing is listed, goes to a customer or away, and only while it is on nothing', async () => {
      const { store, org, other, userId, docs } = await world();
      const documentId = Object.values(docs)[0]!.id;
      const customer = await store.customers.create({ organizationId: org.id, name: 'Gulf Feed', email: null, phone: null, notes: null } as never, at(0));
      const paper = async (ms: number) => {
        const p = await store.attachments.createPaper({ organizationId: org.id, kind: 'OTHER', filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 10, customerId: null, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null, issuedDocumentId: documentId, paperKind: 'ORDER', linkedAt: at(ms), linkedByUserId: userId }, at(ms));
        await store.attachments.completePaper(org.id, p.id, at(ms), null);
        return p.id;
      };
      const [a, b, linked] = [await paper(1), await paper(2), await paper(3)];
      expect(await store.attachments.listUnplaced(org.id, 10)).toEqual([]);
      for (const id of [a, b]) await store.attachments.unlinkPaper(org.id, id, documentId);
      expect((await store.attachments.listUnplaced(org.id, 10)).map((f) => f.id)).toEqual([b, a]);
      expect((await store.attachments.listUnplaced(org.id, 1)).map((f) => f.id)).toEqual([b]);
      expect(await store.attachments.countUnplaced(org.id)).toBe(2);
      expect(await store.attachments.countUnplaced(other.id)).toBe(0);
      expect(await store.attachments.placeOnCustomer(other.id, a, customer.id)).toBeNull();
      expect(await store.attachments.placeOnCustomer(org.id, linked, customer.id)).toBeNull();
      expect(await store.attachments.placeOnCustomer(org.id, a, customer.id)).toMatchObject({ customerId: customer.id, paperKind: null });
      expect((await store.attachments.list(org.id, { customerId: customer.id }, PAGE)).items.map((f) => f.id)).toEqual([a]);
      expect(await store.attachments.removeUnplaced(org.id, linked, at(9))).toBeNull();
      expect((await store.attachments.removeUnplaced(org.id, b, at(9)))?.deletedAt).toEqual(at(9));
      expect(await store.attachments.countUnplaced(org.id)).toBe(0);
    });

    it('a file something else points at is never on nothing: a cheque’s photo, an invoice attached to an income with no customer', async () => {
      const { store, org } = await world();
      const file = async (kind: 'OTHER' | 'INVOICE', ms: number) => {
        const f = await store.attachments.create({ organizationId: org.id, kind, filename: 'cheque.jpg', mimeType: 'image/jpeg', sizeBytes: 10, customerId: null, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null }, at(ms));
        await store.attachments.complete(org.id, f.id, at(ms), null);
        return f.id;
      };
      for (const id of [await file('OTHER', 1), await file('INVOICE', 2)]) {
        expect((await store.attachments.getById(org.id, id))?.status).toBe('READY');
        expect(await store.attachments.removeUnplaced(org.id, id, at(9))).toBeNull();
        expect(await store.attachments.getById(org.id, id)).not.toBeNull();
      }
      expect(await store.attachments.listUnplaced(org.id, 10)).toEqual([]);
      expect(await store.attachments.countUnplaced(org.id)).toBe(0);
    });

    it('a learned name finds its vendor from then on, and never takes another vendor’s name', async () => {
      const { store, org, other } = await world();
      const vendor = (label: string) => store.vendors.resolve({ organizationId: org.id, name: label, registrationNo: null, phone: null, email: null } as never, at(1));
      const [paz, delek] = [(await vendor('Paz'))!, (await vendor('Delek'))!];
      expect(await store.vendors.learnName(org.id, paz.id, 'PAZ Station 12', at(2))).toBe(true);
      expect((await store.vendors.findByName(org.id, 'paz station 12'))?.id).toBe(paz.id);
      expect(await store.vendors.learnName(org.id, delek.id, 'Paz Station 12', at(3))).toBe(false);
      expect(await store.vendors.learnName(org.id, delek.id, '...', at(3))).toBe(false);
      expect(await store.vendors.learnName(other.id, paz.id, 'Elsewhere', at(3))).toBe(false);
      expect((await store.vendors.findByName(org.id, 'paz station 12'))?.id).toBe(paz.id);
    });
  });
}
