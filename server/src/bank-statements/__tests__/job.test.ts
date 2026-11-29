import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../../attachments/storage.js';
import { businessOf, issuingHarness, person, read } from '../../__tests__/helpers/accountants.js';
import { OcrReadError, type OcrClient, type OcrReadInput, type OcrResult } from '../../receipts/ocr-client.js';
import type { MemoryLedgerStore } from '../../repositories/memory.js';
import { createStatementReader, MAX_STATEMENT_ROWS, MAX_WINDOW_ATTEMPTS, STATEMENT_RETENTION_MS, WINDOW_GIVE_UP_MS } from '../job.js';
import { cardStatement } from './fixtures.js';

/**
 * MUT-791: the read job on its own: one window per run, a retry keeps the windows already read, a window tried too
 * often fails the read, and the sweep asks again and deletes expired reads with their files.
 */

class Ocr implements OcrClient {
  readonly asked: number[] = [];
  fail: (first: number, call: number) => Error | null = () => null;
  constructor(private readonly respond: (first: number) => OcrResult) {}
  async read(input: OcrReadInput): Promise<OcrResult> {
    const first = input.firstPage ?? 1;
    this.asked.push(first);
    const failure = this.fail(first, this.asked.length);
    if (failure) throw failure;
    return this.respond(first);
  }
}

/** Four pages: the card fixture's two, then two blank ones. */
const fourPages = (first: number): OcrResult => ({
  engine: 'pdf-text',
  lines: cardStatement().lines.filter((l) => (l.page ?? 1) >= first && (l.page ?? 1) <= first + 1),
  pages: 2,
  pageTotal: 4,
});

async function setup(respond: (first: number) => OcrResult) {
  const storage = new MemoryAttachmentStorage();
  const asked: Array<[string, number]> = [];
  const h = issuingHarness({
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr: new Ocr(respond), dispatcher: { enqueue: async () => undefined } },
    // The app only queues; the test runs the reader itself.
    bankStatements: { dispatcher: { enqueue: async (id, step) => void asked.push([id, step]) } },
  });
  const owner = await person(h);
  const on = owner.on(await businessOf(h, owner, 'Barmajiyat'));
  const res = await h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: new TextEncoder().encode(`%PDF-1.4\n% ${Math.random()}\n%%EOF`) });
  expect(res.status, await res.clone().text()).toBe(202);
  const readId = (await read(res)).id as string;
  const ocr = new Ocr(respond);
  const store = h.store as MemoryLedgerStore;
  const reader = createStatementReader({ store, storage, ocr, dispatcher: { enqueue: async (id, step) => void asked.push([id, step]) }, logger: pino({ level: 'silent' }), now: h.now });
  return { h, store, storage, reader, ocr, readId, asked, on };
}

describe('the statement read job (MUT-791)', () => {
  it('reads one window per run and asks for the next; the last run ends it DONE', async () => {
    const w = await setup(fourPages);
    expect(await w.reader.readOne(w.readId)).toBe('window');
    expect(w.asked.at(-1)).toEqual([w.readId, 20]);
    expect(await w.reader.readOne(w.readId)).toBe('done');
    expect(w.ocr.asked).toEqual([1, 3]);
    const done = await read(await w.h.app.request(`/v1/bank-statements/reads/${w.readId}`, { headers: w.on }));
    expect(done).toMatchObject({ status: 'DONE', pagesDone: 4 });
    expect(done.reading.transactions).toHaveLength(6);
  });

  it('a timed-out window is read again, from where it stopped', async () => {
    const w = await setup(fourPages);
    w.ocr.fail = (first, call) => (first === 3 && call === 2 ? new OcrReadError('timeout') : null);
    expect(await w.reader.readOne(w.readId)).toBe('window');
    expect(await w.reader.readOne(w.readId)).toBe('retry');
    expect(await w.reader.readOne(w.readId)).toBe('done');
    expect(w.ocr.asked).toEqual([1, 3, 3]);
  });

  it(`a window tried ${MAX_WINDOW_ATTEMPTS} times fails the read (exhausted)`, async () => {
    const w = await setup(fourPages);
    w.ocr.fail = () => new OcrReadError('unavailable');
    for (let i = 0; i < MAX_WINDOW_ATTEMPTS; i++) expect(await w.reader.readOne(w.readId)).toBe('retry');
    expect(await w.reader.readOne(w.readId)).toBe('failed');
    const failed = await read(await w.h.app.request(`/v1/bank-statements/reads/${w.readId}`, { headers: w.on }));
    expect(failed).toMatchObject({ status: 'FAILED', failReason: 'exhausted' });
  });

  it('the sweep gives up on a window claimed longer than 30 minutes ago, and asks again for the rest', async () => {
    const w = await setup(fourPages);
    w.ocr.fail = () => new OcrReadError('timeout');
    expect(await w.reader.readOne(w.readId)).toBe('retry');
    expect((await w.reader.sweep()).enqueued).toBe(1);
    w.h.setNow(new Date(w.h.now().getTime() + WINDOW_GIVE_UP_MS + 1));
    expect((await w.reader.sweep()).failed).toBe(1);
  });

  it('the sweep deletes a read and its file 7 days after the upload', async () => {
    const w = await setup(fourPages);
    expect(w.storage.objects.size).toBe(1);
    w.h.setNow(new Date(w.h.now().getTime() + STATEMENT_RETENTION_MS + 1));
    expect((await w.reader.sweep()).expired).toBe(1);
    expect(w.storage.objects.size).toBe(0);
    expect((await w.h.app.request(`/v1/bank-statements/reads/${w.readId}`, { headers: w.on })).status).toBe(404);
  });

  it(`a statement of more than ${MAX_STATEMENT_ROWS} rows is refused`, async () => {
    const rows = Array.from({ length: MAX_STATEMENT_ROWS + 1 }, (_, i) => `01/10/2026 Shop ${i} 1.00`);
    const w = await setup(() => ({ engine: 'pdf-text', lines: [], pdfText: ['Visa card ending 4444 ILS', 'Date Merchant Charge amount', ...rows].join('\n'), pages: 1, pageTotal: 1 }));
    expect(await w.reader.readOne(w.readId)).toBe('failed');
    expect(await read(await w.h.app.request(`/v1/bank-statements/reads/${w.readId}`, { headers: w.on }))).toMatchObject({ status: 'FAILED', failReason: 'too_many_rows' });
  });

  it('an OCR service from before MUT-791 (no page total) reads its one window as the whole file', async () => {
    const w = await setup((first) => ({ engine: 'pdf-text', lines: [...cardStatement().lines], pages: 2, ...(first > 1 ? { pageTotal: 9 } : {}) }));
    expect(await w.reader.readOne(w.readId)).toBe('done');
    expect(w.ocr.asked).toEqual([1]);
  });
});
