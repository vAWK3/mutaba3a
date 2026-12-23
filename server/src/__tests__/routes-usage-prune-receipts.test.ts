import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { UNFINISHED_UPLOAD_PRUNE_BATCH, pruneUnfinishedReceiptUploads } from '../routes/usage-prune.js';
import { thumbnailKeyOf } from '../receipts/thumbnails/keys.js';

/** MUT-818: receipts whose upload never finished are removed after 24 hours: row first, then the bytes. */
const JOB_TOKEN = 'test-job-token-with-at-least-32-characters-long';
const NOW = new Date('2026-11-25T03:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const ORG = '11111111-1111-4111-8111-111111111111';

async function receipt(store: MemoryLedgerStore, at: Date, key: string | null) {
  const created = await store.expenseReceipts.create({ organizationId: ORG, expenseId: null, filename: 'a.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-11-24', uploadedByUserId: '22222222-2222-4222-8222-222222222222', requestId: null }, at);
  if (key !== null) await store.expenseReceipts.setKey(ORG, created.id, key);
  return created;
}

const alive = async (store: MemoryLedgerStore, id: string) => {
  const r = await store.expenseReceipts.getById(ORG, id);
  return r !== null && !r.deletedAt;
};

describe('pruneUnfinishedReceiptUploads', () => {
  it('removes a pending upload older than 24 h with its object and thumbnail; leaves fresh pending, READY and deleted rows', async () => {
    const store = new MemoryLedgerStore();
    const storage = new MemoryAttachmentStorage();
    const old = await receipt(store, hoursAgo(25), 'r/old');
    const fresh = await receipt(store, hoursAgo(23), 'r/fresh');
    const ready = await receipt(store, hoursAgo(30), 'r/ready');
    await store.expenseReceipts.complete(ORG, ready.id, hoursAgo(29), undefined);
    const gone = await receipt(store, hoursAgo(40), 'r/gone');
    await store.expenseReceipts.softDelete(ORG, gone.id, hoursAgo(39));
    for (const key of ['r/old', 'r/fresh', 'r/ready', 'r/gone']) storage.put(key, { sizeBytes: 10, contentType: 'image/jpeg' });

    expect(await pruneUnfinishedReceiptUploads(store, storage, NOW, () => undefined)).toBe(1);

    expect(await alive(store, old.id)).toBe(false);
    expect(await alive(store, fresh.id)).toBe(true);
    expect(await alive(store, ready.id)).toBe(true);
    expect(storage.removed).toEqual(['r/old', thumbnailKeyOf('r/old')]);
    expect(storage.objects.has('r/ready')).toBe(true);
    expect(storage.objects.has('r/fresh')).toBe(true);
    // A second run finds nothing.
    expect(await pruneUnfinishedReceiptUploads(store, storage, NOW, () => undefined)).toBe(0);
  });

  it('a row with no key yet (the start never reached its key) is dropped without removing anything', async () => {
    const store = new MemoryLedgerStore();
    const storage = new MemoryAttachmentStorage();
    await receipt(store, hoursAgo(26), null);
    expect(await pruneUnfinishedReceiptUploads(store, storage, NOW, () => undefined)).toBe(1);
    expect(storage.removed).toEqual([]);
  });

  it('an upload that completes between the list and the drop keeps its row and its object', async () => {
    const store = new MemoryLedgerStore();
    const storage = new MemoryAttachmentStorage();
    const racing = await receipt(store, hoursAgo(25), 'r/racing');
    storage.put('r/racing', { sizeBytes: 10, contentType: 'image/jpeg' });
    const flipping = {
      expenseReceipts: {
        ...store.expenseReceipts,
        unfinishedUploadsBefore: async (before: Date, limit: number) => {
          const rows = await store.expenseReceipts.unfinishedUploadsBefore(before, limit);
          await store.expenseReceipts.complete(ORG, racing.id, NOW, undefined);
          return rows;
        },
      },
    };
    expect(await pruneUnfinishedReceiptUploads(flipping, storage, NOW, () => undefined)).toBe(0);
    expect(await alive(store, racing.id)).toBe(true);
    expect(storage.removed).toEqual([]);
    expect(storage.objects.has('r/racing')).toBe(true);
  });

  it('a failed removal is reported with the receipt id only and not retried; the row stays dropped', async () => {
    const store = new MemoryLedgerStore();
    const storage = new MemoryAttachmentStorage();
    const stuck = await receipt(store, hoursAgo(25), 'secret/key/name.jpg');
    storage.remove = async () => {
      throw new Error('gcs down');
    };
    const reported: unknown[] = [];
    expect(await pruneUnfinishedReceiptUploads(store, storage, NOW, (e) => reported.push(e))).toBe(1);
    expect(await alive(store, stuck.id)).toBe(false);
    expect(reported).toHaveLength(1);
    const text = String((reported[0] as Error).message);
    expect(text).toContain(stuck.id);
    expect(text).not.toContain('secret');
    expect(await pruneUnfinishedReceiptUploads(store, storage, NOW, (e) => reported.push(e))).toBe(0);
  });

  it('takes one batch per run and leaves the rest for the next', async () => {
    const store = new MemoryLedgerStore();
    const storage = new MemoryAttachmentStorage();
    for (let i = 0; i < UNFINISHED_UPLOAD_PRUNE_BATCH + 3; i += 1) await receipt(store, new Date(hoursAgo(48).getTime() + i * 1000), null);
    expect(await pruneUnfinishedReceiptUploads(store, storage, NOW, () => undefined)).toBe(UNFINISHED_UPLOAD_PRUNE_BATCH);
    expect(await pruneUnfinishedReceiptUploads(store, storage, NOW, () => undefined)).toBe(3);
  });
});

describe('POST /jobs/v1/usage/prune: unfinishedReceiptUploads', () => {
  it('counts the removed uploads in the summary', async () => {
    const store = new MemoryLedgerStore();
    const storage = new MemoryAttachmentStorage();
    const app = createApp({ store, logger: pino({ level: 'silent' }), rateLimiter: new SlidingWindowRateLimiter(1_000_000), adminToken: 'test-admin-token-with-at-least-32-characters', keyEnvironment: 'test', version: '0.1.0-test', now: () => NOW, jobToken: JOB_TOKEN, attachments: storage });
    await receipt(store, hoursAgo(25), 'r/a');
    await receipt(store, hoursAgo(1), 'r/b');
    const res = await app.request('/jobs/v1/usage/prune', { method: 'POST', headers: { 'x-job-token': JOB_TOKEN } });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { unfinishedReceiptUploads: number }).unfinishedReceiptUploads).toBe(1);
  });
});
