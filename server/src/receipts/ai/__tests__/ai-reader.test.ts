import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../../../attachments/storage.js';
import type { ReadDispatcher, ReadPhase } from '../../reading/dispatcher.js';
import type { OcrClient, OcrReadInput, OcrResult } from '../../ocr-client.js';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import type { LedgerStore } from '../../../repositories/ports.js';
import { usageMonthOf } from '../../../usage/month.js';
import { subjectKeyOf } from '../../../usage/subject.js';
import { createReceiptAiReader } from '../ai-reader.js';
import { RECEIPT_AI_CONSENT_VERSION } from '../consent.js';
import { FAKE_AI_VENDOR, FakeReceiptAiModel } from '../fake-model.js';

/**
 * MUT-507 slice 6: the receipts' AI reader, now a port over the shared AI read (ai-phase.ts), still reads a receipt as
 * before: with the fake model, a receipt OCR left without its vendor and date is filled, counted once, and logged under
 * `receiptId`. The end-to-end cases are routes-receipt-ai-read.test.ts and routes-receipt-ai-category.test.ts.
 */
const NOW = new Date('2026-12-01T09:00:00Z');

class ImageOcr implements OcrClient {
  async read(input: OcrReadInput): Promise<OcrResult> {
    return input.aiImage === 'only' ? { engine: 'ai-image', lines: [], pages: 1, aiImage: { mime: 'image/jpeg', base64: 'AAAA' } } : { engine: 'test', lines: [], pages: 1 };
  }
}

describe('MUT-507 slice 6: receipts through the shared AI reader', () => {
  it('fills what OCR left empty with the fake model, asks as phase ai, counts once and logs by receiptId', async () => {
    const store = new MemoryLedgerStore();
    const ledger: LedgerStore = store;
    const storage = new MemoryAttachmentStorage();
    const enqueued: Array<{ id: string; phase: ReadPhase | undefined }> = [];
    const dispatcher: ReadDispatcher = { enqueue: async (id, _attempt, phase) => void enqueued.push({ id, phase }) };
    const lines: string[] = [];
    const slug = Math.random().toString(36).slice(2, 10);
    const org = await store.organizations.create({ name: 'Studio', slug: `studio-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `r-${slug}@studio.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'ar', organizationId: org.id, personal: { name: 'Personal', slug: `p-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW });
    await store.billing.createGrant({ id: randomUUID(), userId: null, organizationId: org.id, tier: 'SOLO', reason: 'MUT-507 test', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
    await store.users.setReceiptAi(user.id, { version: RECEIPT_AI_CONSENT_VERSION }, NOW, []);

    const created = await ledger.expenseReceipts.create({ organizationId: org.id, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 3, receivedOn: '2026-12-01', uploadedByUserId: user.id, requestId: null }, NOW);
    const key = `org/${org.id}/receipts/${created.id}`;
    await ledger.expenseReceipts.setKey(org.id, created.id, key);
    storage.put(key, { sizeBytes: 3, contentType: 'image/jpeg' }, new Uint8Array([1, 2, 3]));
    await ledger.expenseReceipts.complete(org.id, created.id, NOW);
    const ready = (await ledger.expenseReceipts.getById(org.id, created.id))!;
    const totalOnly = { readerVersion: 'phone-1', totalMinor: { value: '4200', source: 'ocr' as const, confidence: 0.95 }, currency: { value: 'ILS', source: 'ocr' as const, confidence: 0.9 } };
    const set = await ledger.expenseReceipts.setSuggested(org.id, ready.id, ready.version, totalOnly);
    if (set.kind !== 'updated') throw new Error(set.kind);

    const reader = createReceiptAiReader({ store, storage, ocr: new ImageOcr(), dispatcher, logger: pino({ level: 'info' }, { write: (line: string) => void lines.push(line) }), now: () => NOW, model: new FakeReceiptAiModel(), flagOn: true, events: { receiptAiRead: () => undefined } });
    expect(await reader.afterOcr(set.record)).toBe(true);
    expect(enqueued).toEqual([{ id: ready.id, phase: 'ai' }]);
    expect(await reader.readAi(ready.id)).toBe('done');

    const after = (await ledger.expenseReceipts.getById(org.id, ready.id))!;
    expect(after).toMatchObject({ aiReadStatus: 'DONE', aiReadAttempts: 1 });
    // Fill-absent: OCR's confident total stays; the date and the vendor are the AI's.
    expect(after.suggested).toMatchObject({ totalMinor: totalOnly.totalMinor, date: { value: '2026-12-01', source: 'ai' }, vendorName: { value: FAKE_AI_VENDOR, source: 'ai' } });
    const counters = await store.usage.countersFor(subjectKeyOf(org), [usageMonthOf(NOW)]);
    expect(counters.find((c) => c.meter === 'AI_READS')?.count).toBe(1);
    const logged = lines.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l.msg === 'receipt AI read');
    expect(logged).toMatchObject({ receiptId: ready.id, phase: 'ai', status: 'done', model: 'fake-claude-haiku-5-5' });
    expect(await reader.readAi(ready.id)).toBe('none');
  });
});
