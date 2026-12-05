import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../../attachments/storage.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { receipt } from '../extract/__tests__/fixtures.js';
import { layoutHashOfHtml, layoutHashOfPdfText, senderDomainOf } from '../fingerprint.js';
import type { OcrClient, OcrResult } from '../ocr-client.js';
import type { ReadDispatcher } from '../reading/dispatcher.js';
import { createReceiptReader } from '../reading/reader.js';

/** MUT-1078: sender and layout fingerprints prefill the next receipt from the same shop. Synthetic receipts only. */
const ORG = '00000000-0000-4000-8000-0000000000c1';
const OTHER_ORG = '00000000-0000-4000-8000-0000000000c2';
const USER = '00000000-0000-4000-8000-0000000000d1';
const AT = new Date('2026-12-03T09:00:00Z');

const HEADER = ['Corner Hardware Ltd', 'Tax invoice', 'Customer copy', 'Branch Haifa', 'Cashier desk', 'Thank you for visiting'];
const lines = (...extra: string[]) => receipt([...HEADER, ...extra]);
const CHANGED = receipt(['Quick Print', 'Receipt', 'Thank you for shopping', 'Order summary below', 'Total 20.00']);

class QueueOcr implements OcrClient {
  readonly queue: OcrResult['lines'][] = [];
  async read(): Promise<OcrResult> {
    return { engine: 'rapid-tess', lines: this.queue.shift() ?? [], pages: 1 };
  }
}
const noDispatch: ReadDispatcher = { enqueue: async () => {} };

function harness() {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const ocr = new QueueOcr();
  const reader = createReceiptReader({ store, storage, ocr, dispatcher: noDispatch, logger: pino({ level: 'silent' }), now: () => AT });
  async function upload(read: OcrResult['lines'], org = ORG) {
    const created = await store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-12-03', uploadedByUserId: USER, requestId: null }, AT);
    storage.put(created.storageKey, { sizeBytes: 4, contentType: 'image/jpeg' }, new Uint8Array([1, 2, 3, 4]));
    await store.expenseReceipts.complete(org, created.id, AT, 'PENDING');
    ocr.queue.push(read);
    return created.id;
  }
  const get = async (id: string, org = ORG) => (await store.expenseReceipts.getById(org, id))!;
  /** What approval leaves on a receipt: the approved fields (deleted = a person removed it afterwards). */
  const approve = (id: string, fields: { vendor: string | null; currency: string; categoryId: string | null }, deleted = false) => {
    const r = (store as unknown as { expReceipts: Map<string, Record<string, unknown>> }).expReceipts.get(id)!;
    r.approved = { occurredOn: '2026-12-01', amountMinor: '1000', ...fields };
    r.approvedAt = AT;
    if (deleted) r.deletedAt = AT;
  };
  return { reader, upload, get, approve };
}

const APPROVED = { vendor: 'Corner Hardware', currency: 'ILS', categoryId: '00000000-0000-4000-8000-0000000000e1' };

describe('fingerprints (MUT-1078)', () => {
  it('the second receipt of the same layout arrives with vendor, category and currency filled, from the fingerprint', async () => {
    const h = harness();
    const first = await h.upload(lines('Hammer 10.00', 'Total 10.00'));
    await h.reader.readOne(first);
    h.approve(first, APPROVED);
    const second = await h.upload(lines('Nails 22.00', 'Total 22.00'));
    await h.reader.readOne(second);
    const s = (await h.get(second)).suggested;
    // The reader found its own vendor name on the page: the fingerprint's is not laid over it.
    expect(s?.vendorName?.value).toBe('Corner Hardware Ltd');
    expect(s?.vendorName?.source).not.toBe('fingerprint');
    expect(s?.currency).toEqual({ value: 'ILS', source: 'fingerprint', confidence: 1 });
    expect(s?.categoryId).toEqual({ value: APPROVED.categoryId, source: 'fingerprint', confidence: 1 });
  });

  it('never overwrites a field the reader filled', async () => {
    const h = harness();
    const first = await h.upload(lines('Hammer 10.00', 'Total 10.00'));
    await h.reader.readOne(first);
    h.approve(first, { ...APPROVED, currency: 'USD' });
    const second = await h.upload(lines('Nails USD 22.00', 'Total USD 22.00'));
    await h.reader.readOne(second);
    const s = (await h.get(second)).suggested;
    expect(s?.currency?.value).toBe('USD');
    expect(s?.currency?.source).not.toBe('fingerprint');
  });

  it('does not fill for a changed layout', async () => {
    const h = harness();
    const first = await h.upload(lines('Hammer 10.00', 'Total 10.00'));
    await h.reader.readOne(first);
    h.approve(first, APPROVED);
    const other = await h.upload(CHANGED);
    await h.reader.readOne(other);
    const s = (await h.get(other)).suggested;
    expect(s?.vendorName?.source).not.toBe('fingerprint');
    expect(s?.categoryId).toBeUndefined();
  });

  it('shares nothing across profiles', async () => {
    const h = harness();
    const first = await h.upload(lines('Hammer 10.00', 'Total 10.00'));
    await h.reader.readOne(first);
    h.approve(first, APPROVED);
    const other = await h.upload(lines('Nails 22.00', 'Total 22.00'), OTHER_ORG);
    await h.reader.readOne(other);
    const s = (await h.get(other, OTHER_ORG)).suggested;
    expect(s?.categoryId).toBeUndefined();
    expect(s?.vendorName?.source).not.toBe('fingerprint');
  });

  it('records nothing from a receipt that was never approved, or was deleted after approval', async () => {
    const h = harness();
    const first = await h.upload(lines('Hammer 10.00', 'Total 10.00'));
    await h.reader.readOne(first);
    const second = await h.upload(lines('Nails 22.00', 'Total 22.00'));
    await h.reader.readOne(second);
    expect((await h.get(second)).suggested?.categoryId).toBeUndefined();
    h.approve(first, APPROVED, true);
    const third = await h.upload(lines('Screws 5.00', 'Total 5.00'));
    await h.reader.readOne(third);
    expect((await h.get(third)).suggested?.categoryId).toBeUndefined();
  });
});

describe('layout hashes (MUT-1078)', () => {
  it('an HTML body hashes its tag skeleton: text and digits do not matter, structure does', () => {
    const a = layoutHashOfHtml('<html><body><table><tr><td>Order 123</td></tr><tr><td>Total 5</td></tr></table></body></html>');
    const b = layoutHashOfHtml('<html><body><table><tr><td>Order 999</td></tr><tr><td>Total 77</td></tr><tr><td>x</td></tr></table></body></html>');
    const c = layoutHashOfHtml('<html><body><div><p>Order 123</p><p>Total 5</p></div></body></html>');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('a PDF text hashes its first lines with digits removed; too little text has none', () => {
    expect(layoutHashOfPdfText('Shop\nInvoice 1\nBranch A 2\nTotal 5')).toBe(layoutHashOfPdfText('Shop\nInvoice 77\nBranch A 9\nTotal 123'));
    expect(layoutHashOfPdfText('Shop\nInvoice 1')).toBeNull();
  });

  it('the sender domain is the registrable one', () => {
    expect(senderDomainOf('Orders <orders@mail.shein.com>')).toBe('shein.com');
    expect(senderDomainOf('a@amazon.co.uk')).toBe('amazon.co.uk');
    expect(senderDomainOf('no address')).toBeNull();
  });
});

describe('applyFingerprint (MUT-1078)', () => {
  it('fills an empty vendor with source fingerprint, and leaves a vendor known by registration number its own category memory', async () => {
    const { applyFingerprint } = await import('../fingerprint.js');
    const store = new MemoryLedgerStore();
    const stored = { id: 'r2', organizationId: ORG, fingerprintDomain: 'shein.com', suggested: null } as never;
    const first = { id: 'r1', organizationId: ORG, approved: { occurredOn: '2026-12-01', amountMinor: '1', ...APPROVED }, approvedAt: AT, fingerprintDomain: 'shein.com', layoutHash: 'h'.repeat(64) };
    (store as unknown as { expReceipts: Map<string, unknown> }).expReceipts.set('r1', first);
    const out = await applyFingerprint(store, stored, { readerVersion: 'v' }, 'h'.repeat(64));
    expect(out.vendorName).toEqual({ value: 'Corner Hardware', source: 'fingerprint', confidence: 1 });
    expect(out.currency?.value).toBe('ILS');
    expect(await applyFingerprint(store, stored, { readerVersion: 'v' }, null)).toEqual({ readerVersion: 'v' });
    expect(await applyFingerprint(store, { ...(stored as object), fingerprintDomain: 'other.com' } as never, { readerVersion: 'v' }, 'h'.repeat(64))).toEqual({ readerVersion: 'v' });
  });
});
