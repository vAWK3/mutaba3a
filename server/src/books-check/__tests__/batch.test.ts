import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../../attachments/storage.js';
import { receipt } from '../../receipts/extract/__tests__/fixtures.js';
import { OcrReadError, type OcrClient, type OcrResult } from '../../receipts/ocr-client.js';
import type { ReadDispatcher } from '../../receipts/reading/dispatcher.js';
import { createReceiptReader, READ_GIVE_UP_MS, READ_LEASE_MS } from '../../receipts/reading/reader.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { afterReceiptSettled, batchSummary, runBatchJob, sweepBatches, type BooksCheckBatchDeps } from '../batch.js';

/**
 * MUT-1061 (plan D11, AC8): the books check runs once an upload batch's reads have all ended. A batch of 3 with a failed
 * read, a batch of 2 (no run), two reads ending together (one run), the AI phase still pending (no run yet), the
 * 30-minute give-up closing a batch through the sweep, and a redelivered job (one run). Synthetic receipts only.
 */
const USER = '00000000-0000-4000-8000-0000000000b1';
const LINES = receipt(['חנות הכלים', 'תאריך: 09/11/2026', 'סה"כ ₪200.00']);

async function harness() {
  const store = new MemoryLedgerStore();
  const org = (await store.organizations.create({ name: 'Firm', slug: `batch-${randomUUID().slice(0, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-11-10T08:00:00Z') };
  const now = () => clock.now;
  const logger = pino({ level: 'silent' });
  const failing = new Set<string>();
  let reading = '';
  const ocr: OcrClient = {
    read: async (): Promise<OcrResult> => {
      if (failing.has(reading)) throw new OcrReadError('unreadable');
      return { engine: 'rapid-tess', lines: LINES, pages: 1 };
    },
  };
  const reads: ReadDispatcher = { enqueue: async () => {} };
  const asked: string[] = [];
  const checks: ReadDispatcher = { enqueue: async (runId) => void asked.push(runId) };
  const batch: BooksCheckBatchDeps = { store, dispatcher: checks, fx: null, logger, now };
  const reader = createReceiptReader({ store, storage, ocr, dispatcher: reads, logger, now, settled: (id) => afterReceiptSettled(batch, id), afterSweep: () => sweepBatches(batch) });
  const read = (id: string) => {
    reading = id;
    return reader.readOne(id);
  };
  async function upload(batchId: string | null) {
    const created = await store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-10', uploadedByUserId: USER, requestId: null, uploadBatchId: batchId }, clock.now);
    storage.put(created.storageKey, { sizeBytes: 4, contentType: 'application/pdf' }, new Uint8Array([1, 2, 3, created.id.charCodeAt(0)]));
    await store.expenseReceipts.complete(org, created.id, clock.now, 'PENDING');
    return created.id;
  }
  return { store, org, clock, failing, asked, batch, reader, read, upload };
}

describe('MUT-1061 a batch is checked once its reads have ended', () => {
  it('a batch of 3 with one failed read: one run, after the last read; the failure needs you', async () => {
    const h = await harness();
    const batchId = randomUUID();
    const [a, b, c] = [await h.upload(batchId), await h.upload(batchId), await h.upload(batchId)];
    h.failing.add(b);
    expect(await h.read(a)).toBe('done');
    expect(await h.read(b)).toBe('failed');
    expect(h.asked).toEqual([]);
    expect(await batchSummary(h.store, h.org, batchId)).toMatchObject({ state: 'reading', total: 3 });
    expect(await h.read(c)).toBe('done');
    expect(h.asked).toHaveLength(1);
    const run = await h.store.booksCheck.runForBatch(h.org, batchId);
    expect(run).toMatchObject({ id: h.asked[0], trigger: 'BATCH', status: 'RUNNING', uploadBatchId: batchId });
    expect(await runBatchJob(h.batch, run!.id)).toBe('done');
    // A redelivered task: the run is DONE, nothing runs again.
    expect(await runBatchJob(h.batch, run!.id)).toBe('none');
    expect((await h.store.booksCheck.getRun(run!.id))?.status).toBe('DONE');
    const summary = await batchSummary(h.store, h.org, batchId);
    expect(summary).toMatchObject({ state: 'done', total: 3 });
    expect(summary!.matched + summary!.needYou).toBe(3);
    expect(summary!.needYou).toBeGreaterThanOrEqual(1);
  });

  it('a batch of 2 is never checked by itself', async () => {
    const h = await harness();
    const batchId = randomUUID();
    for (const id of [await h.upload(batchId), await h.upload(batchId)]) await h.read(id);
    expect(h.asked).toEqual([]);
    expect(await batchSummary(h.store, h.org, batchId)).toEqual({ state: 'none', total: 2, matched: 0, needYou: 0 });
    expect(await h.reader.sweep()).toBeDefined();
    expect(h.asked).toEqual([]);
  });

  it('two reads ending at the same moment start one run', async () => {
    const h = await harness();
    const batchId = randomUUID();
    const ids = [await h.upload(batchId), await h.upload(batchId), await h.upload(batchId)];
    await h.read(ids[0]!);
    // Both settle after both have saved: each sees the batch complete.
    await Promise.all([h.reader.readOne(ids[1]!), h.reader.readOne(ids[2]!)]);
    await Promise.all([afterReceiptSettled(h.batch, ids[1]!), afterReceiptSettled(h.batch, ids[2]!)]);
    expect(new Set(h.asked).size).toBe(1);
    expect(h.asked).toHaveLength(1);
  });

  it('a receipt still waiting for its AI read holds the batch; its end starts the run', async () => {
    const h = await harness();
    const batchId = randomUUID();
    const ids = [await h.upload(batchId), await h.upload(batchId), await h.upload(batchId)];
    await h.read(ids[0]!);
    expect(await h.store.expenseReceipts.markAiPending(ids[0]!, h.clock.now)).not.toBeNull();
    await h.read(ids[1]!);
    await h.read(ids[2]!);
    expect(h.asked).toEqual([]);
    const pending = (await h.store.expenseReceipts.getForJob(ids[0]!))!;
    expect((await h.store.expenseReceipts.finishAiRead(ids[0]!, pending.version, { status: 'FAILED', failReason: 'timeout' })).kind).toBe('saved');
    await afterReceiptSettled(h.batch, ids[0]!);
    expect(h.asked).toHaveLength(1);
  });

  it('the 30-minute give-up closes a batch: the sweep fails the stuck read and starts the run', async () => {
    const h = await harness();
    const batchId = randomUUID();
    const ids = [await h.upload(batchId), await h.upload(batchId), await h.upload(batchId)];
    await h.read(ids[0]!);
    await h.read(ids[1]!);
    // The third read was claimed and its process died: no outcome, the lease lapses.
    expect((await h.store.expenseReceipts.claimRead(ids[2]!, h.clock.now, READ_LEASE_MS)).kind).toBe('claimed');
    h.clock.now = new Date(h.clock.now.getTime() + READ_GIVE_UP_MS + 60_000);
    await h.reader.sweep();
    expect((await h.store.expenseReceipts.getForJob(ids[2]!))?.readStatus).toBe('FAILED');
    expect(h.asked).toHaveLength(1);
    // The next sweep finds the batch's run and starts nothing.
    await h.reader.sweep();
    expect(h.asked).toHaveLength(1);
  });

  it('a receipt with no batch starts nothing; an unknown batch has no summary', async () => {
    const h = await harness();
    for (const id of [await h.upload(null), await h.upload(null), await h.upload(null)]) await h.read(id);
    expect(h.asked).toEqual([]);
    expect(await batchSummary(h.store, h.org, randomUUID())).toBeNull();
  });

  it('when the job cannot be asked for, the run is checked at once', async () => {
    const h = await harness();
    const batch: BooksCheckBatchDeps = { ...h.batch, dispatcher: { enqueue: async () => Promise.reject(new Error('queue down')) } };
    const batchId = randomUUID();
    const ids = [await h.upload(batchId), await h.upload(batchId), await h.upload(batchId)];
    for (const id of ids) await h.read(id);
    // The harness's own dispatcher took that one; this one starts a fresh batch with a dead queue.
    const other = randomUUID();
    for (let i = 0; i < 3; i += 1) {
      const id = await h.upload(other);
      await h.store.expenseReceipts.finishRead(id, (await h.store.expenseReceipts.getForJob(id))!.version, { status: 'FAILED', failReason: 'unreadable' });
    }
    const last = (await h.store.booksCheck.batchReceipts(h.org, other)).receiptIds[0]!;
    await afterReceiptSettled(batch, last);
    expect((await h.store.booksCheck.runForBatch(h.org, other))?.status).toBe('DONE');
  });
});
