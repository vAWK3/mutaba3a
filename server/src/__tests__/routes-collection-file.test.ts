import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, JOB, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2323 (epic MUT-2321): the collection file (code: "case") over the routes, on the memory store. T0 is 2026-11-06;
 * the invoice is due 2026-08-01, so it is 97 days overdue (Israel's minimum 60), 1,180.00 ILS (minimum 500.00), and
 * ready once three contacts are logged. No file name, name or amount may reach an audit row or an event.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const PDF = { filename: 'signed-agreement-acme.pdf', mimeType: 'application/pdf', sizeBytes: 9 };
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

function harness() {
  const events = memoryServerEvents();
  const storage = new MemoryAttachmentStorage();
  // MUT-2239: the real first bytes, so a file that is not what it says is refused.
  storage.strictHeads = true;
  return { ...issuingHarness({ store: new MemoryLedgerStore(), customerReminders: true, collections: true, businessHome: true, serverEvents: events, attachments: storage, attachmentUrlTtlSeconds: 600 }), events, storage };
}
type H = ReturnType<typeof harness> & AccountantHarness;

async function world(h: H) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.', phone: '+972 52-123-4567' }, { ...on, ...idem() })));
  // MUT-2338: these flows run the whole sequence and the collection file.
  await h.store.customers.setCollectionLevel(profileId, customer.id, 'ESCALATE');
  const post = (path: string, body: Record<string, unknown>, headers = on) => h.app.request(path, json(body, { ...headers, ...idem() }));
  const get = (path: string, headers = on) => h.app.request(path, { headers });
  expect((await post('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-07-20', dueDate: '2026-08-01', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] })).status).toBe(201);
  const base = `/v1/customers/${customer.id}/collections/ILS`;
  const file = async (headers = on) => (await read(await get(`/v1/customers/${customer.id}/collections`, headers))).currencies[0].case;
  const contacts = async (count: number) => {
    for (let i = 0; i < count; i++) expect((await post(`/v1/customers/${customer.id}/contact-attempts`, { currency: 'ILS', channel: 'phone_call', on: `2026-10-1${i}` })).status).toBe(201);
  };
  const upload = async (kind: string, bytes = PDF_BYTES) => {
    const started = await read(await post(`${base}/case/evidence/upload`, { kind, ...PDF }));
    h.storage.put(keyOf(started.upload.url), { sizeBytes: PDF.sizeBytes, contentType: PDF.mimeType }, bytes);
    const done = await h.app.request(`${base}/case/evidence/${started.evidenceId}/complete`, { method: 'POST', headers: on });
    return { id: started.evidenceId as string, done };
  };
  return { owner, profileId, on, customerId: customer.id as string, post, get, base, file, contacts, upload };
}

const reasonOf = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason });
const checklist = (c: { checklist: Array<{ item: string; state: string; source: string | null }> }) => Object.fromEntries(c.checklist.map((i) => [i.item, i.source ?? i.state]));

describe('the collection file (MUT-2323)', () => {
  it('is computed from what MTB3A holds: ready once the contacts reach the minimum, with its checklist', async () => {
    const h = harness();
    const w = await world(h);
    expect(await w.file()).toMatchObject({ available: true, ready: false, daysOverdue: 97, attempts: 0, dismissedUntil: null, actedAt: null, smallClaimsCeiling: '39900.00', evidence: [] });
    expect(checklist(await w.file())).toEqual({ agreement: 'missing', service_proof: 'document', attempts: 'missing', prelegal: 'missing' });
    await w.contacts(3);
    const ready = await w.file();
    expect(ready).toMatchObject({ ready: true, attempts: 3 });
    expect(checklist(ready)).toMatchObject({ attempts: 'log' });
  });

  it('evidence: upload, check the first bytes, scan, count, open, remove; owners write, accountants read', async () => {
    const h = harness();
    const w = await world(h);
    expect(await reasonOf(await w.post(`${w.base}/case/evidence/upload`, { kind: 'AGREEMENT', ...PDF, mimeType: 'application/zip' }))).toEqual({ status: 422, reason: 'MIME_TYPE_UNSUPPORTED' });
    const bad = await w.upload('AGREEMENT', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]));
    expect(await reasonOf(bad.done)).toEqual({ status: 422, reason: 'UPLOAD_MISMATCH' });
    const good = await w.upload('AGREEMENT');
    expect(good.done.status).toBe(200);
    // Not clean yet: listed, not counted, not openable.
    expect((await w.file()).evidence).toEqual(expect.arrayContaining([expect.objectContaining({ id: good.id, kind: 'AGREEMENT', currency: 'ILS', file: expect.objectContaining({ name: PDF.filename, ready: false }) })]));
    expect(checklist(await w.file()).agreement).toBe('missing');
    expect(await reasonOf(await w.get(`${w.base}/case/evidence/${good.id}/file`))).toEqual({ status: 409, reason: 'FILE_NOT_READY' });
    await markAllClean(h.store);
    expect(checklist(await w.file()).agreement).toBe('evidence');
    expect((await read(await w.get(`${w.base}/case/evidence/${good.id}/file`))).url).toMatch(/^memory:\/\/download\/org\/.+\/case-evidence\//);
    // An accountant opens it and writes nothing.
    const acc = await shared(h, w.owner, w.profileId);
    const as = acc.on(w.profileId);
    expect((await w.get(`${w.base}/case/evidence/${good.id}/file`, as)).status).toBe(200);
    expect((await w.file(as)).evidence).toHaveLength(2);
    expect((await w.post(`${w.base}/case/evidence/upload`, { kind: 'OTHER', ...PDF }, as)).status).toBe(403);
    expect((await h.app.request(`${w.base}/case/evidence/${good.id}`, { method: 'DELETE', headers: as })).status).toBe(403);
    // Never on the attachments list.
    expect((await read(await w.get('/v1/attachments'))).items).toEqual([]);
    // Removed: stops counting at once.
    expect((await h.app.request(`${w.base}/case/evidence/${good.id}`, { method: 'DELETE', headers: w.on })).status).toBe(204);
    expect(checklist(await w.file()).agreement).toBe('missing');
    expect((await w.get(`${w.base}/case/evidence/${good.id}/file`)).status).toBe(404);
    // After 30 days the daily run deletes its file.
    h.setNow(new Date(h.now().getTime() + 31 * 86_400_000));
    const swept = await read(await h.app.request('/jobs/v1/collections/sweep', { method: 'POST', headers: JOB }));
    expect(swept.evidencePurged).toBe(1);
    const audit = await h.store.audit.list(w.profileId, {}, { limit: 100, cursor: null });
    const evidenceRows = audit.items.filter((a) => a.action.startsWith('collections.evidence'));
    expect(evidenceRows.map((a) => [a.action, a.metadata])).toEqual([
      ['collections.evidence_added', { currency: 'ILS', kind: 'AGREEMENT' }],
      ['collections.evidence_removed', { currency: 'ILS', kind: 'AGREEMENT' }],
    ]);
    expect(JSON.stringify([audit.items, h.events.events])).not.toContain(PDF.filename);
    expect(h.events.events.filter((e) => e.name === 'collection_evidence_added').map((e) => e.properties)).toEqual([{ kind: 'agreement' }]);
  });

  it('act ends the sequence (CASE); dismiss hides it for some days; the ready list and Home follow; the daily run notes it once', async () => {
    const h = harness();
    const w = await world(h);
    await w.post(`${w.base}/start`, {});
    await w.contacts(3);
    const sweep = async () => read(await h.app.request('/jobs/v1/collections/sweep', { method: 'POST', headers: JOB }));
    expect((await sweep()).casesReady).toBe(1);
    expect((await sweep()).casesReady).toBe(0);
    expect(h.events.events.filter((e) => e.name === 'collection_case_ready')).toHaveLength(1);
    expect((await read(await w.get('/v1/collections?state=case_ready'))).items).toEqual([expect.objectContaining({ customerId: w.customerId, currency: 'ILS' })]);
    const home = async () => (await read(await h.app.request(`/v1/profiles/${w.profileId}/home`, { headers: w.owner.auth }))).needsYou.cards as Array<{ type: string; target: { route: string; params: Record<string, string> } }>;
    expect((await home()).find((c) => c.type === 'collection_case_ready')).toMatchObject({ target: { route: 'customer', params: { customerId: w.customerId, currency: 'ILS', section: 'case' } } });
    // Dismissed for 7 days.
    expect(await read(await w.post(`${w.base}/case/dismiss`, { days: 7 }))).toMatchObject({ ready: false, dismissedUntil: '2026-11-13' });
    expect((await read(await w.get('/v1/collections?state=case_ready'))).items).toEqual([]);
    expect((await home()).map((c) => c.type)).not.toContain('collection_case_ready');
    // Taken further: the sequence ends CASE, the item stays away until a new sequence starts.
    const acted = await read(await w.post(`${w.base}/case/act`, {}));
    expect(acted.actedAt).toBe(h.now().toISOString());
    expect(acted.dismissedUntil).toBeNull();
    expect((await read(await w.get(`/v1/customers/${w.customerId}/collections`))).currencies[0].sequence).toBeNull();
    expect(h.events.events.filter((e) => e.name === 'collection_sequence_ended').map((e) => e.properties)).toEqual([{ reason: 'case', stage_reached: 'none' }]);
    expect((await home()).map((c) => c.type)).not.toContain('collection_case_ready');
    h.setNow(new Date(h.now().getTime() + 60_000));
    await w.post(`${w.base}/start`, {});
    expect((await read(await w.get('/v1/collections?state=case_ready'))).items).toHaveLength(1);
    expect(h.events.events.filter((e) => ['collection_case_acted', 'collection_case_dismissed'].includes(e.name)).map((e) => [e.name, e.properties])).toEqual([
      ['collection_case_dismissed', { days: 7 }],
      ['collection_case_acted', {}],
    ]);
  });

  it('the policy carries the file’s thresholds; owners change them', async () => {
    const h = harness();
    const w = await world(h);
    const policy = await read(await w.get('/v1/collections/policy'));
    expect(policy.case).toEqual({ minDaysOverdue: 60, minAmount: { ILS: '500.00' }, minAttempts: 3, defaults: { minDaysOverdue: 60, minAmount: { ILS: '500.00' }, minAttempts: 3 } });
    const put = (body: Record<string, unknown>, version: number) => h.app.request('/v1/collections/policy', json({ autoStart: false, stages: null, minDaysBetweenSteps: null, ...body }, { ...w.on, 'if-match': String(version) }, 'PUT'));
    expect(await reasonOf(await put({ case: { minDaysOverdue: 30, minAmount: { ILS: 'lots' }, minAttempts: 1 } }, 1))).toEqual({ status: 422, reason: 'AMOUNT_INVALID' });
    const saved = await read(await put({ case: { minDaysOverdue: 30, minAmount: { ILS: '2000.00' }, minAttempts: 1 } }, 1));
    expect(saved.case).toMatchObject({ minDaysOverdue: 30, minAmount: { ILS: '2000.00' }, minAttempts: 1 });
    await w.contacts(1);
    expect((await w.file()).ready).toBe(false); // 1,180.00 < 2,000.00
    // A PUT without `case` keeps it.
    expect((await read(await put({ autoStart: true }, 2))).case.minAttempts).toBe(1);
  });

  it('owners only act and dismiss; a personal profile has none', async () => {
    const h = harness();
    const w = await world(h);
    const acc = await shared(h, w.owner, w.profileId);
    expect((await w.post(`${w.base}/case/act`, {}, acc.on(w.profileId))).status).toBe(403);
    expect((await w.post(`${w.base}/case/dismiss`, { days: 7 }, acc.on(w.profileId))).status).toBe(403);
    expect(await reasonOf(await w.post(`${w.base}/case/dismiss`, { days: 0 }))).toMatchObject({ status: 422 });
    expect(await reasonOf(await h.app.request(`/v1/collections/policy`, { headers: w.owner.on(w.owner.personalId) }))).toEqual({ status: 404, reason: 'NOT_A_BUSINESS_PROFILE' });
  });

  it('MUT-2389: the list carries the file of a row with every step sent, then the closed file; the card lists the overdue documents', async () => {
    const h = harness();
    const w = await world(h);
    const list = async (query = '?state=active') => read(await w.get(`/v1/collections${query}`));
    await w.post(`${w.base}/start`, {});
    expect(await list()).toMatchObject({ items: [{ customerId: w.customerId, file: null }], closedFiles: [] });
    expect((await read(await w.get(`/v1/customers/${w.customerId}/collections`))).currencies[0].documents).toEqual([expect.objectContaining({ docType: 'TAX_INVOICE', number: expect.stringContaining('1') })]);
    for (const [day, stage] of [['2026-11-06', 'friendly'], ['2026-11-20', 'firm'], ['2026-12-10', 'final'], ['2027-01-10', 'prelegal']] as const) {
      h.setNow(new Date(`${day}T10:00:00.000Z`));
      expect((await w.post(`/v1/customers/${w.customerId}/contact-attempts`, { currency: 'ILS', channel: 'phone_call', on: day, stage })).status).toBe(201);
    }
    const card = await w.file();
    expect((await list()).items[0].file).toEqual({ ready: true, missing: card.checklist.filter((i: { state: string }) => i.state === 'missing').length });
    // Reminders only: no file to show.
    await h.store.customers.setCollectionLevel(w.profileId, w.customerId, 'REMINDERS');
    expect((await list()).items[0].file).toBeNull();
    await h.store.customers.setCollectionLevel(w.profileId, w.customerId, 'ESCALATE');
    expect((await w.post(`${w.base}/case/act`, {})).status).toBe(200);
    const closed = [{ customerId: w.customerId, currency: 'ILS', closedAt: h.now().toISOString() }];
    expect(await list()).toMatchObject({ items: [], closedFiles: closed });
    expect((await list('?state=paused')).closedFiles).toEqual(closed);
    // Reopened: no longer closed.
    await w.post(`${w.base}/start`, {});
    expect((await list()).closedFiles).toEqual([]);
  });
});
