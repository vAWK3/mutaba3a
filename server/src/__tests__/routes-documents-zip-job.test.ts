import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { checkSignedPdf } from '../issuing/pdf/sign/verify.js';
import { needsBackgroundZip } from '../routes/documents-zip-job.js';
import { ADMIN, businessOf, idem, json, person, read, type Person } from './helpers/accountants.js';
import { downloadHarness, expenseOn, type DownloadHarness } from './helpers/period-downloads.js';

/** MUT-1640 (ADR-742), MUT-1194: a documents zip built by the background queue. Clock at T0 = 2026-11-06. */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const JOB = { 'x-job-token': 'job-token-job-token-job-token-1234' };
const PATH = '/v1/period-downloads/documents-job';
const PERIOD = { from: '2026-11', to: '2026-11', lang: 'en' };

function harness(overrides: Partial<AppDependencies> = {}): DownloadHarness {
  return { ...downloadHarness({ twoFactorIssuingGate: true, documentsZipJob: true, jobToken: JOB['x-job-token'], ...overrides }), twoStep: true as const } as DownloadHarness;
}

async function world(h: DownloadHarness) {
  const owner = await person(h, { displayName: 'Basel Sader' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const issue = async () => {
    const res = await h.app.request(
      '/v1/issued-documents',
      json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: customer.id, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] }, { ...on, ...idem() }),
    );
    expect(res.status).toBe(201);
    return read(res);
  };
  return { owner, profileId, on, issue };
}

const start = (h: DownloadHarness, p: Person, profileId: string, body: object = PERIOD) => h.app.request(PATH, json(body, p.on(profileId)));
const status = (h: DownloadHarness, p: Person, profileId: string) => h.app.request(`${PATH}?${new URLSearchParams(PERIOD)}`, { headers: p.on(profileId) });
const work = async (h: DownloadHarness) => read(await h.app.request('/jobs/v1/background/run', { method: 'POST', headers: JOB }));
const zipBehind = (h: DownloadHarness, url: string) => unzipSync(h.storage.contents.get(url.slice('memory://download/'.length).split('?')[0]!)!);

describe('MUT-1640: the documents zip in the background', () => {
  it('says preparing, builds the zip with a signed copy of each document, then hands out a link; staged copies are removed', async () => {
    const h = harness();
    const w = await world(h);
    await w.issue();
    await w.issue();
    await expenseOn(h, w.owner, w.profileId, { occurredOn: '2026-11-03' });
    expect((await status(h, w.owner, w.profileId)).status).toBe(404);
    expect(await read(await start(h, w.owner, w.profileId))).toEqual({ status: 'preparing' });
    expect(await read(await start(h, w.owner, w.profileId))).toEqual({ status: 'preparing' });
    expect(await work(h)).toMatchObject({ finished: 1, failed: 0 });
    const ready = await read(await status(h, w.owner, w.profileId));
    expect(ready).toMatchObject({ status: 'ready', progress: { done: 2, total: 2 } });
    expect(ready.file.filename).toMatch(/\.zip$/);
    const files = zipBehind(h, ready.file.url);
    expect(Object.keys(files).sort()).toEqual(['index.csv', 'issued/Tax-invoice-1.pdf', 'issued/Tax-invoice-2.pdf']);
    expect(checkSignedPdf(files['issued/Tax-invoice-1.pdf']!).problems).toEqual([]);
    expect([...h.storage.objects.keys()].filter((k) => k.includes('/copies/'))).toEqual([]);
    // Asked again soon after: the same zip, not a new job.
    expect((await read(await start(h, w.owner, w.profileId))).status).toBe('ready');
    expect((await work(h)).steps).toBe(0);
  }, 60_000);

  it('answers 404 once the file is gone, and builds a new one when asked', async () => {
    const h = harness();
    const w = await world(h);
    await w.issue();
    await start(h, w.owner, w.profileId);
    await work(h);
    const { file } = await read(await status(h, w.owner, w.profileId));
    await h.storage.remove(file.url.slice('memory://download/'.length).split('?')[0]);
    expect((await status(h, w.owner, w.profileId)).status).toBe(404);
    expect((await read(await start(h, w.owner, w.profileId))).status).toBe('preparing');
  }, 60_000);

  it('is the person’s own: another person gets nothing of this profile', async () => {
    const h = harness();
    const w = await world(h);
    await w.issue();
    await start(h, w.owner, w.profileId);
    await work(h);
    const other = await person(h, { displayName: 'Other' });
    expect((await status(h, other, w.profileId)).status).toBe(404);
  }, 60_000);

  it('a storage failure is retried, not handed out', async () => {
    const h = harness();
    const w = await world(h);
    await w.issue();
    await start(h, w.owner, w.profileId);
    h.storage.writeStream = async () => {
      throw new Error('bucket down');
    };
    expect(await work(h)).toMatchObject({ retried: 1, finished: 0 });
    expect((await read(await status(h, w.owner, w.profileId))).status).toBe('preparing');
  }, 60_000);

  it('off: both routes are 404', async () => {
    const h = harness({ documentsZipJob: false });
    const w = await world(h);
    expect((await start(h, w.owner, w.profileId)).status).toBe(404);
    expect((await status(h, w.owner, w.profileId)).status).toBe(404);
  });

  it('tells a large period apart from one that streams in time', () => {
    expect(needsBackgroundZip({ issued: 400, receiptBytes: 0 })).toBe(false);
    expect(needsBackgroundZip({ issued: 401, receiptBytes: 0 })).toBe(true);
    expect(needsBackgroundZip({ issued: 200, receiptBytes: 300 * 1024 * 1024 })).toBe(true);
    expect(needsBackgroundZip({ issued: 1, receiptBytes: 0 }, 1)).toBe(true);
    expect(needsBackgroundZip({ issued: 0, receiptBytes: 0 }, 1)).toBe(false);
  });

  it('DOCUMENTS_ZIP_DIRECT_MAX_SECONDS = 1: a one-document period asks for the job (MUT-2434)', async () => {
    const small = harness({ documentsZipDirectMaxSeconds: 1 });
    const w = await world(small);
    await w.issue();
    const ask = async (h: DownloadHarness) => read(await h.app.request(`/v1/period-downloads/ticket?${new URLSearchParams({ type: 'documents', ...PERIOD })}`, { headers: w.on }));
    expect(await ask(small)).toMatchObject({ background: true });
  });
});
