import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { englishBankText } from '../bank-statements/__tests__/fixtures.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { ReceiptSuggestion } from '../repositories/ports.js';
import { businessOf, idem, issuingHarness, json, person, read, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-1831 (epic MUT-1369): a statement row links to a To-review receipt. The English bank fixture's coffee (4.50 USD
 * out, 2026-11-02) against a receipt read as the same amount a day earlier: suggested as the row's link, Confirm leaves
 * one expense with that receipt on it, Undo puts the receipt back To review.
 */

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% statement ${tag}\n%%EOF`);

class TextOcr implements OcrClient {
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [], pdfText: englishBankText().pdfText ?? null, pages: 1, pageTotal: 1 } as OcrResult;
  }
}

const field = <T>(value: T) => ({ value, source: 'ocr' as const, confidence: 0.9 });
const readAs = (over: Partial<ReceiptSuggestion> = {}): ReceiptSuggestion => ({
  readerVersion: 'test', totalMinor: field('450'), currency: field('USD'), date: field('2026-11-01'), vendorName: field('Coffee Corner'), ...over,
});

async function opened(suggested: ReceiptSuggestion | null = readAs()) {
  const dispatcher = new InlineDispatcher();
  const h = issuingHarness({
    attachments: new MemoryAttachmentStorage(), attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr: new TextOcr(), dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher }, logger: pino({ level: 'silent' }),
  });
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const created = await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 'coffee.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-11-02', suggested, uploadedByUserId: owner.userId, requestId: null }, h.now());
  const receipt = (await h.store.expenseReceipts.complete(profileId, created.id, h.now()))!;
  const started = await read(await h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: PDF('a') }));
  await dispatcher.idle();
  return { h, on, profileId, receiptId: receipt.id, id: started.id as string };
}

const getRead = async (h: AccountantHarness, on: Record<string, string>, id: string): Promise<Loose> => read(await h.app.request(`/v1/bank-statements/reads/${id}`, { headers: on }));
const coffeeOf = (doc: Loose) => doc.reading.transactions.find((t: Loose) => t.description === 'Coffee shop');
const post = (h: AccountantHarness, on: Record<string, string>, path: string) => h.app.request(path, { method: 'POST', headers: { ...on, ...idem() } });
const toReview = async (h: AccountantHarness, profileId: string) => (await h.store.expenseReceipts.countByFilingStatus(profileId)).toReview;

describe('a statement row linked to a To-review receipt (MUT-1831)', () => {
  it('AC1: suggested from the rules; Confirm leaves one expense with the receipt on it, out of To review', async () => {
    const { h, on, profileId, receiptId, id } = await opened();
    const coffee = coffeeOf(await getRead(h, on, id));
    expect(coffee.suggestion).toEqual({ choice: 'LINK', reason: 'match', link: { kind: 'receipt', id: receiptId } });
    expect(coffee.matches[0]).toMatchObject({ kind: 'receipt', id: receiptId, occurredOn: '2026-11-01', vendor: 'Coffee Corner', daysApart: 1 });

    const res = await post(h, on, `/v1/bank-statements/reads/${id}/confirm`);
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).counts).toMatchObject({ addedExpense: 0, linked: 1, linkedReceipts: 1 });
    const items = ((await read(await h.app.request('/v1/expenses', { headers: on }))) as Loose).items as Loose[];
    const fromReceipt = items.find((e) => e.vendor === 'Coffee Corner');
    expect(fromReceipt).toMatchObject({ amount: '4.50', currency: 'USD', occurredOn: '2026-11-01', captureSource: 'statement' });
    expect(await h.store.expenseReceipts.listByExpense(profileId, fromReceipt!.id)).toEqual([expect.objectContaining({ id: receiptId, filingStatus: 'FILED' })]);
    expect(await toReview(h, profileId)).toBe(0);
    const audit = (await h.store.audit.list(profileId, { action: 'expense_receipt.filed' }, { limit: 10, cursor: null })).items;
    expect(audit).toEqual([expect.objectContaining({ entityId: receiptId, metadata: expect.objectContaining({ mode: 'statement' }) })]);
  });

  it('AC2: Undo puts the receipt back To review and the expense goes', async () => {
    const { h, on, profileId, receiptId, id } = await opened();
    expect((await post(h, on, `/v1/bank-statements/reads/${id}/confirm`)).status).toBe(200);
    const res = await post(h, on, `/v1/bank-statements/reads/${id}/confirm/undo`);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await toReview(h, profileId)).toBe(1);
    expect(await h.store.expenseReceipts.getById(profileId, receiptId)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null, approved: null });
    const items = ((await read(await h.app.request('/v1/expenses', { headers: on }))) as Loose).items as Loose[];
    expect(items.find((e) => e.vendor === 'Coffee Corner')).toBeUndefined();
  });

  it('a person can choose a receipt link; one that is not To review on the profile is LINK_TARGET_NOT_FOUND', async () => {
    const { h, on, profileId, receiptId, id } = await opened(readAs({ totalMinor: field('9999') }));
    const doc = await getRead(h, on, id);
    const coffee = coffeeOf(doc);
    expect(coffee.suggestion.choice).toBe('EXPENSE');
    const put = (version: number, linkTo: unknown) => h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices: [{ rowKey: coffee.rowKey, choice: 'LINK', linkTo }] }, { ...on, 'if-match': String(version) }, 'PUT'));
    const missing = await put(doc.version, { kind: 'receipt', id: '00000000-0000-4000-8000-000000000001' });
    expect(missing.status).toBe(422);
    expect((await read(missing)).error.details.reason).toBe('LINK_TARGET_NOT_FOUND');
    const ok = await put(doc.version, { kind: 'receipt', id: receiptId });
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(coffeeOf(await getRead(h, on, id)).choice.link).toEqual({ kind: 'receipt', id: receiptId });
    expect((await post(h, on, `/v1/bank-statements/reads/${id}/confirm`)).status).toBe(200);
    expect(await toReview(h, profileId)).toBe(0);
  });

  it('a credit note, or a receipt with no readable total, is never suggested', async () => {
    for (const suggested of [readAs({ documentKind: field('CREDIT_NOTE' as const) }), readAs({ totalMinor: undefined }), null]) {
      const { h, on, profileId, receiptId, id } = await opened(suggested);
      if (suggested?.documentKind) await h.store.expenseReceipts.setDocumentKind(profileId, receiptId, 1, 'CREDIT_NOTE').catch(() => undefined);
      const coffee = coffeeOf(await getRead(h, on, id));
      expect(coffee.suggestion.link?.kind).not.toBe('receipt');
    }
  });
});
