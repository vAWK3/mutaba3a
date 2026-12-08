import type { AttachmentStorage } from '../../attachments/storage.js';
import type { Logger } from '../../logger.js';
import type { ExpenseReceiptRecord, LedgerStore } from '../../repositories/ports.js';
import type { ReadDispatcher } from '../reading/dispatcher.js';
import { isRenderable, MAX_SOURCE_BYTES, thumbnailKeyOf } from './keys.js';
import type { RenderInWorker } from './sandbox.js';

/**
 * MUT-1332 (ADR-462): a receipt's thumbnail, made once, after its file scanned CLEAN, as phase `thumb` of the receipt
 * read job. The scan sweep asks for it on a CLEAN verdict; the read job's 5-minute sweep asks for every CLEAN receipt
 * that has none yet (the backfill). Every outcome is final (READY, UNSUPPORTED, TOO_LARGE, FAILED): nothing retries in
 * a loop. Logs carry ids, codes and timings, never a word of the file.
 */
export const THUMB_SWEEP_BATCH = 50;

export type ThumbJobStatus = 'done' | 'failed' | 'skipped' | 'none';

export interface ReceiptThumbnailer {
  /** The scan sweep's CLEAN verdict on a receipt: ask for its thumbnail (best effort; the sweep catches a lost ask). */
  requested(receiptId: string): Promise<void>;
  /** The job's `phase: 'thumb'`. */
  make(receiptId: string): Promise<ThumbJobStatus>;
  /** The read job's sweep: ask for the oldest CLEAN receipts with no thumbnail yet. */
  sweep(): Promise<{ enqueued: number; enqueueErrors: number }>;
}

export interface ReceiptThumbnailerOptions {
  /** The unguarded store: the job acts for no principal. */
  store: LedgerStore;
  storage: AttachmentStorage;
  dispatcher: ReadDispatcher;
  render: RenderInWorker;
  logger: Logger;
  now: () => Date;
  /** RECEIPT_THUMBNAILS. Off: nothing is asked for or made; thumbnails already made are still served. */
  enabled: boolean;
  /** ATTACHMENT_SCAN. Off: no file is ever CLEAN, so none is made (AC1: never from an unscanned file). */
  scanning: boolean;
}

/** The same rule as serving the original (MUT-56), with the scan required: READY, live, scanned CLEAN. */
function scannedClean(receipt: ExpenseReceiptRecord): boolean {
  return receipt.status === 'READY' && !receipt.deletedAt && receipt.scanStatus === 'CLEAN';
}

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function createReceiptThumbnailer(options: ReceiptThumbnailerOptions): ReceiptThumbnailer {
  const { store, storage, dispatcher, render, logger, now } = options;
  const receipts = store.expenseReceipts;
  const active = options.enabled && options.scanning;

  async function enqueue(receiptId: string): Promise<boolean> {
    try {
      await dispatcher.enqueue(receiptId, 0, 'thumb');
      return true;
    } catch {
      logger.warn({ receiptId, code: 'thumb_enqueue_failed' }, 'receipt thumbnail not queued; the sweep will');
      return false;
    }
  }

  async function settle(receipt: ExpenseReceiptRecord, outcome: { status: 'UNSUPPORTED' | 'TOO_LARGE' | 'FAILED'; code: string }): Promise<ThumbJobStatus> {
    await receipts.setThumbnail(receipt.id, { status: outcome.status, key: null }, now());
    logger.info({ receiptId: receipt.id, status: outcome.status, code: outcome.code }, 'receipt thumbnail not made');
    return outcome.status === 'FAILED' ? 'failed' : 'skipped';
  }

  async function make(receiptId: string): Promise<ThumbJobStatus> {
    if (!active) return 'none';
    const receipt = await receipts.getForJob(receiptId);
    if (!receipt || !scannedClean(receipt) || receipt.thumbnailStatus) return 'none';
    if (!isRenderable(receipt.mimeType)) return settle(receipt, { status: 'UNSUPPORTED', code: 'mime' });
    if (receipt.sizeBytes > MAX_SOURCE_BYTES) return settle(receipt, { status: 'TOO_LARGE', code: 'bytes' });
    // The scanned version only (MUT-56 D5): a replaced object reads as gone.
    const body = await storage.read(receipt.storageKey, receipt.objectGeneration ?? null);
    // Gone or replaced: final, or the backfill would ask for it every sweep.
    if (!body) return settle(receipt, { status: 'FAILED', code: 'missing' });
    const started = Date.now();
    const result = await render(await bytesOf(body), receipt.mimeType);
    if (result.kind !== 'READY') return settle(receipt, { status: result.kind, code: result.code });
    const key = thumbnailKeyOf(receipt.storageKey);
    await storage.write(key, result.webp, 'image/webp');
    if (!(await receipts.setThumbnail(receipt.id, { status: 'READY', key }, now()))) {
      // Deleted (or settled by another run) meanwhile: a deleted receipt keeps no thumbnail (AC6).
      const after = await receipts.getForJob(receipt.id);
      if (!after || after.deletedAt || after.thumbnailKey !== key) await storage.remove(key).catch(() => undefined);
      return 'none';
    }
    logger.info({ receiptId, status: 'READY', ms: Date.now() - started, bytes: result.webp.byteLength }, 'receipt thumbnail made');
    return 'done';
  }

  return {
    async requested(receiptId) {
      if (active) await enqueue(receiptId);
    },
    async make(receiptId) {
      try {
        return await make(receiptId);
      } catch (err) {
        // Storage or store trouble: nothing is marked, so the sweep asks again later.
        logger.warn({ receiptId, code: 'thumb_error', err: err instanceof Error ? err.name : 'error' }, 'receipt thumbnail errored');
        return 'none';
      }
    },
    async sweep() {
      const summary = { enqueued: 0, enqueueErrors: 0 };
      if (!active) return summary;
      for (const receipt of await receipts.listThumbnailBacklog(THUMB_SWEEP_BATCH)) {
        if (await enqueue(receipt.id)) summary.enqueued += 1;
        else summary.enqueueErrors += 1;
      }
      logger.info({ ...summary }, 'receipt thumbnail sweep');
      return summary;
    },
  };
}
