import { describe, expect, it, vi } from 'vitest';
import { MemoryAttachmentStorage } from '../../../attachments/storage.js';
import { createLogger } from '../../../logger.js';
import type { ExpenseReceiptRecord, LedgerStore, ReceiptThumbnailStatus } from '../../../repositories/ports.js';
import type { ReadDispatcher } from '../../reading/dispatcher.js';
import type { RenderResult } from '../render.js';
import { createReceiptThumbnailer, THUMB_SWEEP_BATCH } from '../thumbnailer.js';

/** MUT-1332 (ADR-462): the thumbnail job: CLEAN only, once, final outcomes, beside the original, the backfill. */
const ID = '0b6f3a52-1c1e-4a4e-9a52-5d1b8c0e2f11';
const KEY = `org/o/expense-receipts/${ID}`;
const AT = new Date('2026-12-06T10:00:00Z');

function receipt(over: Partial<ExpenseReceiptRecord> = {}): ExpenseReceiptRecord {
  return {
    id: ID, organizationId: 'o', expenseId: null, filename: 'scan.pdf', mimeType: 'application/pdf', sizeBytes: 2048, status: 'READY', filingStatus: 'TO_REVIEW',
    receivedOn: '2026-12-06', storageKey: KEY, uploadedByUserId: 'u', suggested: null, approved: null, approvedAt: null, approvedByUserId: null, version: 1, requestId: null,
    createdAt: AT, completedAt: AT, deletedAt: null, scanStatus: 'CLEAN', objectGeneration: 'g1', thumbnailStatus: null, thumbnailKey: null, ...over,
  } as ExpenseReceiptRecord;
}

function world(start: ExpenseReceiptRecord | null, render: RenderResult = { kind: 'READY', webp: new Uint8Array([9, 9]), width: 480, height: 320 }, options: { enabled?: boolean; scanning?: boolean } = {}) {
  let row = start;
  const storage = new MemoryAttachmentStorage();
  storage.put(KEY, { sizeBytes: 3, contentType: 'application/pdf', generation: 'g1' }, new Uint8Array([1, 2, 3]));
  const enqueued: Array<[string, string | undefined]> = [];
  const dispatcher: ReadDispatcher = { enqueue: async (id, _attempt, phase) => void enqueued.push([id, phase]) };
  const renderer = vi.fn(async () => render);
  const store = {
    expenseReceipts: {
      getForJob: async () => row,
      setThumbnail: async (_id: string, outcome: { status: ReceiptThumbnailStatus; key: string | null }, at: Date) => {
        if (!row || row.deletedAt || row.thumbnailStatus) return false;
        row = { ...row, thumbnailStatus: outcome.status, thumbnailKey: outcome.key, thumbnailAt: at };
        return true;
      },
      listThumbnailBacklog: async (limit: number) => (row && !row.thumbnailStatus ? [row] : []).slice(0, limit),
    },
  } as unknown as LedgerStore;
  const thumbnailer = createReceiptThumbnailer({ store, storage, dispatcher, render: renderer, logger: createLogger('silent'), now: () => AT, enabled: options.enabled ?? true, scanning: options.scanning ?? true });
  return { thumbnailer, storage, enqueued, renderer, row: () => row, setRow: (r: ExpenseReceiptRecord | null) => void (row = r) };
}

describe('receipt thumbnailer', () => {
  it('makes the WebP beside the original from the scanned version, and records READY once', async () => {
    const w = world(receipt());
    expect(await w.thumbnailer.make(ID)).toBe('done');
    expect(w.storage.objects.get(`${KEY}.thumb.webp`)).toMatchObject({ contentType: 'image/webp', sizeBytes: 2 });
    expect(w.row()).toMatchObject({ thumbnailStatus: 'READY', thumbnailKey: `${KEY}.thumb.webp`, thumbnailAt: AT });
    expect(await w.thumbnailer.make(ID)).toBe('none');
    expect(w.renderer).toHaveBeenCalledTimes(1);
  });

  it('never touches a file that is not scanned CLEAN, is deleted, or while the scan or the switch is off', async () => {
    for (const r of [receipt({ scanStatus: 'PENDING' }), receipt({ scanStatus: 'INFECTED' }), receipt({ deletedAt: AT }), receipt({ status: 'PENDING_UPLOAD' })]) {
      const w = world(r);
      expect(await w.thumbnailer.make(ID)).toBe('none');
      expect(w.renderer).not.toHaveBeenCalled();
    }
    for (const off of [{ enabled: false }, { scanning: false }]) {
      const w = world(receipt(), undefined, off);
      expect(await w.thumbnailer.make(ID)).toBe('none');
      await w.thumbnailer.requested(ID);
      expect(await w.thumbnailer.sweep()).toEqual({ enqueued: 0, enqueueErrors: 0 });
      expect(w.enqueued).toEqual([]);
    }
  });

  it('records UNSUPPORTED, TOO_LARGE and FAILED as final, with no object written', async () => {
    const heic = world(receipt({ mimeType: 'image/heic' }));
    expect(await heic.thumbnailer.make(ID)).toBe('skipped');
    expect(heic.row()?.thumbnailStatus).toBe('UNSUPPORTED');
    const big = world(receipt({ sizeBytes: 26 * 1024 * 1024 }));
    expect(await big.thumbnailer.make(ID)).toBe('skipped');
    expect(big.row()?.thumbnailStatus).toBe('TOO_LARGE');
    const broken = world(receipt(), { kind: 'FAILED', code: 'timeout' });
    expect(await broken.thumbnailer.make(ID)).toBe('failed');
    expect(broken.row()).toMatchObject({ thumbnailStatus: 'FAILED', thumbnailKey: null });
    expect(broken.storage.objects.has(`${KEY}.thumb.webp`)).toBe(false);
    expect(await broken.thumbnailer.make(ID)).toBe('none');
    expect(broken.renderer).toHaveBeenCalledTimes(1);
    const replaced = world(receipt({ objectGeneration: 'g2' }));
    expect(await replaced.thumbnailer.make(ID)).toBe('failed');
    expect(replaced.renderer).not.toHaveBeenCalled();
  });

  it('removes its WebP when the receipt was deleted while it rendered', async () => {
    const w = world(receipt());
    w.renderer.mockImplementationOnce(async () => {
      w.setRow({ ...w.row()!, deletedAt: AT });
      return { kind: 'READY', webp: new Uint8Array([1]), width: 1, height: 1 };
    });
    expect(await w.thumbnailer.make(ID)).toBe('none');
    expect(w.storage.objects.has(`${KEY}.thumb.webp`)).toBe(false);
  });

  it('asks for the thumbnail on a CLEAN verdict and in the sweep, as phase thumb', async () => {
    const w = world(receipt());
    await w.thumbnailer.requested(ID);
    expect(await w.thumbnailer.sweep()).toEqual({ enqueued: 1, enqueueErrors: 0 });
    expect(w.enqueued).toEqual([[ID, 'thumb'], [ID, 'thumb']]);
    expect(THUMB_SWEEP_BATCH).toBe(50);
  });
});
