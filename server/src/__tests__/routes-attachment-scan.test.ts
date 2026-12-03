import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { runSweep } from '../attachments/scan/scan-sweep.js';
import { EICAR, FakeScanner } from '../attachments/scan/scanner-client.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SCOPES } from '../auth/scopes.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const JOB_TOKEN = 'test-job-token-with-at-least-32-characters-x';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const job = { 'x-job-token': JOB_TOKEN };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
let seq = 0;

/** MUT-56: the pipeline through the routes: upload, complete, the job's sweep, then what may be served. */
async function setup(scanner: FakeScanner | null = new FakeScanner(), attachmentScan = true) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const clock = { now: new Date('2026-12-03T10:00:00Z') };
  const app = createApp({ store, logger: pino({ level: 'silent' }), rateLimiter: new SlidingWindowRateLimiter(100_000), adminToken: ADMIN_TOKEN, jobToken: JOB_TOKEN, keyEnvironment: 'test', version: '0.1.0-test', now: () => clock.now, attachments: storage, attachmentUrlTtlSeconds: 600, attachmentScanner: scanner, attachmentScan });
  const org = await read(await app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)));
  const key = await read(await app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Malafat', scopes: SCOPES }, admin)));
  const auth = { authorization: `Bearer ${key.secret}` };
  await app.request('/v1/settings/vat', json({ rateBasisPoints: 1800, effectiveFrom: '2025-01-01' }, auth, 'PUT'));
  const customer = await read(await app.request('/v1/customers', json({ name: 'Haddad' }, { ...auth, 'idempotency-key': `key-${++seq}-scan-test` })));
  if (!customer.id) throw new Error(JSON.stringify(customer));
  async function uploaded(bytes: Uint8Array) {
    const startedRes = await app.request('/v1/attachments/uploads', json({ kind: 'OTHER', filename: 'f.pdf', mimeType: 'application/pdf', sizeBytes: bytes.length, customerId: customer.id }, auth));
    const started = await read(startedRes);
    if (!started.attachment) throw new Error(JSON.stringify(started));
    storage.put(`org/${org.id}/${started.attachment.id}`, { sizeBytes: bytes.length, contentType: 'application/pdf' }, bytes);
    const done = await app.request(`/v1/attachments/${started.attachment.id}/complete`, json({}, auth));
    expect(done.status).toBe(200);
    return { id: started.attachment.id as string, key: `org/${org.id}/${started.attachment.id}`, completed: await read(done) };
  }
  const download = async (id: string) => app.request(`/v1/attachments/${id}/download`, { headers: auth });
  const list = async () => read(await app.request(`/v1/attachments?customerId=${customer.id}`, { headers: auth }));
  const sweep = () => app.request('/jobs/v1/attachments/scan-sweep', { method: 'POST', headers: job });
  return { app, store, storage, auth, org, uploaded, download, sweep, list, clock };
}

const PDF = new TextEncoder().encode('%PDF-1.4 hello');

describe('malware scan through the routes (MUT-56)', () => {
  it('complete keeps READY meaning "uploaded", starts the file PENDING and stores the object generation', async () => {
    const w = await setup();
    const a = await w.uploaded(PDF);
    // The memory store leaves the field off until a verdict (a signed-out record keeps its format); Prisma defaults it to PENDING.
    expect(a.completed).toMatchObject({ status: 'READY' });
    expect(a.completed.scanStatus ?? 'PENDING').toBe('PENDING');
    const record = await w.store.attachments.getById(w.org.id, a.id);
    expect(record?.objectGeneration).toBe((await w.storage.head(a.key))!.generation);
    // a retried complete answers the same, and the file still lists with its state
    expect((await read(await w.app.request(`/v1/attachments/${a.id}/complete`, json({}, w.auth)))).status).toBe('READY');
    const list = await read(await w.app.request(`/v1/attachments?customerId=${record!.customerId}`, { headers: w.auth }));
    expect(list.items.map((x: Loose) => x.id)).toEqual([a.id]);
  });

  it('a file is refused until scanned clean, then served from the scanned version', async () => {
    const w = await setup();
    const a = await w.uploaded(PDF);
    const refused = await w.download(a.id);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'ATTACHMENT_NOT_READY', scanStatus: 'PENDING' });
    const swept = await w.sweep();
    expect(swept.status).toBe(200);
    expect(await read(swept)).toMatchObject({ clean: 1, infected: 0 });
    const served = await w.download(a.id);
    expect(served.status).toBe(200);
    const body = await read(served);
    expect(body.url).toContain(`generation=${(await w.storage.head(a.key))!.generation}`);
    expect((await read(await w.app.request(`/v1/attachments/${a.id}/complete`, json({}, w.auth)))).scanStatus).toBe('CLEAN');
  });

  it('EICAR ends INFECTED: refused with its state, and the bytes are gone from the serving bucket, so an earlier signed URL fails too', async () => {
    const w = await setup();
    const a = await w.uploaded(new TextEncoder().encode(EICAR));
    await w.sweep();
    const refused = await w.download(a.id);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.scanStatus).toBe('INFECTED');
    expect(await w.storage.head(a.key)).toBeNull();
    expect(w.storage.quarantined.has(a.key)).toBe(true);
  });

  it('a scanner failure fails closed: the file stays PENDING, never downloadable, and the job still answers', async () => {
    const scanner = new FakeScanner();
    scanner.failWith = new Error('scanner down');
    const w = await setup(scanner);
    const a = await w.uploaded(PDF);
    const swept = await w.sweep();
    expect(swept.status).toBe(200);
    expect(await read(swept)).toMatchObject({ clean: 0, retried: 1 });
    const refused = await w.download(a.id);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.scanStatus).toBe('PENDING');
  });

  it('the sweep job takes the job token only, and answers 503 with no scanner configured', async () => {
    const w = await setup();
    expect((await w.app.request('/jobs/v1/attachments/scan-sweep', { method: 'POST' })).status).toBe(401);
    expect((await w.app.request('/jobs/v1/attachments/scan-sweep', { method: 'POST', headers: { 'x-job-token': 'wrong'.repeat(8) } })).status).toBe(401);
    const bare = await setup(null);
    expect((await bare.sweep()).status).toBe(503);
  });

  it('the operator reads the scan report and rescans a FAILED file', async () => {
    const w = await setup();
    const a = await w.uploaded(PDF);
    expect((await w.app.request('/admin/v1/attachments/scan-report')).status).toBe(401);
    expect(await read(await w.app.request('/admin/v1/attachments/scan-report', { headers: admin }))).toMatchObject({ attachments: { PENDING: 1, CLEAN: 0, INFECTED: 0, FAILED: 0 } });
    // not FAILED yet: nothing to rescan
    expect((await w.app.request('/admin/v1/attachments/rescan', json({ kind: 'attachment', id: a.id }, admin))).status).toBe(404);
    // 31 minutes without a clean scan (the scanner is down, which starts the clock): FAILED, then rescanned
    const down = new FakeScanner();
    down.failWith = new Error('down');
    await runSweep({ store: w.store, storage: w.storage, scanner: down, logger: pino({ level: 'silent' }) }, () => w.clock.now);
    w.clock.now = new Date(w.clock.now.getTime() + 31 * 60_000);
    await w.sweep();
    expect((await read(await w.app.request('/admin/v1/attachments/scan-report', { headers: admin }))).attachments.FAILED).toBe(1);
    expect((await w.app.request('/admin/v1/attachments/rescan', json({ kind: 'attachment', id: a.id }, admin))).status).toBe(200);
    await w.sweep();
    expect((await w.download(a.id)).status).toBe(200);
  });

  describe('ATTACHMENT_SCAN off (the default on a server)', () => {
    it('serves files as before: no scan needed, no scanStatus reported, nothing blocks', async () => {
      const w = await setup(new FakeScanner(), false);
      const a = await w.uploaded(PDF);
      // the row is PENDING underneath (a claim marks it), yet it downloads and reports nothing
      await w.store.scans.claimNext(new Date(0), 1_000);
      expect((await w.download(a.id)).status).toBe(200);
      const items = (await w.list()).items;
      expect(items).toHaveLength(1);
      expect(items[0]).not.toHaveProperty('scanStatus');
      expect(a.completed).not.toHaveProperty('scanStatus');
    });

    it('serves a file the scan would have blocked, and the sweep route is absent (404)', async () => {
      const w = await setup(new FakeScanner(), false);
      const a = await w.uploaded(new TextEncoder().encode(EICAR));
      expect((await w.download(a.id)).status).toBe(200);
      expect((await w.sweep()).status).toBe(404);
      expect((await w.app.request('/jobs/v1/attachments/scan-sweep', { method: 'POST' })).status).toBe(401);
    });

    it('on, the same upload reports scanStatus and is refused until scanned', async () => {
      const w = await setup(new FakeScanner(), true);
      const a = await w.uploaded(PDF);
      await w.store.scans.claimNext(new Date(0), 1_000);
      expect((await w.list()).items[0]).toHaveProperty('scanStatus', 'PENDING');
      expect((await w.download(a.id)).status).toBe(422);
    });
  });
});
