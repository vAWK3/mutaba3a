import { describe, expect, it, vi } from 'vitest';
import type { AppDependencies } from '../app.js';
import { periodDownloadStoreGuard } from '../auth/store-guard.js';
import { devDocumentSigner, type DocumentSigner } from '../issuing/pdf/sign/index.js';
import { checkSignedPdf } from '../issuing/pdf/sign/verify.js';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { ADMIN, businessOf, idem, json, person, read, shared, type Person } from './helpers/accountants.js';
import { downloadHarness, expenseOn, indexOf, linkMint, mintOk, mintRequest, receiptOn, streamRequest, zipOf, type DownloadHarness, type MintQuery } from './helpers/period-downloads.js';
import { linkOn, viewerOf } from './helpers/share-links.js';

/**
 * MUT-1170: the documents zip (`type=documents`): `receipts/` exactly as the receipts zip, `issued/` with every issued
 * document dated in the months (the signed original as kept, else a signed copy made for the zip, ADR-277's archive
 * rule) and one index.csv with Kind, Status and Original-or-copy columns. Clock at T0 = 2026-11-06, so the period is
 * November 2026 (the current month).
 */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const NOV: MintQuery = { type: 'documents', from: '2026-11', to: '2026-11' };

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

async function documents(h: DownloadHarness, p: Person, profileId: string, q: MintQuery = NOV) {
  const { ticket } = await mintOk(h, p, profileId, q);
  return zipOf(await streamRequest(h, { ticket }));
}

const textOf = async (bytes: Uint8Array) => pageText((await inspectPdf(bytes)).pages[0]!).replace(/\s+/g, '');

describe('MUT-1170: the documents zip', () => {
  it('holds receipts/ as the receipts zip does, issued/ with each document, and one index with Kind, Status and Original or copy (AC2)', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    const a = await expenseOn(h, w.owner, w.profileId, { occurredOn: '2026-11-03', title: 'A', vendor: 'Print shop' });
    await receiptOn(h, w.owner, w.profileId, a.id, PNG);
    // Outside the months (issued first: a type's dates never go back): never in the zip.
    await issue(h, w, { documentDate: '2026-10-30' });
    const invoice = await issue(h, w);
    const original = await produce(h, w, invoice.id);
    const receipt = await issue(h, w, { docType: 'RECEIPT', documentDate: '2026-11-06', payment: { method: 'CASH', receivedOn: '2026-11-06' } });
    const request = await issue(h, w, { docType: 'PAYMENT_REQUEST', dueDate: '2026-12-05' });
    expect((await h.app.request(`/v1/issued-documents/${request.id}/cancel`, json({ reason: 'sent twice' }, { ...w.on, ...idem() }))).status).toBe(200);

    const receiptsOnly = await documents(h, w.owner, w.profileId, { ...NOV, type: 'receipts' });
    const files = await documents(h, w.owner, w.profileId);
    expect(Object.keys(files).sort()).toEqual(['index.csv', 'issued/Transaction-invoice-PR-0001.pdf', 'issued/Receipt-1.pdf', 'issued/Tax-invoice-2.pdf', 'receipts/E0001-1.png'].sort());
    expect(files['receipts/E0001-1.png']).toEqual(receiptsOnly['receipts/E0001-1.png']);
    // The kept original, byte for byte: never rendered again.
    expect(Buffer.compare(Buffer.from(files['issued/Tax-invoice-2.pdf']!), Buffer.from(original))).toBe(0);
    // A document never produced goes in as a signed copy (העתק).
    const copy = files['issued/Receipt-1.pdf']!;
    expect(checkSignedPdf(copy).problems).toEqual([]);
    expect(await textOf(copy)).toContain('העתק');
    expect(await textOf(copy)).not.toContain('מקור');
    // Nothing was counted or kept by the download: the receipt's first produced copy is still its original.
    expect(await h.store.issuing.getOriginalPdf(w.profileId, receipt.id)).toBeNull();
    expect(await textOf(await produce(h, w, receipt.id))).toContain('מקור');

    const index = indexOf(files);
    expect(index[0]).toEqual(['Kind', 'File', 'Ref', 'Date', 'Supplier or client', 'Currency', 'Amount', 'Status', 'Original or copy', 'Customer order no.', 'Row id']);
    expect(index.slice(1).map((l) => [l[0], l[1], l[3], l[7], l[8], l[10]])).toEqual([
      ['receipt', 'receipts/E0001-1.png', '2026-11-03', 'ok', '', a.id],
      ['issued', 'issued/Transaction-invoice-PR-0001.pdf', '2026-11-05', 'ok', 'copy', request.id],
      ['issued', 'issued/Tax-invoice-2.pdf', '2026-11-05', 'ok', 'original', invoice.id],
      ['issued', 'issued/Receipt-1.pdf', '2026-11-06', 'ok', 'copy', receipt.id],
    ]);
    expect(index[2]!.slice(2, 7)).toEqual(['Transaction invoice PR-0001', '2026-11-05', 'Acme Digital Ltd.', 'ILS', '1180.00']);
  });

  it('names the issued files and the index in the download’s language', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    await issue(h, w);
    const files = await documents(h, w.owner, w.profileId, { ...NOV, lang: 'ar' });
    expect(Object.keys(files).sort()).toEqual(['index.csv', 'issued/فاتورة-ضريبية-1.pdf']);
    expect(indexOf(files)[0]![0]).toBe('النوع');
  });

  it('a mixed period: kept originals as is, the rest as fresh signed copies, each marked (dispatcher, ADR-277)', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    const first = await issue(h, w);
    const second = await issue(h, w);
    const third = await issue(h, w);
    const kept1 = await produce(h, w, first.id);
    const kept3 = await produce(h, w, third.id);
    const files = await documents(h, w.owner, w.profileId);
    expect(Buffer.compare(Buffer.from(files['issued/Tax-invoice-1.pdf']!), Buffer.from(kept1))).toBe(0);
    expect(Buffer.compare(Buffer.from(files['issued/Tax-invoice-3.pdf']!), Buffer.from(kept3))).toBe(0);
    expect(checkSignedPdf(files['issued/Tax-invoice-2.pdf']!).intact).toBe(true);
    expect(await textOf(files['issued/Tax-invoice-2.pdf']!)).toContain('העתק');
    expect(indexOf(files).slice(1).map((l) => [l[1], l[8]])).toEqual([
      ['issued/Tax-invoice-1.pdf', 'original'],
      ['issued/Tax-invoice-2.pdf', 'copy'],
      ['issued/Tax-invoice-3.pdf', 'original'],
    ]);
    expect(second.id).toBeTruthy();
  });

  it('a copy that can’t be signed is listed missing; one signing failure stops further tries; kept originals still go; one error logged (AC3)', async () => {
    const dev = devDocumentSigner();
    let up = true;
    let attempts = 0;
    const flaky: DocumentSigner = {
      kind: 'dev',
      sign: (pdf, details) => {
        if (up) return dev.sign(pdf, details);
        attempts += 1;
        return Promise.reject(new Error('KMS unavailable'));
      },
    };
    const h = harness({ documentSigner: flaky });
    const w = await issuingProfile(h);
    const first = await issue(h, w);
    await issue(h, w);
    await issue(h, w);
    const kept = await produce(h, w, first.id);
    up = false;
    const errors = vi.spyOn(h.logger, 'error');
    const files = await documents(h, w.owner, w.profileId);
    expect(Object.keys(files).sort()).toEqual(['index.csv', 'issued/Tax-invoice-1.pdf']);
    expect(Buffer.compare(Buffer.from(files['issued/Tax-invoice-1.pdf']!), Buffer.from(kept))).toBe(0);
    expect(indexOf(files).slice(1).map((l) => [l[1], l[7], l[8]])).toEqual([
      ['issued/Tax-invoice-1.pdf', 'ok', 'original'],
      ['issued/Tax-invoice-2.pdf', 'missing', ''],
      ['issued/Tax-invoice-3.pdf', 'missing', ''],
    ]);
    expect(attempts).toBe(1);
    const zipErrors = errors.mock.calls.filter((call) => call[1] === 'period download: files missing from the documents zip');
    expect(zipErrors).toHaveLength(1);
    expect(zipErrors[0]![0]).toMatchObject({ missing: 0, missingIssued: 2 });
  });

  it('the estimate counts issued documents; over the cap the documents zip is refused, the receipts zip still mints (AC4)', async () => {
    const h = harness({ periodPackLimits: { maxRows: 20_000, maxReceiptBytes: 1_000_000, maxIssuedDocuments: 1 } });
    const w = await issuingProfile(h);
    await issue(h, w);
    expect((await mintOk(h, w.owner, w.profileId, NOV)).estimate).toEqual({ expenses: 0, income: 0, receipts: 0, receiptBytes: 0, issued: 1 });
    await issue(h, w);
    const refused = await mintRequest(h, w.owner, w.profileId, NOV);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toEqual({ reason: 'PERIOD_TOO_LARGE', type: 'documents', limit: 1, estimate: 2 });
    const receipts = await mintOk(h, w.owner, w.profileId, { ...NOV, type: 'receipts' });
    expect(receipts.estimate.issued).toBe(2);
  });

  it('a profile without invoicing: no issued/ and issued 0 (AC6)', async () => {
    const h = harness();
    const p = await person(h);
    const a = await expenseOn(h, p, p.personalId, { occurredOn: '2026-11-02', title: 'A' });
    await receiptOn(h, p, p.personalId, a.id, PNG);
    const minted = await mintOk(h, p, p.personalId, NOV);
    expect(minted).toMatchObject({ type: 'documents', filename: 'mutaba3a-Personal-2026-11-documents.zip', estimate: { issued: 0, receipts: 1 } });
    const files = zipOf(await streamRequest(h, { ticket: minted.ticket }));
    expect(Object.keys(await files).sort()).toEqual(['index.csv', 'receipts/E0001-1.png']);
  });

  it('invoicing switched off after the mint: the stream leaves issued/ out', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    await issue(h, w);
    const { ticket } = await mintOk(h, w.owner, w.profileId, NOV);
    expect((await h.app.request(`/admin/v1/users/${w.owner.userId}/features/invoicing`, { method: 'DELETE', headers: ADMIN })).status).toBeLessThan(300);
    const files = await zipOf(await streamRequest(h, { ticket }));
    expect(Object.keys(files)).toEqual(['index.csv']);
  });

  it('an accountant on the profile gets issued/ too; type=receipts is unchanged (AC5)', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    await issue(h, w);
    const acc = await shared(h, w.owner, w.profileId);
    const files = await documents(h, acc, w.profileId);
    expect(Object.keys(files).sort()).toEqual(['index.csv', 'issued/Tax-invoice-1.pdf']);
    const receipts = await documents(h, acc, w.profileId, { ...NOV, type: 'receipts' });
    expect(Object.keys(receipts)).toEqual(['index.csv']);
    expect(indexOf(receipts)[0]).toEqual(['File', 'Ref', 'Date', 'Supplier', 'Currency', 'Amount', 'Status', 'Row id']);
  });

  it('a share link can’t mint a documents ticket (its visitor doesn’t see issued documents)', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    const link = await linkOn(h, w.owner, w.profileId);
    const viewer = await viewerOf(h, link.token);
    expect((await linkMint(h, { viewerToken: viewer, type: 'documents' })).status).toBe(422);
    expect((await linkMint(h, { viewerToken: viewer, type: 'receipts' })).status).toBe(200);
  });

  it('audited as period.downloaded with type documents and both file counts (AC7); the stream only reads', async () => {
    const h = harness();
    const w = await issuingProfile(h);
    const a = await expenseOn(h, w.owner, w.profileId, { occurredOn: '2026-11-03', title: 'A' });
    await receiptOn(h, w.owner, w.profileId, a.id, PNG);
    await issue(h, w);
    await documents(h, w.owner, w.profileId);
    const rows = (await h.store.audit.listByOrganization(w.profileId, 100)).filter((e) => e.action === 'period.downloaded');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorType: 'USER', actorId: w.owner.userId, metadata: { type: 'documents', kind: 'member', receiptFiles: 1, issuedFiles: 1 } });
    for (const kind of ['member', 'accountant'] as const) {
      const guard = periodDownloadStoreGuard(kind);
      for (const method of ['inRange', 'getOriginalPdf', 'getById', 'paymentRequestFacts', 'getLogo', 'countInRange']) expect(() => guard.assertCanCall('issuing', method)).not.toThrow();
      expect(() => guard.assertCanCall('issuing', 'keepOriginalPdf')).toThrow(expect.objectContaining({ code: 'READ_ONLY_PROFILE' }));
      expect(() => guard.assertCanCall('issuing', 'recordCopy')).toThrow(expect.objectContaining({ code: 'READ_ONLY_PROFILE' }));
    }
  });
});
