import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2333 (epic MUT-2321): the collection file as one ZIP and the printed letter, over the routes, on the memory store
 * with the development signer. The invoice (1,180.00 ILS) is due 2026-08-01; T0 is 2026-11-06. Nothing is stored; no
 * name, amount or file name reaches an audit row or an event.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const PDF = { filename: 'signed agreement (acme).pdf', mimeType: 'application/pdf', sizeBytes: 9 };
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

function harness(options: { limits?: { maxFiles: number; maxBytes: number }; perHour?: number; on?: boolean } = {}) {
  const events = memoryServerEvents();
  const storage = new MemoryAttachmentStorage();
  storage.strictHeads = true;
  return {
    ...issuingHarness({
      store: new MemoryLedgerStore(),
      customerReminders: true,
      collections: options.on ?? true,
      businessHome: true,
      serverEvents: events,
      attachments: storage,
      attachmentUrlTtlSeconds: 600,
      ...(options.perHour ? { caseFileLimiter: new SlidingWindowRateLimiter(options.perHour) } : {}),
      ...(options.limits ? { caseFileLimits: options.limits } : {}),
    }),
    events,
    storage,
  };
}
type H = ReturnType<typeof harness> & AccountantHarness;

async function world(h: H, customerName = 'Acme Digital Ltd.') {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: customerName, phone: '+972 52-123-4567' }, { ...on, ...idem() })));
  // MUT-2338: these flows run the whole sequence and the collection file.
  await h.store.customers.setCollectionLevel(profileId, customer.id, 'ESCALATE');
  const post = (path: string, body: Record<string, unknown>, headers = on) => h.app.request(path, json(body, { ...headers, ...idem() }));
  expect((await post('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-07-20', dueDate: '2026-08-01', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] })).status).toBe(201);
  const base = `/v1/customers/${customer.id}/collections/ILS`;
  return { owner, profileId, on, customerId: customer.id as string, post, base };
}

const reasonOf = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason });
const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());

describe('the collection file as one ZIP (MUT-2333)', () => {
  it('streams the summary, the statement, a signed copy of each overdue document and the clean evidence, and records the export', async () => {
    const h = harness();
    const w = await world(h);
    await w.post(`${w.base}/start`, {});
    await w.post(`/v1/customers/${w.customerId}/reminders`, { currency: 'ILS', channel: 'whatsapp' });
    await w.post(`/v1/customers/${w.customerId}/contact-attempts`, { currency: 'ILS', channel: 'letter', registered: true, on: '2026-10-20' });
    const started = await read(await w.post(`${w.base}/case/evidence/upload`, { kind: 'AGREEMENT', ...PDF }));
    h.storage.put(keyOf(started.upload.url), { sizeBytes: PDF.sizeBytes, contentType: PDF.mimeType }, PDF_BYTES);
    expect((await h.app.request(`${w.base}/case/evidence/${started.evidenceId}/complete`, { method: 'POST', headers: w.on })).status).toBe(200);
    await markAllClean(h.store);
    const res = await w.post(`${w.base}/case-file?language=en`, {});
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="case-[0-9a-f]{8}-ILS\.zip"$/);
    const files = unzipSync(await bytesOf(res));
    expect(Object.keys(files).sort()).toEqual(['case-summary.pdf', 'documents/tax_invoice-1.pdf', 'evidence/01-agreement.pdf', 'statement.pdf'].sort());
    expect(files['evidence/01-agreement.pdf']).toEqual(PDF_BYTES);
    const summary = pageText((await inspectPdf(files['case-summary.pdf']!)).pages.flat());
    expect(summary).toContain('Acme Digital Ltd.');
    expect(summary).toContain('Collection file');
    expect(summary).toContain('1,180.00');
    expect(summary).toContain('Registered letter');
    expect(summary).toContain('Friendly reminder');
    expect((await inspectPdf(files['documents/tax_invoice-1.pdf']!)).pageCount).toBeGreaterThanOrEqual(1);
    expect((await inspectPdf(files['statement.pdf']!)).pageCount).toBeGreaterThanOrEqual(1);
    // Recorded: the file's last export, an audit row and an event, none with a name, an amount or a file name.
    const view = await read(await h.app.request(`/v1/customers/${w.customerId}/collections`, { headers: w.on }));
    expect(view.currencies[0].case.lastExportedAt).toBe(h.now().toISOString());
    const audit = (await h.store.audit.list(w.profileId, { action: 'collections.case_exported' }, { limit: 5, cursor: null })).items;
    expect(audit.map((a) => a.metadata)).toEqual([{ currency: 'ILS' }]);
    expect(h.events.events.filter((e) => e.name === 'collection_case_exported').map((e) => e.properties)).toEqual([{ evidence_bucket: 'one_two', language: 'en' }]);
    expect(JSON.stringify([audit, h.events.events])).not.toMatch(/Acme|1180|1,180|signed agreement/);
  });

  it('prints its summary in Arabic and Hebrew, right to left, with the customer’s name', async () => {
    for (const language of ['ar', 'he'] as const) {
      const h = harness();
      const w = await world(h, language === 'ar' ? 'شركة النور' : 'חברת האור');
      const files = unzipSync(await bytesOf(await w.post(`${w.base}/case-file?language=${language}`, {})));
      const inspection = await inspectPdf(files['case-summary.pdf']!);
      expect(inspection.notdefGlyphs).toEqual([]);
      const text = pageText(inspection.pages.flat()).replace(/\s+/g, '');
      // pdfjs gives right-to-left words in drawn order: check each word of the name.
      for (const word of (language === 'ar' ? 'شركة النور' : 'חברת האור').split(' ')) expect(text.includes(word) || text.includes([...word].reverse().join(''))).toBe(true);
    }
  });

  it('refuses what is too large (413), too often (429), nothing overdue (409), the flag off (404) and anyone but owners (403)', async () => {
    const tiny = harness({ limits: { maxFiles: 2, maxBytes: 40 * 1024 * 1024 } });
    const t = await world(tiny);
    expect(await reasonOf(await t.post(`${t.base}/case-file`, {}))).toEqual({ status: 413, reason: 'CASE_FILE_TOO_LARGE' });
    const thin = harness({ limits: { maxFiles: 50, maxBytes: 1_000 } });
    const n = await world(thin);
    expect(await reasonOf(await n.post(`${n.base}/case-file`, {}))).toEqual({ status: 413, reason: 'CASE_FILE_TOO_LARGE' });
    const small = harness({ perHour: 1 });
    const s = await world(small);
    expect((await s.post(`${s.base}/case-file`, {})).status).toBe(200);
    expect(await reasonOf(await s.post(`${s.base}/case-file`, {}))).toMatchObject({ status: 429 });
    const off = harness({ on: false });
    const o = await world(off);
    expect((await o.post(`${o.base}/case-file`, {})).status).toBe(404);
    const h = harness();
    const w = await world(h);
    expect(await reasonOf(await w.post(`/v1/customers/${w.customerId}/collections/USD/case-file`, {}))).toEqual({ status: 409, reason: 'NOTHING_OVERDUE' });
    const acc = await shared(h, w.owner, w.profileId);
    expect((await w.post(`${w.base}/case-file`, {}, acc.on(w.profileId))).status).toBe(403);
  });
});

describe('the printed letter (MUT-2333)', () => {
  it('prints the final and pre-legal steps on the letterhead with the amount and the pay-by day; records nothing but its event', async () => {
    const h = harness();
    const w = await world(h);
    const res = await h.app.request(`${w.base}/letter?stage=prelegal&language=en`, { headers: w.on });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    const text = pageText((await inspectPdf(await bytesOf(res))).pages.flat());
    expect(text).toContain('Barmajiyat Ltd.');
    expect(text).toContain('Notice before legal action');
    expect(text).toContain('Acme Digital Ltd.');
    expect(text).toContain('1,180.00');
    // Thirty days from 6 November 2026.
    expect(text).toContain('6 December 2026');
    expect((await h.app.request(`${w.base}/letter?stage=final&language=ar`, { headers: w.on })).status).toBe(200);
    expect(h.events.events.filter((e) => e.name === 'collection_letter_printed').map((e) => e.properties)).toEqual([
      { stage: 'prelegal', language: 'en' },
      { stage: 'final', language: 'ar' },
    ]);
    expect(await reasonOf(await h.app.request(`/v1/customers/${w.customerId}/collections/USD/letter?stage=final`, { headers: w.on }))).toEqual({ status: 409, reason: 'NOTHING_OVERDUE' });
    // A profile whose steps leave pre-legal out.
    expect((await h.app.request('/v1/collections/policy', json({ autoStart: false, stages: [{ key: 'friendly', offsetDays: 3, deadlineDays: null }, { key: 'final', offsetDays: 21, deadlineDays: 7 }], minDaysBetweenSteps: null }, { ...w.on, 'if-match': '1' }, 'PUT'))).status).toBe(200);
    expect(await reasonOf(await h.app.request(`${w.base}/letter?stage=prelegal`, { headers: w.on }))).toEqual({ status: 409, reason: 'STAGE_NOT_IN_POLICY' });
    const acc = await shared(h, w.owner, w.profileId);
    expect((await h.app.request(`${w.base}/letter?stage=final`, { headers: acc.on(w.profileId) })).status).toBe(403);
  });
});
