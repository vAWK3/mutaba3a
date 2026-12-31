import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { checkSignedPdf } from '../issuing/pdf/sign/verify.js';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { ADMIN, businessOf, idem, json, person, read, type Person } from './helpers/accountants.js';
import { downloadHarness, streamRequest, zipOf, type DownloadHarness } from './helpers/period-downloads.js';

/** MUT-2799 (allocation numbers added after issuing) and MUT-2800 (original, copy, certified copy). Israel, T0 = 2026-11-06. */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

const harness = (overrides: Partial<AppDependencies> = {}): DownloadHarness => ({ ...downloadHarness({ twoFactorIssuingGate: true, ...overrides }), twoStep: true as const }) as DownloadHarness;

interface World {
  owner: Person;
  profileId: string;
  on: Record<string, string>;
  customerId: string;
}

async function world(h: DownloadHarness, name = 'Barmajiyat'): Promise<World> {
  const owner = await person(h, { displayName: 'Basel Sader' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, name);
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Levant Design Ltd.', kind: 'BUSINESS' }, { ...on, ...idem() })));
  return { owner, profileId, on, customerId: customer.id as string };
}

/** Under the threshold unless a price is given. */
async function issue(h: DownloadHarness, w: World, price = '1000.00') {
  const res = await h.app.request(
    '/v1/issued-documents',
    json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: w.customerId, lines: [{ description: 'פיתוח', kind: 'SERVICE', quantity: '1', unitPrice: price }] }, { ...w.on, ...idem() }),
  );
  if (res.status !== 201) throw new Error(`issue failed: ${res.status} ${await res.text()}`);
  return read(res);
}

/** A business client with no number on record: MTB3A could ask for none, so the invoice issued without one. */
const issueWithoutNumber = (h: DownloadHarness, w: World) => issue(h, w, '6000.00');

const produce = (h: DownloadHarness, w: World, id: string, body: Record<string, unknown> = {}, key = idem()) =>
  h.app.request(`/v1/issued-documents/${id}/pdf`, json({ channel: 'DOWNLOAD', ...body }, { ...w.on, ...key }));
const bytesOf = async (res: Response) => {
  expect(res.status).toBe(200);
  return new Uint8Array(await res.arrayBuffer());
};
const textOf = async (bytes: Uint8Array) => pageText((await inspectPdf(bytes)).pages[0]!).replace(/\s+/g, '');
const check = async (h: DownloadHarness, w: World, ids: string[]) => read(await h.app.request('/v1/issued-documents/download-check', json({ ids }, w.on)));
const ticket = async (h: DownloadHarness, w: World, body: Record<string, unknown>) => (await read(await h.app.request('/v1/issued-documents/zip-ticket', json(body, w.on)))).ticket as string;
const zip = async (h: DownloadHarness, w: World, body: Record<string, unknown>) => zipOf(await streamRequest(h, { ticket: await ticket(h, w, body) }));
const events = async (h: DownloadHarness, w: World, id: string) => (await read(await h.app.request(`/v1/issued-documents/${id}/events`, { headers: w.on }))).items.filter((e: { kind: string }) => e.kind === 'DOWNLOADED');

describe('MUT-2800: original, copy and certified copy', () => {
  it('gives the original first whatever is asked, then the choice, and records each', async () => {
    const h = harness();
    const w = await world(h);
    const doc = await issue(h, w);
    expect((await check(h, w, [doc.id])).copies).toEqual({ original: 1, given: 0, givenAt: null, choices: [] });
    const first = await produce(h, w, doc.id, { mark: 'CERTIFIED_COPY' });
    expect(first.headers.get('x-document-mark')).toBe('ORIGINAL');
    const original = await bytesOf(first);
    expect((await check(h, w, [doc.id])).copies).toMatchObject({ original: 0, given: 1, choices: ['COPY', 'CERTIFIED_COPY'], givenAt: expect.any(String) });
    const certified = await produce(h, w, doc.id, { mark: 'CERTIFIED_COPY' });
    expect(certified.headers.get('x-document-mark')).toBe('CERTIFIED_COPY');
    const certifiedBytes = await bytesOf(certified);
    expect(checkSignedPdf(certifiedBytes).problems).toEqual([]);
    expect(await textOf(certifiedBytes)).toContain('נאמן');
    const copy = await produce(h, w, doc.id);
    expect(copy.headers.get('x-document-mark')).toBe('COPY');
    expect(Buffer.compare(Buffer.from(await bytesOf(copy)), Buffer.from(original))).not.toBe(0);
    expect((await events(h, w, doc.id)).map((e: { copyMark: string; certifiedCopy: boolean }) => [e.copyMark, e.certifiedCopy])).toEqual([['ORIGINAL', false], ['COPY', true], ['COPY', false]]);
  });

  it('two first downloads at once make one original; a retry of the same key gets the same file', async () => {
    const h = harness();
    const w = await world(h);
    const doc = await issue(h, w);
    const key = idem();
    const both = await Promise.all([produce(h, w, doc.id, {}, key), produce(h, w, doc.id)]);
    expect(both.map((r) => r.headers.get('x-document-mark')).sort()).toEqual(['COPY', 'ORIGINAL']);
    const mine = await bytesOf(both[0]!);
    if (both[0]!.headers.get('x-document-mark') === 'ORIGINAL') expect(Buffer.compare(Buffer.from(await bytesOf(await produce(h, w, doc.id, {}, key))), Buffer.from(mine))).toBe(0);
  });

  it('the zip: originals never given go out as originals, the rest as the chosen copy, named for what they are', async () => {
    const h = harness();
    const w = await world(h);
    const given = await issue(h, w);
    const fresh = await issue(h, w);
    const original = await bytesOf(await produce(h, w, given.id));
    const files = await zip(h, w, { ids: [given.id, fresh.id], locale: 'en', mark: 'CERTIFIED_COPY' });
    expect(Object.keys(files).sort()).toEqual(['Tax invoice 1 - Certified copy.pdf', 'Tax invoice 2 - Original.pdf']);
    expect(Buffer.compare(Buffer.from(files['Tax invoice 1 - Certified copy.pdf']!), Buffer.from(original))).not.toBe(0);
    // Never a second original.
    const again = await zip(h, w, { ids: [given.id, fresh.id], locale: 'en' });
    expect(Object.keys(again).sort()).toEqual(['Tax invoice 1 - Copy.pdf', 'Tax invoice 2 - Copy.pdf']);
  }, 30_000);

  it('a zip that breaks off owes its originals again: the same file goes out once more, to one download', async () => {
    const h = harness();
    const w = await world(h);
    const doc = await issue(h, w);
    await issue(h, w);
    const ids = (await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items.map((d: { id: string }) => d.id);
    const res = await streamRequest(h, { ticket: await ticket(h, w, { ids, locale: 'en' }) });
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    await new Promise((r) => setTimeout(r, 50));
    const taken = (await h.store.issuing.originalsOf(w.profileId, ids)) as Map<string, { undelivered: boolean }>;
    expect([...taken.values()].length).toBeGreaterThan(0);
    expect([...taken.values()].every((o) => o.undelivered)).toBe(true);
    const owed = [...taken.keys()][0]!;
    const kept = (await h.store.issuing.getOriginalPdf(w.profileId, owed))!.bytes;
    const both = await Promise.all([produce(h, w, owed), produce(h, w, owed)]);
    expect(both.map((r) => r.headers.get('x-document-mark')).sort()).toEqual(['COPY', 'ORIGINAL']);
    const winner = both.find((r) => r.headers.get('x-document-mark') === 'ORIGINAL')!;
    expect(Buffer.compare(Buffer.from(await bytesOf(winner)), Buffer.from(kept))).toBe(0);
    expect(doc.id).toBeTruthy();
  }, 30_000);
});

describe('MUT-2799: allocation numbers added after issuing', () => {
  it('lists only what needs one, records it once on the record, and leaves the signed file as it was', async () => {
    const h = harness();
    const w = await world(h);
    const small = await issue(h, w);
    const doc = await issueWithoutNumber(h, w);
    const original = await bytesOf(await produce(h, w, doc.id));
    const list = await read(await h.app.request('/v1/issued-documents/without-allocation', { headers: w.on }));
    expect(list).toMatchObject({ available: true, total: 1, items: [{ id: doc.id, customerName: 'Levant Design Ltd.', customerTaxId: null, net: '6000.00', vat: '1080.00' }] });
    expect((await check(h, w, [small.id])).allocation).toMatchObject({ items: [], total: 1 });
    const record = (body: Record<string, unknown>, id = doc.id) => h.app.request(`/v1/issued-documents/${id}/allocation-number`, json(body, w.on));
    expect((await record({ allocationNumber: '12345' })).status).toBe(422);
    expect((await record({ allocationNumber: '123456789' }, small.id)).status).toBe(422);
    const done = await record({ allocationNumber: '123456789', customerTaxId: '516123452' });
    expect(done.status).toBe(200);
    expect(await read(done)).toEqual({ allocationNumber: '123456789', remaining: 0 });
    expect((await record({ allocationNumber: '123456789' })).status).toBe(200);
    expect((await record({ allocationNumber: '987654321' })).status).toBe(409);
    expect(await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }))).toMatchObject({ allocationNumber: null, addedAllocationNumber: '123456789' });
    expect((await read(await h.app.request(`/v1/customers/${w.customerId}`, { headers: w.on }))).taxId).toBe('516123452');
    expect(Buffer.compare(Buffer.from((await h.store.issuing.getOriginalPdf(w.profileId, doc.id))!.bytes), Buffer.from(original))).toBe(0);
  });

  it('never reaches another business', async () => {
    const h = harness();
    const w = await world(h);
    const doc = await issueWithoutNumber(h, w);
    const other = await world(h, 'Other');
    expect((await h.app.request('/v1/issued-documents/download-check', json({ ids: [doc.id] }, other.on))).status).toBe(404);
    expect((await h.app.request(`/v1/issued-documents/${doc.id}/allocation-number`, json({ allocationNumber: '123456789' }, other.on))).status).toBe(404);
    expect((await produce(h, other, doc.id)).status).toBe(404);
    expect((await read(await h.app.request('/v1/issued-documents/without-allocation', { headers: other.on }))).total).toBe(0);
  });
});
