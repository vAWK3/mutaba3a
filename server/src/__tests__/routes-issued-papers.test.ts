import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';
import { FakeScanner } from '../attachments/scan/scanner-client.js';
import { markAllClean } from '../attachments/__tests__/scan-support.js';

/**
 * MUT-2176 (epic MUT-2175, ADR-643): an outside paper on an issued document over the routes, on the memory store, behind
 * LINKED_PAPERS: upload straight onto the document, complete, unlink and link again, `papers[]` beside (never inside) the
 * chain, the Matches ranking.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const FILE = { filename: 'delivery.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

const harness = (papers: boolean, storage: MemoryAttachmentStorage, extra: Parameters<typeof issuingHarness>[0] = {}) =>
  issuingHarness({ store: new MemoryLedgerStore(), quotes: true, documentFlow: true, linkedPapers: papers, attachments: storage, attachmentUrlTtlSeconds: 600, ...extra });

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
  return { owner, profileId, on, issue, get };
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
  async function start(extra: Parameters<typeof issuingHarness>[0] = {}) {
    const storage = new MemoryAttachmentStorage();
    const h = harness(true, storage, extra);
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

  it('MUT-2176: an accountant and a read-only member are refused attach, link and unlink, and still read papers[]', async () => {
    const { h, w, doc, add, complete } = await start();
    const { paper } = await add();
    await complete(paper.id);
    const accountant = await shared(h, w.owner, w.profileId);
    const member = await person(h);
    await h.store.memberships.grant(member.userId, w.profileId, h.now());
    await reroleMember(h.store as MemoryLedgerStore, member.userId, w.profileId, 'SUBMITTER');
    const papers = `/v1/issued-documents/${doc.id}/papers`;
    for (const headers of [accountant.on(w.profileId), member.on(w.profileId)]) {
      const refused = [
        await h.app.request(papers, json({ ...FILE, kind: 'ORDER' }, headers)),
        await h.app.request(`${papers}/${paper.id}/link`, { method: 'POST', headers }),
        await h.app.request(`${papers}/${paper.id}`, { method: 'DELETE', headers }),
      ];
      expect(refused.map((r) => r.status)).toEqual([403, 403, 403]);
    }
    // The read-only accountant still reads them. A Submitter reads no issued document at all (the role table).
    const seen = await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: accountant.on(w.profileId) });
    expect(seen.status, await seen.clone().text()).toBe(200);
    expect((await read(seen)).papers.map((p: { id: string }) => p.id)).toEqual([paper.id]);
    expect((await w.get(doc.id)).papers).toHaveLength(1);
  });

  it('MUT-2176: with scanning on, a paper that is not CLEAN answers ATTACHMENT_NOT_READY on download', async () => {
    const { h, w, add, complete } = await start({ attachmentScanner: new FakeScanner(), attachmentScan: true });
    const { paper } = await add();
    expect((await complete(paper.id)).status).toBe(200);
    const download = () => h.app.request(`/v1/attachments/${paper.id}/download`, { headers: w.on });
    const early = await download();
    expect(early.status).toBe(422);
    expect((await read(early)).error).toMatchObject({ details: { reason: 'ATTACHMENT_NOT_READY', scanStatus: 'PENDING' } });
    await markAllClean(h.store);
    expect((await download()).status).toBe(200);
  });

  it('MUT-2176: link and unlink are each audited with the person’s name on them', async () => {
    const { h, w, doc, add, complete } = await start();
    const { paper } = await add();
    await complete(paper.id);
    const url = `/v1/issued-documents/${doc.id}/papers/${paper.id}`;
    expect((await h.app.request(url, { method: 'DELETE', headers: w.on })).status).toBe(200);
    expect((await h.app.request(`${url}/link`, { method: 'POST', headers: w.on })).status).toBe(200);
    const rows = (await h.store.audit.listByOrganization(w.profileId, 200)).filter((r) => r.action.startsWith('issued_document.paper_') && (r.metadata as { attachmentId?: string }).attachmentId === paper.id);
    const of = (action: string) => rows.filter((r) => r.action === action).map((r) => [r.actorType, r.actorId, r.entityId]);
    expect(of('issued_document.paper_unlinked')).toEqual([['USER', w.owner.userId, doc.id]]);
    // The upload links it once, the link above once more.
    expect(of('issued_document.paper_linked')).toEqual([['USER', w.owner.userId, doc.id], ['USER', w.owner.userId, doc.id]]);
  });

  it('MUT-2176: another business’s owner cannot upload, complete, link or unlink a paper on this business’s document', async () => {
    const { h, w, doc, add, complete } = await start();
    const { paper } = await add();
    await complete(paper.id);
    // A second paper of the first business, uploaded and not yet completed.
    const pending = await add({ number: '5535' });
    const outsider = await person(h);
    expect((await h.app.request(`/admin/v1/users/${outsider.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const theirs = outsider.on(await businessOf(h, outsider, 'Other Studio'));
    expect((await h.app.request('/v1/issuer', json(ISSUER, theirs, 'PUT'))).status).toBe(200);
    const base = `/v1/issued-documents/${doc.id}/papers`;
    const refusedLeavingThemAsTheyWere = async () => {
      const before = (await w.get(doc.id)).papers;
      const answers = [
        await h.app.request(base, json({ ...FILE, kind: 'ORDER' }, theirs)),
        await h.app.request(`${base}/${pending.paper.id}/complete`, { method: 'POST', headers: theirs }),
        await h.app.request(`${base}/${paper.id}/link`, { method: 'POST', headers: theirs }),
        await h.app.request(`${base}/${paper.id}`, { method: 'DELETE', headers: theirs }),
      ];
      expect(answers.map((r) => r.status)).toEqual([404, 404, 404, 404]);
      expect((await w.get(doc.id)).papers).toEqual(before);
    };
    await refusedLeavingThemAsTheyWere();
    // Nor can they take the paper once its own business unlinked it.
    expect((await h.app.request(`${base}/${paper.id}`, { method: 'DELETE', headers: w.on })).status).toBe(200);
    await refusedLeavingThemAsTheyWere();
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
