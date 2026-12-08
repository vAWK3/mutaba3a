import { describe, expect, it } from 'vitest';
import type { ReceiptLibraryItem } from '../../repositories/ports.js';
import { inZipOrder, planSelection, selectionFilename, selectionPaths, slugOf } from '../selection.js';

/** MUT-1336 (pure): the selection zip's rules. */
const row = (over: Partial<ReceiptLibraryItem> & { id: string }): ReceiptLibraryItem =>
  ({
    organizationId: 'o',
    expenseId: null,
    filename: 'IMG_1.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 100,
    status: 'READY',
    scanStatus: 'CLEAN',
    filingStatus: 'TO_REVIEW',
    receivedOn: '2026-11-01',
    createdAt: new Date('2026-11-01T10:00:00Z'),
    invoiceOn: null,
    expense: null,
    suggested: null,
    ...over,
  }) as ReceiptLibraryItem;

describe('slugOf', () => {
  it('keeps Arabic and Hebrew letters and digits; path characters, controls, bidi marks and emoji fold to dashes', () => {
    expect(slugOf('مقهى الأمل ٢٠')).toBe('مقهى-الأمل-٢٠');
    expect(slugOf('קפה גרג 12')).toBe('קפה-גרג-12');
    expect(slugOf('a/b\\c:d*e?f"g<h>i|j\u0000k‏l😀m')).toBe('a-b-c-d-e-f-g-h-i-j-k-l-m');
    expect(slugOf('../../etc/passwd')).toBe('etc-passwd');
    expect(slugOf('///')).toBe('');
  });
  it('is at most 60 characters and does not end on a dash', () => {
    const slug = slugOf(`${'ا'.repeat(59)} x`);
    expect(Array.from(slug).length).toBeLessThanOrEqual(60);
    expect(slug.endsWith('-')).toBe(false);
  });
});

describe('selectionPaths', () => {
  it('leads with the invoice date, else the upload day; names by vendor, else the file name without its extension', () => {
    const paths = selectionPaths([
      row({ id: 'a', invoiceOn: '2026-09-14', suggested: { readerVersion: 'x', vendorName: { value: 'Cafe', source: 'ocr', confidence: 1 } } }),
      row({ id: 'b', filename: 'Scan 4.final.pdf', mimeType: 'application/pdf' }),
      row({ id: 'c', filename: '///' }),
    ]);
    expect([...paths.values()]).toEqual(['receipts/2026-09-14-Cafe-1.jpg', 'receipts/2026-11-01-Scan-4-final-1.pdf', 'receipts/2026-11-01-receipt-1.jpg']);
  });
  it('numbers receipts that share a name part, ignoring case; the extension comes from the type', () => {
    const paths = selectionPaths([row({ id: 'a', filename: 'Cafe.jpg' }), row({ id: 'b', filename: 'cafe.png', mimeType: 'image/png' }), row({ id: 'c', filename: 'cafe.heic', mimeType: 'image/heic' })]);
    expect([...paths.values()]).toEqual(['receipts/2026-11-01-Cafe-1.jpg', 'receipts/2026-11-01-cafe-2.png', 'receipts/2026-11-01-cafe-3.heic']);
  });
});

describe('inZipOrder', () => {
  it('orders by the date the path leads with, then by upload', () => {
    const ordered = inZipOrder([row({ id: 'c', receivedOn: '2026-11-03', createdAt: new Date('2026-11-03T09:00:00Z') }), row({ id: 'b', invoiceOn: '2026-09-01', receivedOn: '2026-11-04' }), row({ id: 'a', receivedOn: '2026-11-03', createdAt: new Date('2026-11-03T08:00:00Z') })]);
    expect(ordered.map((r) => r.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('selectionFilename', () => {
  it('one range (invoice or upload) with both ends names the file by it; anything else by the day and the count', () => {
    expect(selectionFilename({ invoiceFrom: '2026-09-01', invoiceTo: '2026-10-31' }, '2026-11-06', 4)).toBe('mtb3a-receipts-2026-09-01_2026-10-31.zip');
    expect(selectionFilename({ from: '2026-09-01', to: '2026-10-31' }, '2026-11-06', 4)).toBe('mtb3a-receipts-2026-09-01_2026-10-31.zip');
    expect(selectionFilename({ invoiceFrom: '2026-09-01' }, '2026-11-06', 4)).toBe('mtb3a-receipts-2026-11-06-4.zip');
    expect(selectionFilename({ invoiceFrom: '2026-09-01', invoiceTo: '2026-09-30', from: '2026-10-01', to: '2026-10-31' }, '2026-11-06', 4)).toBe('mtb3a-receipts-2026-11-06-4.zip');
    expect(selectionFilename({ invoiceNone: true }, '2026-11-06', 1)).toBe('mtb3a-receipts-2026-11-06-1.zip');
    expect(selectionFilename(undefined, '2026-11-06', 7)).toBe('mtb3a-receipts-2026-11-06-7.zip');
  });
});

describe('planSelection', () => {
  const caps = { maxFiles: 200, maxBytes: 1000 };
  it('leaves out what is not scanned clean and counts it skipped; scanning off lets everything READY in', () => {
    const rows = [row({ id: 'a' }), row({ id: 'b', scanStatus: 'PENDING' }), row({ id: 'c', scanStatus: 'INFECTED' })];
    expect(planSelection(rows, 3, true, caps)).toMatchObject({ skipped: 2, bytes: 100, files: [{ id: 'a' }] });
    expect(planSelection(rows, 3, false, caps).files).toHaveLength(3);
  });
  it('refuses over the byte cap or the file cap with every number, and nothing downloadable', () => {
    expect(() => planSelection([row({ id: 'a', sizeBytes: 600 }), row({ id: 'b', sizeBytes: 600 })], 2, true, caps)).toThrowError(expect.objectContaining({ code: 'VALIDATION_FAILED', details: { reason: 'SELECTION_TOO_LARGE', count: 2, bytes: 1200, maxCount: 200, maxBytes: 1000 } }));
    expect(() => planSelection([row({ id: 'a' })], 250, true, caps)).toThrowError(expect.objectContaining({ details: expect.objectContaining({ reason: 'SELECTION_TOO_LARGE', count: 250 }) }));
    expect(() => planSelection([row({ id: 'a', scanStatus: 'PENDING' })], 1, true, caps)).toThrowError(expect.objectContaining({ details: expect.objectContaining({ reason: 'NOTHING_TO_DOWNLOAD' }) }));
    expect(() => planSelection([], 0, true, caps)).toThrowError(expect.objectContaining({ details: expect.objectContaining({ reason: 'NOTHING_TO_DOWNLOAD' }) }));
  });
});
