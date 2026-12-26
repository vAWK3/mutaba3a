import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../../attachments/storage.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { receipt } from '../extract/__tests__/fixtures.js';
import type { OcrClient } from '../ocr-client.js';
import { createReceiptReader } from '../reading/reader.js';

/** MUT-617: a finished read tells the uploader's phone once (ids only); a skipped or failed read tells nobody. */
const USER = '00000000-0000-4000-8000-0000000000b1';
const AT = new Date('2026-11-10T08:40:40Z');
const LINES = receipt(['חנות הכלים', 'תאריך: 09/11/2026', 'סה"כ ₪200.00']);

async function harness(ocr: OcrClient, options: { source?: 'EMAIL'; chequeIntake?: () => Promise<boolean> } = {}) {
  const store = new MemoryLedgerStore();
  const org = (await store.organizations.create({ name: 'Firm', slug: 'on-read', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
  const storage = new MemoryAttachmentStorage();
  const calls: unknown[] = [];
  const reader = createReceiptReader({ store, storage, ocr, dispatcher: { enqueue: async () => {} }, logger: pino({ level: 'silent' }), now: () => AT, onRead: async (read) => void calls.push(read), ...(options.chequeIntake ? { chequeIntake: options.chequeIntake } : {}) });
  const created = await store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-10', uploadedByUserId: USER, requestId: null }, AT);
  // The email pipeline stamps the source in its own insert; the memory store's row is set the same way here.
  if (options.source) (store as unknown as { expReceipts: Map<string, { source?: string }> }).expReceipts.get(created.id)!.source = options.source;
  storage.put(created.storageKey, { sizeBytes: 4, contentType: 'application/pdf' }, new Uint8Array([1, 2, 3, 4]));
  await store.expenseReceipts.complete(org, created.id, AT, 'PENDING');
  return { reader, calls, org, id: created.id, store };
}

describe('receipt read hook (MUT-617)', () => {
  it('calls onRead once with ids when the read is done', async () => {
    const h = await harness({ read: async () => ({ engine: 'rapid-tess', lines: LINES, pages: 1 }) });
    expect(await h.reader.readOne(h.id)).toBe('done');
    expect(h.calls).toEqual([{ receiptId: h.id, organizationId: h.org, uploaderUserId: USER }]);
  });

  it('does not call it for an emailed cheque: its receipt is gone, so there is nothing to name (MUT-2650)', async () => {
    let asked = 0;
    const h = await harness({ read: async () => ({ engine: 'rapid-tess', lines: LINES, pages: 1 }) }, { source: 'EMAIL', chequeIntake: async () => ++asked > 0 });
    expect(await h.reader.readOne(h.id)).toBe('done');
    expect(asked).toBe(1);
    expect(h.calls).toEqual([]);
  });

  it('does not call it when the read was skipped', async () => {
    const h = await harness({ read: async () => ({ engine: 'rapid-tess', lines: LINES, pages: 1 }) });
    await h.store.expenseReceipts.softDelete(h.org, h.id, AT);
    expect(await h.reader.readOne(h.id)).toBe('skipped');
    expect(h.calls).toEqual([]);
  });
});
