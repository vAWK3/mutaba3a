import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../../attachments/storage.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { QR_FIXTURES } from '../extract/__tests__/qr-fixtures.js';
import { receipt } from '../extract/__tests__/fixtures.js';
import type { OcrClient } from '../ocr-client.js';
import { createReceiptReader } from '../reading/reader.js';

/** MUT-490 AC4: a QR payload (and the seller, VAT number and amounts in it) never reaches a log line. */
const USER = '00000000-0000-4000-8000-0000000000b1';
const AT = new Date('2026-11-10T08:40:40Z');

describe('a read with a QR payload logs none of it (MUT-490)', () => {
  it('the read log carries counts and codes only', async () => {
    const fixture = QR_FIXTURES[2]!;
    const store = new MemoryLedgerStore();
    const org = (await store.organizations.create({ name: 'Firm', slug: 'qr-privacy', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
    const storage = new MemoryAttachmentStorage();
    const lines: string[] = [];
    const logger = pino({ level: 'debug' }, { write: (line: string) => void lines.push(line) });
    const ocr: OcrClient = { read: async () => ({ engine: 'rapid-tess', lines: receipt(['Test Shop', 'TOTAL 15.000 JOD']), pages: 1, qr: [fixture.payload] }) };
    const reader = createReceiptReader({ store, storage, ocr, dispatcher: { enqueue: async () => {} }, logger, now: () => AT });
    const created = await store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 4, receivedOn: '2026-11-10', uploadedByUserId: USER, requestId: null }, AT);
    storage.put(created.storageKey, { sizeBytes: 4, contentType: 'image/jpeg' }, new Uint8Array([1, 2, 3, 4]));
    await store.expenseReceipts.complete(org, created.id, AT, 'PENDING');

    expect(await reader.readOne(created.id)).toBe('done');
    const log = lines.join('\n');
    expect(log).toContain('receipt read');
    for (const secret of [fixture.payload, ...Object.values(fixture.expected)]) expect(log).not.toContain(secret);
  });
});
