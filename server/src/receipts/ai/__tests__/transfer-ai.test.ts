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
import { FakeReceiptAiModel } from '../fake-model.js';
import { readReceipt } from '../../extract/extract.js';
import { fillAbsent } from '../../extract/merge.js';
import { mergeAiRead, needsAi } from '../recheck.js';
import { missesAiField } from '../opt-in.js';
import type { ReceiptSuggestion } from '../../../repositories/ports.js';

/**
 * MUT-1576: a transfer the text reading says is no spending (rejected, cancelled, future-dated, money received) takes no
 * payee, amount or date from the AI, whichever reading comes first, and asks no paid call. Every answer is hand-made.
 */
const NOW = new Date('2026-12-10T09:00:00Z');

class ImageOcr implements OcrClient {
  async read(input: OcrReadInput): Promise<OcrResult> {
    return input.aiImage === 'only' ? { engine: 'ai-image', lines: [], pages: 1, aiImage: { mime: 'image/jpeg', base64: 'AAAA' } } : { engine: 'test', lines: [], pages: 1 };
  }
}

const EN = ['Example Bank', 'Transfer confirmation', 'Beneficiary name: Reem Haddad', 'Transfer amount: ILS 4,250.00', 'Value date: 05/12/2026'];
const textRead = (lines: string[]) => readReceipt({ pdfText: lines.join('\n') }, { readerVersion: 'text', receivedOn: '2026-12-10', ownNames: ['Studio'] }).suggestion;
const ai = <T>(value: T) => ({ value, source: 'ai' as const, confidence: 0.95 });
const AI: ReceiptSuggestion = { readerVersion: 'ai', vendorName: ai('Example Bank'), totalMinor: ai('425000'), currency: ai('ILS'), date: ai('2026-12-05') };
const NOT_SPENT: Array<[string, string[]]> = [
  ['rejected', [...EN, 'Status: rejected']],
  ['cancelled', [...EN, 'Status: cancelled']],
  ['future-dated', EN.map((line) => line.replace('05/12/2026', '25/12/2026'))],
  ['money received', EN.map((line) => line.replace('Reem Haddad', 'Studio'))],
];
const nothingFromAi = (s: ReceiptSuggestion) => {
  expect([s.vendorName, s.totalMinor, s.currency]).toEqual([undefined, undefined, undefined]);
  expect(s.date?.source).not.toBe('ai');
};

describe.each(NOT_SPENT)('MUT-1576: a %s transfer, with AI on', (_case, lines) => {
  it('takes no payee, amount or date from the AI read that follows', () => {
    nothingFromAi(mergeAiRead(textRead(lines), AI).merged);
  });

  it('takes them back when the AI read came first, or on a reread', () => {
    nothingFromAi(fillAbsent(AI, textRead(lines)).merged);
  });

  it('asks for no AI read and no category pick', async () => {
    expect([needsAi(textRead(lines)), missesAiField(textRead(lines))]).toEqual([false, false]);
    const store = new MemoryLedgerStore();
    const ledger: LedgerStore = store;
    const storage = new MemoryAttachmentStorage();
    const enqueued: Array<{ id: string; phase: ReadPhase | undefined }> = [];
    const dispatcher: ReadDispatcher = { enqueue: async (id, _attempt, phase) => void enqueued.push({ id, phase }) };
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
    const set = await ledger.expenseReceipts.setSuggested(org.id, ready.id, ready.version, textRead(lines));
    if (set.kind !== 'updated') throw new Error(set.kind);
    const reader = createReceiptAiReader({ store, storage, ocr: new ImageOcr(), dispatcher, logger: pino({ level: 'silent' }), now: () => NOW, model: new FakeReceiptAiModel(), flagOn: true, events: { receiptAiRead: () => undefined } });
    expect(await reader.afterOcr(set.record)).toBe(false);
    expect(await reader.categoryFromText(set.record, lines.join('\n'))).toBe(false);
    expect(enqueued).toEqual([]);
    const counters = await store.usage.countersFor(subjectKeyOf(org), [usageMonthOf(NOW)]);
    expect(counters.filter((c) => c.meter.startsWith('AI_') && c.count > 0)).toEqual([]);
  });
});

describe('MUT-1576: a transfer that did go out', () => {
  it('lets the AI fill what the text reading left blank, and nothing it had read', () => {
    const read = textRead(EN.filter((line) => !line.startsWith('Transfer amount')).concat('Amount:'));
    expect([read.vendorName?.value, read.totalMinor]).toEqual(['Reem Haddad', undefined]);
    expect(needsAi(read)).toBe(true);
    const { merged } = mergeAiRead(read, AI);
    expect([merged.vendorName?.value, merged.totalMinor?.value, merged.totalMinor?.source]).toEqual(['Reem Haddad', '425000', 'ai']);
  });
});
