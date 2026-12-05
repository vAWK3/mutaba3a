import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { arabicBankStatement, cardStatement } from '../bank-statements/__tests__/fixtures.js';
import type { StatementWindow } from '../bank-statements/types.js';
import { OcrReadError, type OcrClient, type OcrReadInput, type OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { hardCapOf } from '../usage/caps.js';
import { usageMonthOf } from '../usage/month.js';
import { businessOf, issuingHarness, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-791: a statement uploaded, read in the background two pages at a time (AC3), its rows and the rows it couldn't
 * read returned (AC1, AC2). Nothing becomes an income or an expense. Statement text never reaches the log.
 */

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% statement ${tag}\n%%EOF`);

/** Serves a statement window by window, the way the OCR service does with X-First-Page. */
class WindowedOcr implements OcrClient {
  readonly asked: number[] = [];
  fail: ((firstPage: number) => Error | null) | null = null;
  constructor(private readonly pages: StatementWindow['lines'], private readonly total: number) {}

  async read(input: OcrReadInput): Promise<OcrResult> {
    const first = input.firstPage ?? 1;
    this.asked.push(first);
    const failure = this.fail?.(first);
    if (failure) throw failure;
    const last = Math.min(this.total, first + 1);
    const lines = this.pages.filter((l) => (l.page ?? 1) >= first && (l.page ?? 1) <= last);
    return { engine: 'pdf-text', lines: [...lines], pages: last - first + 1, pageTotal: this.total };
  }
}

/** The card fixture spread over 4 pages: its two pages, then two of nothing but terms. */
function fourPageCard(): StatementWindow['lines'] {
  const terms = (page: number) => ({ text: 'תנאי האשראי וריבית שנתית לפי חוק אשראי הוגן', conf: 1, box: [300, 20, 560, 30] as [number, number, number, number], page });
  return [...cardStatement().lines, terms(3), terms(4)];
}

function harness(ocr: OcrClient, options: { starter?: boolean } = {}) {
  const storage = new MemoryAttachmentStorage();
  const dispatcher = new InlineDispatcher();
  const logs: string[] = [];
  const h = issuingHarness({
    ...(options.starter ? { store: new MemoryLedgerStore({ starterPlan: true }) } : {}),
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr, dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    logger: pino({ level: 'debug' }, { write: (line: string) => void logs.push(line) }),
  });
  return { h, storage, dispatcher, logs };
}

async function signedIn(h: AccountantHarness) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  return { owner, on: owner.on(profileId), profileId };
}

const upload = (h: AccountantHarness, on: Record<string, string>, body: Uint8Array, type = 'application/pdf') =>
  h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': type }, body });

describe('reading an uploaded statement (MUT-791)', () => {
  it('AC1, AC3: reads a 4-page statement two pages at a time, then returns its rows', async () => {
    const ocr = new WindowedOcr(fourPageCard(), 4);
    const { h, dispatcher, storage } = harness(ocr);
    const { on } = await signedIn(h);

    const res = await upload(h, on, PDF('a'));
    expect(res.status, await res.clone().text()).toBe(202);
    const started = await read(res);
    expect(started).toMatchObject({ status: 'PENDING', pagesDone: 0, pagesTotal: null, reading: null });
    expect(storage.objects.size).toBe(1);

    await dispatcher.idle();
    expect(ocr.asked).toEqual([1, 3]);
    const done = await read(await h.app.request(`/v1/bank-statements/reads/${started.id}`, { headers: on }));
    expect(done).toMatchObject({ status: 'DONE', pagesDone: 4, pagesTotal: 4 });
    expect(done.reading).toMatchObject({ kind: 'card', accountTail: '1234', currency: 'ILS', unreadable: [] });
    expect(done.reading.transactions).toHaveLength(6);
    expect(done.reading.checks.every((c: { matches: boolean }) => c.matches)).toBe(true);
  });

  it('AC3: shows the pages read so far while it reads', async () => {
    const ocr = new WindowedOcr(fourPageCard(), 4);
    const { h, dispatcher } = harness(ocr);
    const { on } = await signedIn(h);
    // The second window waits until the test has looked.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read2 = ocr.read.bind(ocr);
    ocr.read = async (input) => {
      if ((input.firstPage ?? 1) === 3) await gate;
      return read2(input);
    };
    const started = await read(await upload(h, on, PDF('b')));
    await new Promise((r) => setTimeout(r, 20));
    const midway = await read(await h.app.request(`/v1/bank-statements/reads/${started.id}`, { headers: on }));
    expect(midway).toMatchObject({ status: 'PENDING', pagesDone: 2, pagesTotal: 4, reading: null });
    release();
    await dispatcher.idle();
  });

  it('the same file again is the same read, and is not a second scan', async () => {
    const { h, dispatcher, storage } = harness(new WindowedOcr(arabicBankStatement().lines, 1));
    const { on } = await signedIn(h);
    const first = await read(await upload(h, on, PDF('same')));
    await dispatcher.idle();
    const again = await upload(h, on, PDF('same'));
    expect(again.status).toBe(200);
    expect((await read(again)).id).toBe(first.id);
    expect(storage.objects.size).toBe(1);
  });

  it('a window that times out leaves the read waiting at the pages it has; one the reader can’t read fails it with its code', async () => {
    const ocr = new WindowedOcr(fourPageCard(), 4);
    ocr.fail = (first) => (first === 3 ? new OcrReadError('timeout') : null);
    const { h, dispatcher } = harness(ocr);
    const { on } = await signedIn(h);
    const started = await read(await upload(h, on, PDF('c')));
    await dispatcher.idle();
    // The retry is Cloud Tasks' or the sweep's (job.test.ts); here the read waits, its first window kept.
    expect(await read(await h.app.request(`/v1/bank-statements/reads/${started.id}`, { headers: on }))).toMatchObject({ status: 'PENDING', pagesDone: 2, pagesTotal: 4 });

    const bad = new WindowedOcr(fourPageCard(), 4);
    bad.fail = () => new OcrReadError('unreadable');
    const second = harness(bad);
    const w = await signedIn(second.h);
    const failed = await read(await upload(second.h, w.on, PDF('d')));
    await second.dispatcher.idle();
    expect(await read(await second.h.app.request(`/v1/bank-statements/reads/${failed.id}`, { headers: w.on }))).toMatchObject({ status: 'FAILED', failReason: 'unreadable', reading: null });
  });

  it('never logs a word or an amount from the statement', async () => {
    const { h, dispatcher, logs } = harness(new WindowedOcr(fourPageCard(), 4));
    const { on } = await signedIn(h);
    await upload(h, on, PDF('e'));
    await dispatcher.idle();
    const all = logs.join('\n');
    for (const secret of ['CLOUD HOSTING', 'מאפיית', '39.80', '84.20', 'AMSTERDAM']) expect(all).not.toContain(secret);
    // The card's last four digits, as a whole token: a bare '1234' also turns up inside a log line's epoch time or a
    // random UUID segment now and then, which made this test flake.
    expect(all).not.toMatch(/(?<![\w-])1234(?![\w-])/);
    expect(all).toContain('statement read');
  });

  it('refuses a file that is not a PDF or a photo', async () => {
    const { h } = harness(new WindowedOcr([], 1));
    const { on } = await signedIn(h);
    const res = await upload(h, on, new TextEncoder().encode('date,amount\n01/10/26,12.00'), 'text/csv');
    expect(res.status).toBe(422);
  });

  it('is another profile’s to see only on that profile', async () => {
    const { h, dispatcher } = harness(new WindowedOcr(arabicBankStatement().lines, 1));
    const a = await signedIn(h);
    const started = await read(await upload(h, a.on, PDF('f')));
    await dispatcher.idle();
    const b = await signedIn(h);
    expect((await h.app.request(`/v1/bank-statements/reads/${started.id}`, { headers: b.on })).status).toBe(404);
  });
});

describe('the list (MUT-793)', () => {
  it('lists the profile’s reads newest first, with kind, tail and row count, and none of another profile’s', async () => {
    const { h, dispatcher } = harness(new WindowedOcr(arabicBankStatement().lines, 1));
    const a = await signedIn(h);
    expect((await read(await h.app.request('/v1/bank-statements/reads', { headers: a.on }))).items).toEqual([]);
    const first = await read(await upload(h, a.on, PDF('l1')));
    await dispatcher.idle();
    const second = await read(await upload(h, a.on, PDF('l2')));
    await dispatcher.idle();
    const b = await signedIn(h);
    const listed = await read(await h.app.request('/v1/bank-statements/reads', { headers: a.on }));
    expect(listed.items.map((x: { id: string }) => x.id).sort()).toEqual([first.id, second.id].sort());
    expect(listed.items[0]).toMatchObject({ status: 'DONE', kind: 'bank', pagesDone: 1 });
    expect(typeof listed.items[0].rows).toBe('number');
    expect((await read(await h.app.request('/v1/bank-statements/reads', { headers: b.on }))).items).toEqual([]);
  });
});

describe('the file is not kept (MUT-790 non-functional)', () => {
  it('DELETE removes the read and its file now', async () => {
    const { h, dispatcher, storage } = harness(new WindowedOcr(arabicBankStatement().lines, 1));
    const { on } = await signedIn(h);
    const started = await read(await upload(h, on, PDF('g')));
    await dispatcher.idle();
    expect((await h.app.request(`/v1/bank-statements/reads/${started.id}`, { method: 'DELETE', headers: on })).status).toBe(204);
    expect(storage.objects.size).toBe(0);
    expect((await h.app.request(`/v1/bank-statements/reads/${started.id}`, { headers: on })).status).toBe(404);
  });
});

describe('plan caps (Basel 2026-11-29: one read is one scan)', () => {
  it('on Starter, a read past the month’s scans is 409 PLAN_LIMIT and nothing is stored', async () => {
    const { h, storage } = harness(new WindowedOcr(arabicBankStatement().lines, 1), { starter: true });
    const { owner, on } = await signedIn(h);
    const cap = hardCapOf('starter', 'SCANS')!;
    const store = h.store as MemoryLedgerStore;
    for (let i = 0; i < cap; i++) {
      await store.usage.record(
        { subjectKey: `user:${owner.userId}`, plan: 'starter', door: 'PORTAL', actorUserId: owner.userId, occurredAt: h.now(), month: usageMonthOf(h.now()), organizationId: null, kind: 'SCAN', detail: 'LIBRARY', entityKey: `seed-${i}` },
        null,
      );
    }
    const refused = await upload(h, on, PDF('cap'));
    expect(refused.status).toBe(409);
    expect((await read(refused)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'scans', used: cap, cap } });
    expect(storage.objects.size).toBe(0);
  });

  it('a read counts one scan', async () => {
    const { h, dispatcher } = harness(new WindowedOcr(arabicBankStatement().lines, 1), { starter: true });
    const { owner, on } = await signedIn(h);
    expect((await upload(h, on, PDF('one'))).status).toBe(202);
    await dispatcher.idle();
    const store = h.store as MemoryLedgerStore;
    const counters = await store.usage.countersFor(`user:${owner.userId}`, [usageMonthOf(h.now())]);
    expect(counters.find((c) => c.meter === 'SCANS')?.count).toBe(1);
  });
});

