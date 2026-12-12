import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { englishBankText } from '../bank-statements/__tests__/fixtures.js';
import { createStatementReader } from '../bank-statements/job.js';
import { STATEMENT_RETENTION_MS, statementThumbnailKey } from '../bank-statements/retention.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { RenderInWorker } from '../receipts/thumbnails/sandbox.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { businessOf, idem, issuingHarness, person, read, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-1495 (epic MUT-1493, ADR-510): a confirmed statement is kept until the person deletes it, with its period and
 * total on the list, its file and thumbnail behind short-lived links, and nothing of it in a log.
 */

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% statement ${tag}\n%%EOF`);
const DAY_MS = 24 * 60 * 60_000;

class TextOcr implements OcrClient {
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [], pdfText: englishBankText().pdfText ?? null, pages: 1, pageTotal: 1 } as OcrResult;
  }
}

function harness(render: RenderInWorker | null = null) {
  const dispatcher = new InlineDispatcher();
  const storage = new MemoryAttachmentStorage();
  const logs: string[] = [];
  const logger = pino({ level: 'debug' }, { write: (line: string) => void logs.push(line) });
  const ocr = new TextOcr();
  const h = issuingHarness({
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr, dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    ...(render ? { receiptThumbnails: { dispatcher: { enqueue: async () => undefined }, render } } : {}),
    logger,
  });
  const reader = createStatementReader({ store: h.store, storage, ocr, dispatcher: new InlineDispatcher(), logger, now: h.now });
  return { h, dispatcher, storage, logs, reader };
}

const upload = (h: AccountantHarness, on: Record<string, string>, tag: string) =>
  h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: PDF(tag) });
const get = (h: AccountantHarness, on: Record<string, string>, path: string) => h.app.request(`/v1/bank-statements/reads${path}`, { headers: on });
const confirm = (h: AccountantHarness, on: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}/confirm`, { method: 'POST', headers: { ...on, ...idem() } });
const undo = (h: AccountantHarness, on: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}/confirm/undo`, { method: 'POST', headers: { ...on, ...idem() } });
const del = (h: AccountantHarness, on: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}`, { method: 'DELETE', headers: on });

async function opened(render: RenderInWorker | null = null) {
  const w = harness(render);
  const owner = await person(w.h);
  const profileId = await businessOf(w.h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const first = await read(await upload(w.h, on, 'a'));
  await w.dispatcher.idle();
  return { ...w, owner, profileId, on, id: first.id as string };
}

const webp = new Uint8Array([82, 73, 70, 70]);
const rendersOnce = () => {
  const calls = { n: 0 };
  const render: RenderInWorker = async () => {
    calls.n += 1;
    return { kind: 'READY', webp, width: 340, height: 480 };
  };
  return { calls, render };
};

describe('keeping a confirmed statement (ADR-510)', () => {
  it('Confirm keeps the file; a week later the sweep deletes the unconfirmed read and skips the confirmed one', async () => {
    const { h, on, id, storage, reader } = await opened();
    const second = await read(await upload(h, on, 'b'));
    expect(storage.objects.size).toBe(2);
    expect((await confirm(h, on, id)).status).toBe(200);
    // The file stays after Confirm, and the read has no expiry.
    expect(storage.objects.size).toBe(2);
    expect((await read(await get(h, on, `/${id}`))).expiresAt).toBeNull();

    h.setNow(new Date(h.now().getTime() + 8 * DAY_MS));
    expect((await reader.sweep()).expired).toBe(1);
    expect((await get(h, on, `/${second.id}`)).status).toBe(404);
    expect((await get(h, on, `/${id}`)).status).toBe(200);
    expect(storage.objects.size).toBe(1);
    // Well past 7 days, and listed with its file.
    h.setNow(new Date(h.now().getTime() + 12 * DAY_MS));
    expect((await reader.sweep()).expired).toBe(0);
    const listed = await read(await get(h, on, ''));
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).toMatchObject({ id, status: 'CONFIRMED', expiresAt: null, hasFile: true });
  });

  it('an unconfirmed read still expires at 7 days and says when', async () => {
    const { h, on, id } = await opened();
    const doc = await read(await get(h, on, `/${id}`));
    expect(new Date(doc.expiresAt).getTime() - h.now().getTime()).toBe(STATEMENT_RETENTION_MS);
  });

  it('the same statement uploaded again opens the confirmed read, not a second one', async () => {
    const { h, on, id } = await opened();
    await confirm(h, on, id);
    h.setNow(new Date(h.now().getTime() + 30 * DAY_MS));
    const again = await upload(h, on, 'a');
    expect(again.status).toBe(200);
    expect((await read(again)).id).toBe(id);
  });

  it('Undo after Confirm still works and gives the read its 7 days again', async () => {
    const { h, on, id } = await opened();
    await confirm(h, on, id);
    h.setNow(new Date(h.now().getTime() + 2 * DAY_MS));
    const res = await undo(h, on, id);
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    expect(body.status).toBe('REVIEW');
    expect(new Date(body.expiresAt).getTime() - h.now().getTime()).toBe(STATEMENT_RETENTION_MS);
    expect((await confirm(h, on, id)).status).toBe(200);
  });
});

describe('the list carries period, total, currency and hasFile', () => {
  it('shows them once DONE, kept after Confirm', async () => {
    const { h, on, id } = await opened();
    const doc: Loose = await read(await get(h, on, `/${id}`));
    const rows = doc.reading.transactions as Loose[];
    const dates = rows.map((r) => r.date as string).sort();
    const currency = doc.reading.currency ?? rows[0].currency;
    const total = rows.filter((r) => r.currency === currency).reduce((s, r) => s + BigInt(r.amountMinor), 0n).toString();
    const expected = { periodFrom: dates[0], periodTo: dates[dates.length - 1], total, currency, hasFile: true };
    expect(doc).toMatchObject(expected);
    const [item] = (await read(await get(h, on, ''))).items;
    expect(item).toMatchObject(expected);
    expect(item.periodFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await confirm(h, on, id);
    expect((await read(await get(h, on, ''))).items[0]).toMatchObject(expected);
  });

  it('is empty while the read is still reading', async () => {
    const { h, on } = await (async () => {
      const w = harness();
      const owner = await person(w.h);
      const profileId = await businessOf(w.h, owner, 'Barmajiyat');
      return { h: w.h, on: owner.on(profileId) };
    })();
    const started = await read(await upload(h, on, 'p'));
    expect(started).toMatchObject({ periodFrom: null, periodTo: null, total: null, currency: null, hasFile: true });
  });
});

describe('the file and the thumbnail (links, never bytes)', () => {
  it('GET …/file answers a short-lived signed link to the file, only on the profile that owns it', async () => {
    const { h, on, id, owner, storage } = await opened();
    const res = await get(h, on, `/${id}/file`);
    expect(res.status, await res.clone().text()).toBe(200);
    const link = await read(res);
    expect(link).toMatchObject({ mimeType: 'application/pdf', url: expect.stringContaining('memory://download/') });
    expect(new Date(link.expiresAt).getTime() - h.now().getTime()).toBe(300_000);
    expect(storage.objects.size).toBe(1);
    // Another profile's person gets nothing.
    const other = await businessOf(h, owner, 'Elsewhere');
    expect((await get(h, owner.on(other), `/${id}/file`)).status).toBe(404);
    expect((await h.app.request(`/v1/bank-statements/reads/${id}/file`)).status).toBe(401);
  });

  it('404 FILE_GONE once the file is not stored (a statement confirmed before the change)', async () => {
    const { h, on, id, profileId } = await opened();
    const store = h.store as MemoryLedgerStore;
    const record = (await store.bankStatementReads.get(profileId, id))!;
    await store.bankStatementReads.fileRemoved(profileId, id, record.storageKey!);
    const res = await get(h, on, `/${id}/file`);
    expect(res.status).toBe(404);
    expect((await read(res)).error.details.reason).toBe('FILE_GONE');
    expect((await get(h, on, `/${id}/thumbnail`)).status).toBe(404);
    expect((await read(await get(h, on, `/${id}`))).hasFile).toBe(false);
  });

  it('the thumbnail is drawn once, kept beside the file, and gone with it', async () => {
    const { calls, render } = rendersOnce();
    const { h, on, id, storage, profileId } = await opened(render);
    const first = await read(await get(h, on, `/${id}/thumbnail`));
    expect(first).toMatchObject({ mimeType: 'image/webp', url: expect.stringContaining('.thumb.webp') });
    await get(h, on, `/${id}/thumbnail`);
    expect(calls.n).toBe(1);
    const key = (await (h.store as MemoryLedgerStore).bankStatementReads.get(profileId, id))!.storageKey!;
    expect(storage.objects.has(statementThumbnailKey(key))).toBe(true);
    await confirm(h, on, id);
    expect((await del(h, on, id)).status).toBe(204);
    expect(storage.objects.size).toBe(0);
  });

  it('404 THUMBNAIL_UNAVAILABLE when this server draws none, or the file can’t be drawn', async () => {
    const none = await opened();
    const res = await get(none.h, none.on, `/${none.id}/thumbnail`);
    expect(res.status).toBe(404);
    expect((await read(res)).error.details.reason).toBe('THUMBNAIL_UNAVAILABLE');
    const failing = await opened(async () => ({ kind: 'FAILED', code: 'render' }));
    expect((await read(await get(failing.h, failing.on, `/${failing.id}/thumbnail`))).error.details.reason).toBe('THUMBNAIL_UNAVAILABLE');
  });

  it('neither the file’s key, its link nor its bytes reach a log', async () => {
    const { calls, render } = rendersOnce();
    const { h, on, id, logs, reader, profileId } = await opened(render);
    await get(h, on, `/${id}/file`);
    await get(h, on, `/${id}/thumbnail`);
    await confirm(h, on, id);
    await reader.sweep();
    await del(h, on, id);
    expect(calls.n).toBe(1);
    const joined = logs.join('\n');
    expect(joined).not.toContain('memory://');
    expect(joined).not.toContain(`org/${profileId}/statements`);
    expect(joined).not.toContain('%PDF');
  });
});

describe('deleting at any time', () => {
  it('DELETE removes a confirmed read, its file and its rows; the entries made from it stay', async () => {
    const { h, on, id, storage } = await opened();
    await confirm(h, on, id);
    expect((await del(h, on, id)).status).toBe(204);
    expect(storage.objects.size).toBe(0);
    expect((await get(h, on, `/${id}`)).status).toBe(404);
    expect((await read(await get(h, on, ''))).items).toEqual([]);
    const expenses = (await read(await h.app.request('/v1/expenses', { headers: on }))).items as Loose[];
    expect(expenses).toHaveLength(1);
    // Uploading it again is a fresh read, and its rows are still known as taken (no double booking).
    const again = await upload(h, on, 'a');
    expect(again.status).toBe(202);
  });
});
