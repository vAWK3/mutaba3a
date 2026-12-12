import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../../attachments/storage.js';
import { receipt } from '../../receipts/extract/__tests__/fixtures.js';
import type { OcrLine } from '../../receipts/extract/types.js';
import type { OcrClient } from '../../receipts/ocr-client.js';
import type { ReadDispatcher } from '../../receipts/reading/dispatcher.js';
import { createReceiptReader } from '../../receipts/reading/reader.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { fileEmailedCheque } from '../intake.js';

/**
 * MUT-1483 (epic MUT-1401): a document that arrived by email and reads as a cheque is filed by its direction (To confirm,
 * the Out side, or unsorted) instead of as an expense receipt; anything else, and any upload, reads as before. Nothing
 * creates money here. Synthetic cheques only.
 */
const USER = '00000000-0000-4000-8000-0000000000b1';
const AT = new Date('2026-12-12T08:40:40Z');
const ACCOUNT = '123456789';
const line = (text: string, y: number): OcrLine => ({ text, conf: 0.95, box: [0, y, 400, y + 20] });
const chequeLines = (drawer: string, account = ACCOUNT): OcrLine[] => [
  line('שיק', 5),
  line(drawer, 30),
  line('תאריך 15/01/2027', 60),
  line('לפקודת סמיר חדאד', 90),
  line('₪ 1,250.00', 120),
  line(`⑈00001234⑈ 12 ⑆ 345 ⑆ ${account}⑈ 01`, 300),
];

async function harness(options: { lines: OcrLine[]; cheques?: boolean; thresholds?: { issued: number; received: number } }) {
  const store = new MemoryLedgerStore();
  const org = await store.organizations.create({ name: 'Studio Levy', slug: `chq-${Math.random().toString(36).slice(2, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const storage = new MemoryAttachmentStorage();
  const logs: string[] = [];
  const logger = pino({ level: 'debug' }, { write: (l: string) => void logs.push(l) });
  const ocr: OcrClient = { read: async () => ({ engine: 'test', lines: options.lines, pages: 1 }) };
  const dispatcher: ReadDispatcher = { enqueue: async () => {} };
  const filed: string[] = [];
  const deps = { store, storage, now: () => AT, onFiled: (e: { direction: string }) => void filed.push(e.direction), ...(options.thresholds ? { thresholds: options.thresholds } : {}) };
  const reader = createReceiptReader({
    store, storage, ocr, dispatcher, logger, now: () => AT,
    chequeIntake: options.cheques === false ? null : (r, lines, bytes) => fileEmailedCheque(deps, r, lines, bytes),
  });
  async function arrive(source: 'EMAIL' | 'UPLOAD' = 'EMAIL') {
    const created = await store.expenseReceipts.create({ organizationId: org.id, expenseId: null, filename: 'cheque.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-12-12', uploadedByUserId: USER, requestId: null }, AT);
    storage.put(created.storageKey, { sizeBytes: 4, contentType: 'application/pdf' }, new Uint8Array([1, 2, 3, 4]));
    await store.expenseReceipts.complete(org.id, created.id, AT, 'PENDING');
    // The email pipeline stamps the source in its own insert; the memory store's row is set the same way here.
    (store as unknown as { expReceipts: Map<string, { source?: string }> }).expReceipts.get(created.id)!.source = source;
    return created.id;
  }
  const intakes = (classes?: Array<'CHEQUE_RECEIVED' | 'CHEQUE_ISSUED' | 'UNSORTED'>) => store.chequeIntakes.listPending(org.id, classes ? { classifiedAs: classes } : {}, 50);
  return { store, org, reader, arrive, intakes, deps, logs, storage, filed };
}

describe('MUT-1483: an emailed cheque is filed by its direction', () => {
  it('somebody else’s cheque: RECEIVED, kept To confirm with the read fields and its document; no money, no receipt', async () => {
    const h = await harness({ lines: chequeLines('דוד לוי בע"מ') });
    const id = await h.arrive();
    expect(await h.reader.readOne(id)).toBe('done');
    const [intake, ...rest] = await h.intakes();
    expect(rest).toEqual([]);
    expect(intake).toMatchObject({ classifiedAs: 'CHEQUE_RECEIVED', status: 'PENDING', receiptId: id, receivedOn: '2026-12-12', paymentAccountId: null });
    expect(h.filed).toEqual(['received']);
    expect(intake!.fields.account?.value).toBe(ACCOUNT);
    expect(intake!.fields.amountMinor?.value).toBe('125000');
    expect(intake!.fields.date?.value).toBe('2027-01-15');
    // The receipt left To review; the document is kept as the cheque's own attachment.
    expect((await h.store.expenseReceipts.getById(h.org.id, id))?.deletedAt).not.toBeNull();
    expect(await h.store.attachments.getById(h.org.id, intake!.imageFileId!)).toMatchObject({ status: 'READY', mimeType: 'application/pdf' });
    // Nothing creates money before the confirm.
    expect((await h.store.cheques.list(h.org.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
    expect((await h.store.payments.list(h.org.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
  });

  it('a cheque of the profile’s own bank account: ISSUED, kept for the Out side with the matched account, no customer suggested', async () => {
    const h = await harness({ lines: chequeLines('Someone') });
    const account = await h.store.paymentAccounts.create({ organizationId: h.org.id, kind: 'BANK', label: null, tail: '6789', bankCode: '12', currency: 'ILS', isDefault: true, createdByUserId: null }, AT);
    await h.reader.readOne(await h.arrive());
    const [intake] = await h.intakes(['CHEQUE_ISSUED']);
    expect(intake).toMatchObject({ classifiedAs: 'CHEQUE_ISSUED', paymentAccountId: account.id, customerId: null, receivableId: null });
    expect(await h.intakes(['CHEQUE_RECEIVED', 'UNSORTED'])).toEqual([]);
  });

  it('a drawer that only partly matches the profile’s name: UNSORTED, for the person to sort', async () => {
    const h = await harness({ lines: chequeLines('Studio Levy Design') });
    await h.reader.readOne(await h.arrive());
    expect((await h.intakes())[0]).toMatchObject({ classifiedAs: 'UNSORTED' });
  });

  it('the thresholds are config: a received line of 0 leaves a no-match cheque unsorted', async () => {
    const h = await harness({ lines: chequeLines('דוד לוי בע"מ'), thresholds: { issued: 0.95, received: 0.1 } });
    await h.reader.readOne(await h.arrive());
    // No match at all scores 0: under any `received` above 0 it is somebody else's; at `received` 0 it is no longer under it.
    expect((await h.intakes())[0]!.classifiedAs).toBe('CHEQUE_RECEIVED');
    const strict = await harness({ lines: chequeLines('דוד לוי בע"מ'), thresholds: { issued: 0.95, received: 0 } });
    await strict.reader.readOne(await strict.arrive());
    expect((await strict.intakes())[0]!.classifiedAs).toBe('UNSORTED');
  });

  it('a repeat for the same document files one intake', async () => {
    const h = await harness({ lines: chequeLines('דוד לוי בע"מ') });
    const id = await h.arrive();
    const row = (await h.store.expenseReceipts.getById(h.org.id, id))!;
    expect(await fileEmailedCheque(h.deps, row, chequeLines('דוד לוי בע"מ'), new Uint8Array([1]))).toBe(true);
    expect(await fileEmailedCheque(h.deps, row, chequeLines('דוד לוי בע"מ'), new Uint8Array([1]))).toBe(true);
    expect(await h.intakes()).toHaveLength(1);
    expect(h.filed).toEqual(['received']);
  });

  it('a document that is not a cheque reads as a receipt, unchanged', async () => {
    const h = await harness({ lines: receipt(['חנות הכלים', 'תאריך: 09/12/2026', 'סה"כ ₪200.00']) });
    const id = await h.arrive();
    expect(await h.reader.readOne(id)).toBe('done');
    expect(await h.intakes()).toEqual([]);
    const r = await h.store.expenseReceipts.getById(h.org.id, id);
    expect(r?.deletedAt).toBeNull();
    expect(r?.suggested?.totalMinor?.value).toBe('20000');
  });

  it('CHEQUES off: a cheque by email stays an expense receipt as today', async () => {
    const h = await harness({ lines: chequeLines('דוד לוי בע"מ'), cheques: false });
    const id = await h.arrive();
    await h.reader.readOne(id);
    expect(await h.intakes()).toEqual([]);
    expect((await h.store.expenseReceipts.getById(h.org.id, id))?.deletedAt).toBeNull();
  });

  it('an upload is never filed as an emailed cheque (a person sends a cheque through the cheque photo)', async () => {
    const h = await harness({ lines: chequeLines('דוד לוי בע"מ') });
    const id = await h.arrive('UPLOAD');
    await h.reader.readOne(id);
    expect(await h.intakes()).toEqual([]);
    expect((await h.store.expenseReceipts.getById(h.org.id, id))?.deletedAt).toBeNull();
  });

  it('never logs a field or an account number, nor puts one in the audit trail', async () => {
    const h = await harness({ lines: chequeLines('דוד לוי בע"מ') });
    const audits: string[] = [];
    const append = h.store.audit.append.bind(h.store.audit);
    h.store.audit.append = async (event) => {
      audits.push(JSON.stringify(event));
      return append(event);
    };
    await h.reader.readOne(await h.arrive());
    expect(audits.some((a) => a.includes('cheque_intake.filed'))).toBe(true);
    for (const text of [...audits, ...h.logs]) {
      expect(text).not.toContain(ACCOUNT);
      expect(text).not.toContain('00001234');
    }
  });
});
