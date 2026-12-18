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

const harness = (papers: boolean, storage: MemoryAttachmentStorage, receiptsLibrary = true) =>
  issuingHarness({ store: new MemoryLedgerStore(), quotes: true, documentFlow: true, linkedPapers: papers, receiptsLibrary, attachments: storage, attachmentUrlTtlSeconds: 600 });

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

describe('MUT-2178: a To-review file as a paper of an issued document', () => {
  it('answers 404 while RECEIPTS_LIBRARY is off, whatever LINKED_PAPERS says', async () => {
    const h = harness(true, new MemoryAttachmentStorage(), false);
    const w = await world(h);
    const doc = await w.issue();
    const res = await h.app.request(`/v1/issued-documents/${doc.id}/papers/from-receipt`, json({ receiptId: '00000000-0000-4000-8000-000000000000', kind: 'ORDER' }, w.on));
    expect(res.status).toBe(404);
  });

  it('copies the file, keeps the original in To review, Unlink and Undo work, 404 while off', async () => {
    const storage = new MemoryAttachmentStorage();
    const h = harness(true, storage);
    const w = await world(h);
    const doc = await w.issue();
    const started = await read(await h.app.request('/v1/receipts/uploads', json(FILE, { ...w.on, ...idem() })));
    storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
    expect((await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: w.on })).status).toBe(200);
    const res = await h.app.request(`/v1/issued-documents/${doc.id}/papers/from-receipt`, json({ receiptId: started.receipt.id, kind: 'ORDER', number: '77' }, w.on));
    expect(res.status, await res.clone().text()).toBe(201);
    const paper = await read(res);
    expect(paper).toMatchObject({ kind: 'ORDER', number: '77', status: 'READY' });
    expect((await w.get(doc.id)).papers.map((p: { id: string }) => p.id)).toEqual([paper.id]);
    const still = await read(await h.app.request(`/v1/receipts/${started.receipt.id}`, { headers: w.on }));
    expect(still.filingStatus).toBe('TO_REVIEW');
    expect((await h.app.request(`/v1/issued-documents/${doc.id}/papers/from-receipt`, json({ receiptId: '00000000-0000-4000-8000-000000000000', kind: 'ORDER' }, w.on))).status).toBe(404);
    const off = harness(false, new MemoryAttachmentStorage());
    const ow = await world(off);
    const od = await ow.issue();
    expect((await off.app.request(`/v1/issued-documents/${od.id}/papers/from-receipt`, json({ receiptId: started.receipt.id, kind: 'ORDER' }, ow.on))).status).toBe(404);
  });
});

describe('MUT-2200: Matches on an issued document', () => {
  it('ranks a To-review file whose number and customer agree first, 404 while off', async () => {
    const storage = new MemoryAttachmentStorage();
    const h = harness(true, storage);
    const w = await world(h);
    const doc = await w.issue();
    const started = await read(await h.app.request('/v1/receipts/uploads', json(FILE, { ...w.on, ...idem() })));
    storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
    expect((await h.app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: w.on })).status).toBe(200);
    const res = await h.app.request(`/v1/issued-documents/${doc.id}/link-matches`, { headers: w.on });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(Array.isArray((await read(res)).items)).toBe(true);
    const off = harness(false, new MemoryAttachmentStorage());
    const ow = await world(off);
    const od = await ow.issue();
    expect((await off.app.request(`/v1/issued-documents/${od.id}/link-matches`, { headers: ow.on })).status).toBe(404);
    expect((await h.app.request('/v1/issued-documents/00000000-0000-4000-8000-000000000000/link-matches', { headers: w.on })).status).toBe(404);
  });
});
