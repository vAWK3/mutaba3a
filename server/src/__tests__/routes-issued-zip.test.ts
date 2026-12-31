import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { checkSignedPdf } from '../issuing/pdf/sign/verify.js';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { ADMIN, businessOf, idem, json, person, read, type Person } from './helpers/accountants.js';
import { downloadHarness, streamRequest, zipOf, type DownloadHarness } from './helpers/period-downloads.js';

/**
 * MUT-1170: the documents zip (`type=documents`): `receipts/` exactly as the receipts zip, `issued/` with every issued
 * document dated in the months (the signed original as kept, else a signed copy made for the zip, ADR-277's archive
 * rule) and one index.csv with Kind, Status and Original-or-copy columns. Clock at T0 = 2026-11-06, so the period is
 * November 2026 (the current month).
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

function harness(overrides: Partial<AppDependencies> = {}): DownloadHarness {
  // MUT-710: issuing needs a session past the second step; `twoStep` makes person() sign in with it.
  return { ...downloadHarness({ twoFactorIssuingGate: true, ...overrides }), twoStep: true as const } as DownloadHarness;
}

interface Issuing {
  owner: Person;
  profileId: string;
  on: Record<string, string>;
  customerId: string;
}

async function issuingProfile(h: DownloadHarness): Promise<Issuing> {
  const owner = await person(h, { displayName: 'Basel Sader' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  return { owner, profileId, on, customerId: customer.id as string };
}

async function issue(h: DownloadHarness, w: Issuing, body: Record<string, unknown> = {}) {
  const res = await h.app.request(
    '/v1/issued-documents',
    json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: w.customerId, lines: [{ description: 'פיתוח Flutter', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }], ...body }, { ...w.on, ...idem() }),
  );
  if (res.status !== 201) throw new Error(`issue failed: ${res.status} ${await res.text()}`);
  return read(res);
}

/** POST …/pdf: produces the original (kept, signed) the first time. */
async function produce(h: DownloadHarness, w: Issuing, id: string): Promise<Uint8Array> {
  const res = await h.app.request(`/v1/issued-documents/${id}/pdf`, json({ channel: 'DOWNLOAD' }, { ...w.on, ...idem() }));
  expect(res.status).toBe(200);
  return new Uint8Array(await res.arrayBuffer());
}

const textOf = async (bytes: Uint8Array) => pageText((await inspectPdf(bytes)).pages[0]!).replace(/\s+/g, '');
const mint = (h: DownloadHarness, w: Issuing, body: Record<string, unknown>) => h.app.request('/v1/issued-documents/zip-ticket', json(body, w.on));
async function zip(h: DownloadHarness, w: Issuing, body: Record<string, unknown>) {
  const res = await mint(h, w, body);
  expect(res.status).toBe(200);
  const { ticket } = await read(res);
  return zipOf(await streamRequest(h, { ticket }));
}

describe('MUT-1636: a zip of chosen issued documents', () => {
  // MUT-2800: every file is a recorded copy, the first of each its original, and the name says which it is.
  it('holds each document at the top: the kept original to whoever never had it, the original first where none was made', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    const first = await issue(h, w);
    const second = await issue(h, w);
    const receipt = await issue(h, w, { docType: 'RECEIPT', documentDate: '2026-11-06', payment: { method: 'CASH', receivedOn: '2026-11-06' } });
    const original = await produce(h, w, first.id);
    const files = await zip(h, w, { ids: [first.id, second.id, receipt.id], locale: 'en' });
    expect(Object.keys(files).sort()).toEqual(['Receipt 1 - Original.pdf', 'Tax invoice 1 - Copy.pdf', 'Tax invoice 2 - Original.pdf']);
    // Never a second original of the first.
    expect(Buffer.compare(Buffer.from(files['Tax invoice 1 - Copy.pdf']!), Buffer.from(original))).not.toBe(0);
    expect(await textOf(files['Tax invoice 1 - Copy.pdf']!)).toContain('העתק');
    expect(checkSignedPdf(files['Tax invoice 2 - Original.pdf']!).problems).toEqual([]);
    expect(await textOf(files['Tax invoice 2 - Original.pdf']!)).toContain('מקור');
    expect(await h.store.issuing.getOriginalPdf(w.profileId, second.id)).not.toBeNull();
    expect(await textOf(await produce(h, w, second.id))).toContain('העתק');
  });

  it('names the files in the chosen language, and by the list\'s filter', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    await issue(h, w);
    expect(Object.keys(await zip(h, w, { filter: { state: 'unpaid' }, locale: 'ar' }))).toEqual(['فاتورة ضريبية 1 - أصل.pdf']);
  }, 30_000);

  it('refuses an unknown id (404), nothing matching, more than 200 ids (422) and a filter over 200 (422 TOO_MANY with the count)', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    await issue(h, w);
    expect((await mint(h, w, { ids: ['3f2b8a52-6d0e-4c3a-9a55-0d6f3c1b2a11'] })).status).toBe(404);
    expect((await mint(h, w, { filter: { state: 'paid' } })).status).toBe(422);
    expect((await mint(h, w, { ids: Array.from({ length: 201 }, () => randomUUID()) })).status).toBe(422);
    expect((await mint(h, w, { ids: [randomUUID()], filter: {} })).status).toBe(422);
  });

  it('a filter over 200 documents is 422 TOO_MANY {count, max: 200}', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    for (let i = 0; i < 201; i += 1) await issue(h, w, { documentDate: '2026-11-05' });
    const res = await mint(h, w, { filter: {} });
    expect(res.status).toBe(422);
    expect((await read(res)).error).toMatchObject({ code: 'TOO_MANY', details: { count: 201, max: 200 } });
  }, 120_000);
});
