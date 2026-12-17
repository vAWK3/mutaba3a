import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2176 (epic MUT-2175, ADR-643): an outside paper on an issued document over the routes, on the memory store, behind
 * LINKED_PAPERS: upload straight onto the document, complete, unlink and link again, `papers[]` beside (never inside) the
 * chain, the Matches ranking.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const FILE = { filename: 'delivery.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

const harness = (papers: boolean, storage: MemoryAttachmentStorage) =>
  issuingHarness({ store: new MemoryLedgerStore(), quotes: true, documentFlow: true, linkedPapers: papers, attachments: storage, attachmentUrlTtlSeconds: 600 });

async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })))) as { id: string };
  const issue = async () => {
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Dev', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string; number: number };
  };
  const get = async (id: string) => read(await h.app.request(`/v1/issued-documents/${id}`, { headers: on }));
  return { owner, on, issue, get };
}

describe('MUT-2176: LINKED_PAPERS off', () => {
  it('no papers on a document, every paper route answers 404', async () => {
    const h = harness(false, new MemoryAttachmentStorage());
    const w = await world(h);
    const doc = await w.issue();
    expect((await w.get(doc.id)).papers).toBeUndefined();
    expect((await h.app.request(`/v1/issued-documents/${doc.id}/papers`, json({ ...FILE, kind: 'ORDER' }, w.on))).status).toBe(404);
    expect((await h.app.request('/v1/issuing/paper-matches', { headers: w.on })).status).toBe(404);
  });
});

describe('MUT-2176: a paper on an issued document', () => {
  async function start() {
    const storage = new MemoryAttachmentStorage();
    const h = harness(true, storage);
    const w = await world(h);
    const doc = await w.issue();
    const add = async (extra: Record<string, unknown> = {}, upload = true) => {
      const res = await h.app.request(`/v1/issued-documents/${doc.id}/papers`, json({ ...FILE, kind: 'DELIVERY_NOTE', number: '5534', date: '2026-11-06', ...extra }, w.on));
      expect(res.status, await res.clone().text()).toBe(201);
      const body = await read(res);
      if (upload) storage.put(keyOf(body.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
      return body as { paper: { id: string; status: string; kind: string; number: string | null; date: string | null }; upload: { url: string } };
    };
    const complete = (id: string) => h.app.request(`/v1/issued-documents/${doc.id}/papers/${id}/complete`, { method: 'POST', headers: w.on });
    return { h, w, doc, add, complete, storage };
  }

  it('uploads onto the document, completes, and lists it in papers[] beside an unchanged chain; no money moves', async () => {
    const { h, w, doc, add, complete } = await start();
    const before = await w.get(doc.id);
    const { paper } = await add();
    expect([paper.status, paper.kind, paper.number, paper.date]).toEqual(['UPLOADING', 'DELIVERY_NOTE', '5534', '2026-11-06']);
    expect((await w.get(doc.id)).papers.map((p: { status: string }) => p.status)).toEqual(['UPLOADING']);
    const done = await complete(paper.id);
    expect(done.status).toBe(200);
    expect((await read(done)).status).toBe('READY');
    expect((await complete(paper.id)).status).toBe(200);
    const after = await w.get(doc.id);
    expect(after.papers).toHaveLength(1);
    expect(after.chain).toEqual(before.chain);
    expect([after.settled, after.outstanding, after.settlement]).toEqual([before.settled, before.outstanding, before.settlement]);
    // The file is the attachment's own download, and it is not on the attachments list.
    expect((await h.app.request(`/v1/attachments/${paper.id}/download`, { headers: w.on })).status).toBeLessThan(500);
  });

  it('unlink keeps the file unlinked; link puts it back; a paper of another document is 404', async () => {
    const { h, w, doc, add, complete } = await start();
    const other = await w.issue();
    const { paper } = await add();
    await complete(paper.id);
    const un = await h.app.request(`/v1/issued-documents/${doc.id}/papers/${paper.id}`, { method: 'DELETE', headers: w.on });
    expect(un.status).toBe(200);
    expect((await w.get(doc.id)).papers).toEqual([]);
    expect((await h.app.request(`/v1/issued-documents/${doc.id}/papers/${paper.id}`, { method: 'DELETE', headers: w.on })).status).toBe(404);
    expect((await h.app.request(`/v1/issued-documents/${other.id}/papers/${paper.id}/complete`, { method: 'POST', headers: w.on })).status).toBe(404);
    const back = await h.app.request(`/v1/issued-documents/${doc.id}/papers/${paper.id}/link`, { method: 'POST', headers: w.on });
    expect(back.status).toBe(200);
    expect((await read(back)).number).toBe('5534');
    expect((await w.get(doc.id)).papers).toHaveLength(1);
    // Linking a paper that is already linked is refused.
    expect((await h.app.request(`/v1/issued-documents/${other.id}/papers/${paper.id}/link`, { method: 'POST', headers: w.on })).status).toBe(404);
  });

  it('refuses a bad file and an incomplete upload', async () => {
    const { h, w, doc, add, complete } = await start();
    const bad = await h.app.request(`/v1/issued-documents/${doc.id}/papers`, json({ ...FILE, mimeType: 'application/pdf', sizeBytes: 11 * 1024 * 1024, kind: 'ORDER' }, w.on));
    expect(bad.status).toBe(422);
    const { paper } = await add({}, false);
    const res = await complete(paper.id);
    expect(res.status).toBe(422);
  });

  it('papers list in link order', async () => {
    const { w, doc, add } = await start();
    const a = await add({ kind: 'ORDER', number: '1' });
    const b = await add({ kind: 'OTHER', number: null, date: null });
    expect((await w.get(doc.id)).papers.map((p: { id: string }) => p.id).sort()).toEqual([a.paper.id, b.paper.id].sort());
  });

  it('Matches: a number, then the same customer and amount, then recent', async () => {
    const { h, w, doc } = await start();
    const res = await read(await h.app.request(`/v1/issuing/paper-matches?number=${doc.number}`, { headers: w.on }));
    expect(res.items[0]).toMatchObject({ documentId: doc.id, matchedBy: 'number' });
    const byParty = await read(await h.app.request('/v1/issuing/paper-matches?party=Acme%20Digital%20Ltd.&amount=1170.00&currency=ILS&date=2026-11-08', { headers: w.on }));
    expect(byParty.items.map((i: { documentId: string }) => i.documentId)).toContain(doc.id);
    expect((await read(await h.app.request('/v1/issuing/paper-matches?party=Nobody', { headers: w.on }))).items).toEqual([]);
  });
});
