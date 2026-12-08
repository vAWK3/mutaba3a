import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { FakeScanner } from '../attachments/scan/scanner-client.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { RenderResult } from '../receipts/thumbnails/render.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1332 (ADR-462): through the routes: upload, the scan sweep's CLEAN verdict asks for the thumbnail (phase `thumb`,
 * run inline here), the list says `hasThumbnail`, `variant=thumbnail` signs it, a delete removes it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const JOB_TOKEN = 'test-job-token-with-at-least-32-characters-x';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
let seq = 0;
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

async function setup(opts: { thumbnails?: boolean; scan?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const dispatcher = new InlineDispatcher();
  const rendered: string[] = [];
  const render = async (_bytes: Uint8Array, mimeType: string): Promise<RenderResult> => {
    rendered.push(mimeType);
    return mimeType === 'image/png' ? { kind: 'FAILED', code: 'render' } : { kind: 'READY', webp: new Uint8Array([1, 2, 3, 4]), width: 480, height: 300 };
  };
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    jobToken: JOB_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => new Date('2026-12-06T10:00:00Z'),
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    attachmentScanner: new FakeScanner(),
    attachmentScan: opts.scan ?? true,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    receiptThumbnails: opts.thumbnails === false ? null : { dispatcher, render },
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  const org = await read(await app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
  const email = `thumbs${++seq}@firm.ps`;
  const created = await provisionUser(app, { email, displayName: 'Nour Haddad', organizationId: org.id, locale: 'en' });
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = { cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': org.id, ...SAME_ORIGIN };
  async function upload(mimeType: string, filename: string) {
    const started = await read(await app.request('/v1/receipts/uploads', json({ filename, mimeType, sizeBytes: 3 }, { ...as, 'idempotency-key': `thumb-key-${++seq}` })));
    if (!started.upload) throw new Error(JSON.stringify(started));
    storage.put(keyOf(started.upload.url), { sizeBytes: 3, contentType: mimeType, generation: 'g1' }, new Uint8Array([1, 2, 3]));
    expect((await app.request(`/v1/receipts/${started.receipt.id}/complete`, { method: 'POST', headers: as })).status).toBe(200);
    return started.receipt as { id: string; storageKey?: string };
  }
  const scanSweep = async () => {
    expect((await app.request('/jobs/v1/attachments/scan-sweep', { method: 'POST', headers: { 'x-job-token': JOB_TOKEN } })).status).toBe(200);
    await dispatcher.idle();
  };
  const listed = async () => (await read(await app.request('/v1/receipts', { headers: as }))).items as Loose[];
  const thumb = (id: string) => app.request(`/v1/receipts/${id}/download?variant=thumbnail`, { headers: as });
  return { app, store, storage, as, upload, scanSweep, listed, thumb, rendered };
}

describe('receipt thumbnails through the routes (MUT-1332)', () => {
  it('a PDF scanned CLEAN gets its thumbnail; the list says so and variant=thumbnail signs the WebP inline', async () => {
    const w = await setup();
    const pdf = await w.upload('application/pdf', 'invoice.pdf');
    expect((await w.listed())[0]).toMatchObject({ id: pdf.id, hasThumbnail: false });
    // Not scanned yet: refused as the original is.
    expect(await read(await w.thumb(pdf.id))).toMatchObject({ error: { code: 'VALIDATION_FAILED', details: { reason: 'ATTACHMENT_NOT_READY' } } });
    expect(w.rendered).toEqual([]);

    await w.scanSweep();
    expect(w.rendered).toEqual(['application/pdf']);
    expect((await w.listed())[0]).toMatchObject({ id: pdf.id, hasThumbnail: true });
    const res = await w.thumb(pdf.id);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ filename: 'invoice.webp', mimeType: 'image/webp' });
    const record = (await w.store.expenseReceipts.getForJob(pdf.id))!;
    expect(body.url).toContain(encodeURIComponent(`${record.storageKey}.thumb.webp`).replaceAll('%2F', '/'));
    expect(w.storage.objects.get(`${record.storageKey}.thumb.webp`)?.contentType).toBe('image/webp');
    // The original is still the default.
    expect((await read(await w.app.request(`/v1/receipts/${pdf.id}/download`, { headers: w.as }))).mimeType).toBe('application/pdf');
  });

  it('a failed render stays without one (final), and deleting a receipt removes its thumbnail', async () => {
    const w = await setup();
    const png = await w.upload('image/png', 'slip.png');
    const pdf = await w.upload('application/pdf', 'invoice.pdf');
    await w.scanSweep();
    const items = await w.listed();
    expect(items.find((r) => r.id === png.id).hasThumbnail).toBe(false);
    expect((await w.store.expenseReceipts.getForJob(png.id))?.thumbnailStatus).toBe('FAILED');
    const none = await w.thumb(png.id);
    expect(none.status).toBe(404);
    expect((await read(none)).error.details.reason).toBe('THUMBNAIL_UNAVAILABLE');
    const key = `${(await w.store.expenseReceipts.getForJob(pdf.id))!.storageKey}.thumb.webp`;
    expect(w.storage.objects.has(key)).toBe(true);
    expect((await w.app.request(`/v1/receipts/${pdf.id}`, { method: 'DELETE', headers: w.as })).status).toBe(204);
    expect(w.storage.objects.has(key)).toBe(false);
  });

  it('makes none with the scan off or the switch off', async () => {
    const noScan = await setup({ scan: false });
    await noScan.upload('application/pdf', 'invoice.pdf');
    expect(noScan.rendered).toEqual([]);
    expect((await noScan.listed())[0].hasThumbnail).toBe(false);
    const off = await setup({ thumbnails: false });
    await off.upload('application/pdf', 'invoice.pdf');
    await off.scanSweep();
    expect((await off.listed())[0].hasThumbnail).toBe(false);
  });
});
