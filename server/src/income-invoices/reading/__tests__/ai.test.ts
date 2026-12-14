import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../../../attachments/storage.js';
import { RECEIPT_AI_CONSENT_VERSION } from '../../../receipts/ai/consent.js';
import { FAKE_AI_TOTAL_MINOR, FakeReceiptAiModel } from '../../../receipts/ai/fake-model.js';
import { loadReceiptAiGate } from '../../../receipts/ai/gate.js';
import { meterAiRead } from '../../../receipts/ai/meter.js';
import { AiReadError, type AiReadInput } from '../../../receipts/ai/model.js';
import type { AiRead } from '../../../receipts/ai/schema.js';
import { receipt } from '../../../receipts/extract/__tests__/fixtures.js';
import type { OcrClient, OcrReadInput, OcrResult } from '../../../receipts/ocr-client.js';
import type { ReadDispatcher, ReadPhase } from '../../../receipts/reading/dispatcher.js';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import type { IncomeInvoiceRecord, JsonObject, LedgerStore, ReceiptSuggestion } from '../../../repositories/ports.js';
import { usageMonthOf } from '../../../usage/month.js';
import { subjectKeyOf } from '../../../usage/subject.js';
import { effectiveFieldsOf } from '../../fields.js';
import type { SuggestionFor } from '../../suggest.js';
import { INVOICE_AI_FILL_FIELDS, invoiceNeedsAi, mergeAiIntoReading } from '../ai.js';
import { createInvoiceReader } from '../job.js';

/**
 * MUT-507 slice 6 (ADR-371): the inbox's AI fallback, the receipts' AI reader over the inbox item's port. An item whose
 * OCR read left its number, date or total empty is read by the AI only for an opted-in uploader on a paid plan with
 * room under the AI-read cap; the read is counted once; what the AI read fills only what is empty and never a field a
 * person corrected; the suggestion is computed again after it. No real model: FakeReceiptAiModel.
 */

const NOW = new Date('2026-11-05T09:00:00Z');
/** A tax invoice OCR reads without its amounts: number and date only. */
const NO_TOTAL = ['נגריית אלפא בע"מ', 'ח.פ 514567890', 'חשבונית מס 3381', 'תאריך: 01/11/2026', 'לכבוד: בית קפה גמא'];
/** No date and no amounts: the number only. */
const NO_DATE = ['נגריית אלפא בע"מ', 'ח.פ 514567890', 'חשבונית מס 3381', 'לכבוד: בית קפה גמא'];
/** One OCR reads whole. */
const WHOLE = [...NO_TOTAL, 'סה"כ לפני מע"מ 1,000.00', 'מע"מ 18% 180.00', 'סה"כ לתשלום 1,180.00 ש"ח'];
const f = <T>(value: T, source = 'ocr', confidence = 0.9) => ({ value, source, confidence });

class FakeOcr implements OcrClient {
  readonly calls: Array<'ocr' | 'ai'> = [];
  constructor(private readonly page: string[]) {}
  async read(input: OcrReadInput): Promise<OcrResult> {
    this.calls.push(input.aiImage === 'only' ? 'ai' : 'ocr');
    if (input.aiImage === 'only') return { engine: 'ai-image', lines: [], pages: 1, aiImage: { mime: 'image/jpeg', base64: 'AAAA' } };
    return { engine: 'test', lines: receipt(this.page), pages: 1 };
  }
}

class RecordingDispatcher implements ReadDispatcher {
  readonly calls: Array<{ id: string; attempt: number; phase: ReadPhase }> = [];
  async enqueue(id: string, attempt: number, phase: ReadPhase = 'ocr'): Promise<void> {
    this.calls.push({ id, attempt, phase });
  }
}

/** The fake model, counting its calls; `fail` throws on the first `fail` calls. */
class CountingModel extends FakeReceiptAiModel {
  readonly calls: AiReadInput[] = [];
  constructor(private fail = 0) {
    super();
  }
  override async read(input: AiReadInput): Promise<AiRead | null> {
    this.calls.push(input);
    if (this.fail > 0) {
      this.fail -= 1;
      throw new AiReadError('timeout');
    }
    return super.read(input);
  }
}

async function setup(options: { tier?: 'SOLO' | 'BUSINESS' | null; optIn?: boolean; page?: string[]; fail?: number; ai?: boolean } = {}) {
  // No grant: the server's Starter (STARTER_PLAN) is what covers the profile.
  const store = new MemoryLedgerStore({ starterPlan: options.tier === null });
  const storage = new MemoryAttachmentStorage();
  const ocr = new FakeOcr(options.page ?? NO_TOTAL);
  const dispatcher = new RecordingDispatcher();
  const model = new CountingModel(options.fail ?? 0);
  const suggested: string[] = [];
  const suggestionFor: SuggestionFor = async (_store, item) => {
    suggested.push(effectiveFieldsOf(item).grossMinor ?? 'none');
    return { action: 'add', candidates: [] };
  };
  const slug = Math.random().toString(36).slice(2, 10);
  const seed = await store.organizations.create({ name: 'Seed', slug: `seed-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const { user } = await store.users.create({ email: `owner-${slug}@alpha.ps`, displayName: 'Lina', passwordHash: 'x', locale: 'ar', organizationId: seed.id, personal: { name: 'Personal', slug: `p-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW });
  // The business she owns: its plan (and its AI-read cap) is hers.
  const owned = await store.organizations.createOwned(user.id, { name: 'Alpha', slug: `alpha-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: NOW }, 10, { actorId: user.id, requestId: 'mut507-ai' });
  if (owned.kind !== 'created') throw new Error(owned.kind);
  const org = owned.organization;
  if (options.tier !== null) await store.billing.createGrant({ id: randomUUID(), userId: null, organizationId: org.id, tier: options.tier ?? 'BUSINESS', reason: 'MUT-507 test', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
  if (options.optIn !== false) await store.users.setReceiptAi(user.id, { version: RECEIPT_AI_CONSENT_VERSION }, NOW, []);
  const reader = createInvoiceReader({ store, storage, ocr, dispatcher, logger: pino({ level: 'silent' }), now: () => NOW, suggestionFor, ai: options.ai === false ? null : { model } });

  async function uploaded(): Promise<IncomeInvoiceRecord> {
    const attachmentId = randomUUID();
    const storageKey = `org/${org.id}/${attachmentId}`;
    const [item] = await store.incomeInvoices.startUploads({ organizationId: org.id, uploadedByUserId: user.id, uploadBatchId: null, at: NOW, files: [{ id: randomUUID(), attachmentId, storageKey, filename: 'invoice.pdf', mimeType: 'application/pdf', sizeBytes: 3, contentSha256: 'a'.repeat(64) }] });
    storage.put(storageKey, { sizeBytes: 3, contentType: 'application/pdf', generation: 'g1' }, new Uint8Array([1, 2, 3]));
    const done = await store.incomeInvoices.complete({ organizationId: org.id, id: item!.id, at: NOW, generation: 'g1', usage: null });
    if (done.kind !== 'ready') throw new Error(done.kind);
    return done.record;
  }

  const item = async (id: string) => (await store.incomeInvoices.getById(org.id, id))!;
  const aiReads = async () => (await store.usage.countersFor(subjectKeyOf((await store.organizations.getById(org.id))!), [usageMonthOf(NOW)])).find((c) => c.meter === 'AI_READS')?.count ?? 0;
  const aiAsked = () => dispatcher.calls.filter((c) => c.phase === 'ai');
  const ledger: LedgerStore = store;
  return { store, ledger, storage, ocr, dispatcher, model, reader, org, user, uploaded, item, aiReads, aiAsked, suggested };
}

describe('MUT-507 slice 6: the inbox AI fallback reads what OCR left empty', () => {
  it('opted in on a paid plan with room: the total is filled by the AI, the read counted once, the suggestion computed again', async () => {
    const t = await setup();
    const { id } = await t.uploaded();
    expect(await t.reader.readOne(id)).toBe('done');
    // The OCR read is done, but the AI read is asked for: the wire keeps reading as pending.
    expect(await t.item(id)).toMatchObject({ readStatus: 'DONE', aiReadStatus: 'PENDING' });
    expect(t.aiAsked()).toEqual([{ id, attempt: 0, phase: 'ai' }]);
    expect(t.suggested).toEqual(['none']);

    expect(await t.reader.readAi(id)).toBe('done');
    const after = await t.item(id);
    expect(after).toMatchObject({ aiReadStatus: 'DONE', aiReadAttempts: 1, aiReadLeaseUntil: null, aiReadFailReason: null, edited: null, version: 1 });
    const fields = effectiveFieldsOf(after);
    // OCR's number and date stay; the AI's money fills the empty group, its net derived.
    expect(fields).toMatchObject({ number: '3381', documentDate: '2026-11-01', currency: 'ILS', grossMinor: FAKE_AI_TOTAL_MINOR, vatMinor: '641', netMinor: '3559', vatRateBasisPoints: 1800 });
    expect((after.read as JsonObject).grossMinor).toMatchObject({ source: 'ai' });
    expect((after.read as JsonObject).rateUnusual).toBe(false);
    // The image came from the OCR service; no categories go with an invoice.
    expect(t.ocr.calls).toEqual(['ocr', 'ai']);
    expect(t.model.calls).toHaveLength(1);
    expect(t.model.calls[0]).toMatchObject({ tier: 'primary', categories: [], receivedOn: '2026-11-05', fallbackCurrency: null, content: { kind: 'image' } });
    expect(await t.aiReads()).toBe(1);
    expect(t.suggested).toEqual(['none', FAKE_AI_TOTAL_MINOR]);
    // One AI read per item, ever.
    expect(await t.reader.readAi(id)).toBe('none');
    expect(await t.store.incomeInvoices.markAiPending(id, NOW)).toBeNull();
  });

  it('is counted once: a retry after a timeout counts nothing more', async () => {
    const t = await setup({ fail: 1 });
    const { id } = await t.uploaded();
    await t.reader.readOne(id);
    expect(await t.reader.readAi(id)).toBe('retry');
    expect(await t.item(id)).toMatchObject({ aiReadStatus: 'PENDING', aiReadAttempts: 1, aiReadLeaseUntil: null });
    expect(await t.aiReads()).toBe(1);
    expect(await t.reader.readAi(id)).toBe('done');
    expect(await t.aiReads()).toBe(1);
    expect(t.model.calls).toHaveLength(2);
    expect(effectiveFieldsOf(await t.item(id)).grossMinor).toBe(FAKE_AI_TOTAL_MINOR);
  });

  it("never overwrites a person's corrections: an edited field keeps their value, and the AI never writes under it", async () => {
    const t = await setup({ page: NO_DATE });
    const { id } = await t.uploaded();
    await t.reader.readOne(id);
    expect(await t.item(id)).toMatchObject({ aiReadStatus: 'PENDING' });
    // The person types the date while the AI read waits; the total is still empty.
    const edited = await t.ledger.incomeInvoices.saveEdited(t.org.id, id, 1, { documentDate: '2026-10-31' }, NOW);
    expect(edited.kind).toBe('updated');
    expect(await t.reader.readAi(id)).toBe('done');
    // Their date stands, so the total filled by Haiku left nothing for Sonnet.
    expect(t.model.calls.map((c) => c.tier)).toEqual(['primary']);
    const after = await t.item(id);
    expect(after.edited).toEqual({ documentDate: '2026-10-31' });
    expect(effectiveFieldsOf(after)).toMatchObject({ documentDate: '2026-10-31', grossMinor: FAKE_AI_TOTAL_MINOR, number: '3381' });
    // The AI's date (the upload day) is never written under the person's.
    expect((after.read as JsonObject).documentDate).toBeNull();
    expect(after.version).toBe(2);
    expect(await t.aiReads()).toBe(1);
  });

  it("a person's money correction keeps the AI out of the money group: with nothing else empty, nothing is sent", async () => {
    const t = await setup();
    const { id } = await t.uploaded();
    await t.reader.readOne(id);
    await t.ledger.incomeInvoices.saveEdited(t.org.id, id, 1, { currency: 'USD', vatMinor: '5000' }, NOW);
    expect(await t.reader.readAi(id)).toBe('skipped');
    expect(await t.item(id)).toMatchObject({ aiReadStatus: 'SKIPPED', aiReadFailReason: 'complete', edited: { currency: 'USD', vatMinor: '5000' } });
    expect(t.model.calls).toHaveLength(0);
    expect(await t.aiReads()).toBe(0);
  });

  it('a person who corrected every empty field leaves the AI nothing to read: no call, nothing counted', async () => {
    const t = await setup();
    const { id } = await t.uploaded();
    await t.reader.readOne(id);
    await t.ledger.incomeInvoices.saveEdited(t.org.id, id, 1, { grossMinor: '1000', currency: 'ILS' }, NOW);
    expect(await t.reader.readAi(id)).toBe('skipped');
    expect(await t.item(id)).toMatchObject({ aiReadStatus: 'SKIPPED', aiReadFailReason: 'complete' });
    expect(t.model.calls).toHaveLength(0);
    expect(await t.aiReads()).toBe(0);
  });

  it('MUT-1647: a Starter plan reads like the paid ones, 3 a week: the model is called and counted, the fourth that week is not asked for', async () => {
    const t = await setup({ tier: null });
    const organization = (await t.store.organizations.getById(t.org.id))!;
    expect((await loadReceiptAiGate(t.store, { organization, uploaderUserId: t.user.id }, NOW, true)).plan).toBe('starter');
    for (let i = 0; i < 3; i += 1) {
      const { id } = await t.uploaded();
      expect(await t.reader.readOne(id)).toBe('done');
      expect(await t.item(id)).toMatchObject({ readStatus: 'DONE', aiReadStatus: 'PENDING' });
      expect(await t.reader.readAi(id)).toBe('done');
    }
    expect(t.model.calls).toHaveLength(3);
    expect(await t.aiReads()).toBe(3);
    const { id: fourth } = await t.uploaded();
    expect(await t.reader.readOne(fourth)).toBe('done');
    expect(await t.item(fourth)).toMatchObject({ readStatus: 'DONE', aiReadStatus: 'NONE' });
    expect(t.model.calls).toHaveLength(3);
    expect(await t.aiReads()).toBe(3);
  });

  it('not opted in: nothing is asked for and nothing is sent', async () => {
    const t = await setup({ optIn: false });
    const { id } = await t.uploaded();
    await t.reader.readOne(id);
    expect((await t.item(id)).aiReadStatus).toBe('NONE');
    expect(t.aiAsked()).toEqual([]);
    expect(t.ocr.calls).toEqual(['ocr']);
  });

  it('at the AI-read cap: nothing is asked for; a cap reached after the ask ends SKIPPED cap, nothing sent', async () => {
    const t = await setup({ tier: 'SOLO' });
    const organization = (await t.store.organizations.getById(t.org.id))!;
    for (let i = 0; i < 99; i += 1) await meterAiRead(t.store, { organization, receiptId: `other-${i}`, detail: 'FILL' }, NOW);
    const { id } = await t.uploaded();
    await t.reader.readOne(id);
    expect((await t.item(id)).aiReadStatus).toBe('PENDING');
    await meterAiRead(t.store, { organization, receiptId: 'other-last', detail: 'FILL' }, NOW);
    expect(await t.reader.readAi(id)).toBe('skipped');
    expect(await t.item(id)).toMatchObject({ aiReadStatus: 'SKIPPED', aiReadFailReason: 'cap' });
    expect(t.model.calls).toHaveLength(0);

    const { id: next } = await t.uploaded();
    await t.reader.readOne(next);
    expect((await t.item(next)).aiReadStatus).toBe('NONE');
  });

  it('an item OCR read whole is never sent; with the fallback off nothing is asked for', async () => {
    const whole = await setup({ page: WHOLE });
    const { id } = await whole.uploaded();
    await whole.reader.readOne(id);
    expect((await whole.item(id)).aiReadStatus).toBe('NONE');
    expect(whole.aiAsked()).toEqual([]);

    const off = await setup({ ai: false });
    const { id: other } = await off.uploaded();
    await off.reader.readOne(other);
    expect((await off.item(other)).aiReadStatus).toBe('NONE');
    expect(await off.reader.readAi(other)).toBe('none');
  });

  it('an item discarded while its AI read waits ends SKIPPED, nothing sent', async () => {
    const t = await setup();
    const { id } = await t.uploaded();
    await t.reader.readOne(id);
    await t.store.incomeInvoices.discard(t.org.id, id, NOW, NOW);
    expect(await t.reader.readAi(id)).toBe('skipped');
    expect((await t.item(id)).aiReadStatus).toBe('SKIPPED');
    expect(t.model.calls).toHaveLength(0);
  });

  it("the read job's task without a phase (Cloud Tasks) runs the AI read of an item waiting for it", async () => {
    const t = await setup();
    const { id } = await t.uploaded();
    await t.reader.readOne(id);
    expect(await t.reader.readOne(id)).toBe('done');
    expect((await t.item(id)).aiReadStatus).toBe('DONE');
  });

  it('the sweep asks again for AI reads whose lease lapsed and gives up on the exhausted', async () => {
    const t = await setup();
    const { id } = await t.uploaded();
    await t.reader.readOne(id);
    t.dispatcher.calls.length = 0;
    expect(await t.reader.sweep()).toMatchObject({ enqueued: 1, failed: 0 });
    expect(t.aiAsked()).toEqual([{ id, attempt: 0, phase: 'ai' }]);
    await t.store.incomeInvoices.claimAiRead(id, new Date(0), 1);
    await t.store.incomeInvoices.claimAiRead(id, new Date(10), 1);
    expect(await t.reader.sweep()).toMatchObject({ failed: 1 });
    expect(await t.item(id)).toMatchObject({ aiReadStatus: 'FAILED', aiReadFailReason: 'exhausted' });
  });
});

describe('MUT-507 slice 6: what the AI fills on an inbox item (pure)', () => {
  const ai = <T>(value: T) => ({ value, source: 'ai' as const, confidence: 0.9 });
  const AI: ReceiptSuggestion = { readerVersion: 'ai-haiku55-1', documentNumber: ai('A-77'), date: ai('2026-11-02'), totalMinor: ai('11800'), currency: ai('ILS'), vatMinor: ai('1800'), vatRateBasisPoints: ai(1800), vendorName: ai('Alpha') };
  const RATES = [1800];

  it('needs the AI while its number, date or total is empty and not corrected by a person', () => {
    expect(INVOICE_AI_FILL_FIELDS).toEqual(['number', 'documentDate', 'grossMinor']);
    expect(invoiceNeedsAi({ read: { number: f('1'), documentDate: f('2026-11-01'), grossMinor: f('100') }, edited: null })).toBe(false);
    expect(invoiceNeedsAi({ read: { number: f('1'), documentDate: f('2026-11-01') }, edited: null })).toBe(true);
    expect(invoiceNeedsAi({ read: { number: f('1'), documentDate: f('2026-11-01') }, edited: { grossMinor: '100' } })).toBe(false);
    // A field the person cleared is theirs: the AI does not fill it.
    expect(invoiceNeedsAi({ read: { number: f('1'), documentDate: f('2026-11-01') }, edited: { grossMinor: null } })).toBe(false);
    // A money field the person corrected keeps the AI out of the whole group: the total is not the AI's to fill.
    expect(invoiceNeedsAi({ read: { number: f('1'), documentDate: f('2026-11-01') }, edited: { currency: 'USD' } })).toBe(false);
    expect(invoiceNeedsAi({ read: { number: f('1') }, edited: { currency: 'USD' } })).toBe(true);
    expect(invoiceNeedsAi({ read: null, edited: null })).toBe(true);
  });

  it('fills only empty fields, maps the receipt fields onto the invoice, and stamps the AI reader version', () => {
    const { read, added } = mergeAiIntoReading({ readerVersion: 'income-invoice-test-1', number: f('3381'), documentDate: null, grossMinor: null, currency: null }, null, AI, RATES);
    expect(added).toEqual(['documentDate', 'currency', 'grossMinor', 'vatMinor', 'vatRateBasisPoints', 'netMinor']);
    expect(read).toMatchObject({ readerVersion: 'ai-haiku55-1', number: f('3381'), documentDate: ai('2026-11-02'), grossMinor: ai('11800'), vatMinor: ai('1800'), netMinor: { value: '10000', source: 'ai' }, rateUnusual: false });
    // Vendor is the business itself on an invoice it issued: never mapped.
    expect(JSON.stringify(read)).not.toContain('Alpha');
  });

  it('nothing to fill: nothing added and the read unchanged', () => {
    const whole = { readerVersion: 'v', number: f('1'), documentDate: f('2026-11-01'), currency: f('ILS'), grossMinor: f('100'), vatMinor: f('15'), netMinor: f('85'), vatRateBasisPoints: f(1800) };
    expect(mergeAiIntoReading(whole, null, AI, RATES)).toEqual({ read: whole, added: [] });
  });

  it('the money group fills only in the same currency, never past a corrected money field or an unsupported currency', () => {
    const usd = { readerVersion: 'v', number: f('1'), currency: f('USD'), vatMinor: f('100') };
    expect(mergeAiIntoReading(usd, null, AI, RATES).added).toEqual(['documentDate']);
    const ils = { readerVersion: 'v', number: f('1'), currency: f('ILS') };
    expect(mergeAiIntoReading(ils, { vatMinor: '5' }, AI, RATES).added).toEqual(['documentDate']);
    const unsupported: ReceiptSuggestion = { readerVersion: 'v', totalMinor: ai('500'), unsupportedCurrency: ai('XYZ') };
    expect(mergeAiIntoReading({ readerVersion: 'v' }, null, unsupported, RATES).added).toEqual([]);
    // An AI total that names no currency was read in the stored one (the model was given it): it fills.
    const noCurrency: ReceiptSuggestion = { readerVersion: 'v', totalMinor: ai('500') };
    expect(mergeAiIntoReading(ils, null, noCurrency, RATES)).toMatchObject({ added: ['grossMinor'], read: { grossMinor: ai('500') } });
  });

  it('keeps net + VAT = gross: AI money that breaks it is not kept, the whole group', () => {
    const printed = { readerVersion: 'v', number: f('1'), documentDate: f('2026-11-01'), currency: f('ILS'), netMinor: f('20000'), vatMinor: f('3600') };
    const { read, added } = mergeAiIntoReading(printed, null, AI, RATES);
    expect(added).toEqual([]);
    expect(read).toEqual(printed);
  });

  it('flags an AI VAT rate that is neither 0 nor the standard rate', () => {
    expect(mergeAiIntoReading({ readerVersion: 'v' }, null, { ...AI, vatRateBasisPoints: ai(1700) }, RATES).read.rateUnusual).toBe(true);
  });
});
