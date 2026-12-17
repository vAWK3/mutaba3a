import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';
import { seedStatusFixtures } from './store-contract-issued-states.js';

const at = (ms: number) => new Date(Date.UTC(2026, 11, 18, 10, 0, 0, ms));

/** MUT-2176 (ADR-643): papers on an issued document, one contract for the memory store and Postgres. */
export function describeIssuedPapersContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name}: papers on an issued document (MUT-2176)`, () => {
    const paperInput = (organizationId: string, documentId: string | null, over: Record<string, unknown> = {}) => ({
      organizationId,
      kind: 'OTHER' as const,
      filename: 'note.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      customerId: null,
      projectId: null,
      paymentId: null,
      invoiceNumber: '5534',
      invoiceDate: '2026-11-06',
      uploadedByKeyId: null,
      requestId: null,
      issuedDocumentId: documentId,
      paperKind: 'DELIVERY_NOTE',
      linkedAt: at(0),
      linkedByUserId: null as string | null,
      ...over,
    });

    it('creates keyed and linked, completes, lists in link order, unlinks, links again, and never lists on /attachments', async () => {
      const store = await makeStore();
      const { org, other, userId, docs } = await seedStatusFixtures(store);
      const documentId = Object.values(docs)[0]!.id;
      const a = await store.attachments.createPaper(paperInput(org.id, documentId, { linkedByUserId: userId }), at(1));
      const b = await store.attachments.createPaper(paperInput(org.id, documentId, { paperKind: 'ORDER', linkedAt: at(5), linkedByUserId: userId }), at(2));
      expect(a.storageKey).toBe(`org/${org.id}/${a.id}`);
      expect(a).toMatchObject({ status: 'PENDING_UPLOAD', issuedDocumentId: documentId, paperKind: 'DELIVERY_NOTE', invoiceNumber: '5534' });
      expect((await store.attachments.completePaper(org.id, a.id, at(3), 'g1'))?.status).toBe('READY');
      expect((await store.attachments.papersOf(org.id, documentId, 50)).map((p) => p.id)).toEqual([a.id, b.id]);
      expect(await store.attachments.countPapers(org.id, documentId)).toBe(2);
      expect((await store.attachments.papersOf(other.id, documentId, 50))).toEqual([]);
      // A paper is not on the attachments list, and its own row reads through getById (the download).
      expect((await store.attachments.list(org.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
      expect((await store.attachments.getById(org.id, a.id))?.id).toBe(a.id);

      const un = await store.attachments.unlinkPaper(org.id, a.id, documentId);
      expect(un.kind).toBe('unlinked');
      expect(await store.attachments.countPapers(org.id, documentId)).toBe(1);
      expect((await store.attachments.getById(org.id, a.id))).toMatchObject({ issuedDocumentId: null, paperKind: 'DELIVERY_NOTE' });
      expect((await store.attachments.unlinkPaper(org.id, a.id, documentId)).kind).toBe('not_found');
      expect((await store.attachments.unlinkPaper(other.id, b.id, documentId)).kind).toBe('not_found');

      const again = await store.attachments.linkPaper(org.id, a.id, { issuedDocumentId: documentId, paperKind: 'DELIVERY_NOTE', number: '5534', date: '2026-11-06', userId, at: at(9) });
      expect(again.kind).toBe('linked');
      expect((await store.attachments.papersOf(org.id, documentId, 50)).map((p) => p.id)).toEqual([b.id, a.id]);
      // Already linked, or not a paper, or another profile's: refused.
      expect((await store.attachments.linkPaper(org.id, a.id, { issuedDocumentId: documentId, paperKind: 'ORDER', number: null, date: null, userId, at: at(10) })).kind).toBe('not_found');
      expect((await store.attachments.linkPaper(other.id, a.id, { issuedDocumentId: documentId, paperKind: 'ORDER', number: null, date: null, userId, at: at(10) })).kind).toBe('not_found');
    });
  });
}
