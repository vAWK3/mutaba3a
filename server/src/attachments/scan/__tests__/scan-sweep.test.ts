import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import type { ScanKind } from '../../../repositories/ports.js';
import { MemoryAttachmentStorage } from '../../storage.js';
import { runSweep, SCAN_GIVE_UP_MS, SCAN_LEASE_MS, SCAN_MAX_ATTEMPTS } from '../scan-sweep.js';
import { EICAR, FakeScanner } from '../scanner-client.js';

const ORG = '11111111-1111-4111-8111-111111111111';
const T0 = new Date('2026-12-03T10:00:00Z');
const bytesOf = (text: string) => new TextEncoder().encode(text);

function world() {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const scanner = new FakeScanner();
  const clock = { now: T0 };
  const deps = { store, storage, scanner, logger: pino({ level: 'silent' }), timeoutMs: 5_000 };
  const sweep = (budgetMs = 5_000) => runSweep(deps, () => clock.now, budgetMs);
  /** A READY attachment whose object is in storage. `legacy` = completed before the scanner (no generation stored). */
  async function attachment(text = 'hello', opts: { legacy?: boolean; queuedAt?: Date; createdAt?: Date } = {}) {
    const record = await store.attachments.create({ organizationId: ORG, kind: 'OTHER', filename: 'f.pdf', mimeType: 'application/pdf', sizeBytes: text.length, customerId: ORG, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null }, opts.createdAt ?? T0);
    const key = `org/${ORG}/${record.id}`;
    await store.attachments.setKey(ORG, record.id, key);
    storage.put(key, { sizeBytes: text.length, contentType: 'application/pdf' }, bytesOf(text));
    const generation = (await storage.head(key))!.generation!;
    await store.attachments.complete(ORG, record.id, opts.queuedAt ?? T0, opts.legacy ? null : generation);
    return { id: record.id, key, generation };
  }
  const row = async (id: string) => (await store.attachments.getById(ORG, id))!;
  return { store, storage, scanner, clock, sweep, attachment, row };
}

describe('the scan sweep (MUT-56)', () => {
  it('a clean file becomes CLEAN and is audited', async () => {
    const w = world();
    const a = await w.attachment();
    expect((await w.row(a.id)).scanStatus ?? 'PENDING').toBe('PENDING');
    const summary = await w.sweep();
    expect(summary).toMatchObject({ clean: 1, infected: 0, failed: 0 });
    expect(await w.row(a.id)).toMatchObject({ scanStatus: 'CLEAN', objectGeneration: a.generation, scanEngine: 'fake' });
    expect((await w.store.audit.list(ORG, { action: 'attachment.scanned' }, { limit: 10, cursor: null })).items).toHaveLength(1);
  });

  it('EICAR is INFECTED: the object leaves the serving bucket for quarantine, so an earlier signed URL finds nothing', async () => {
    const w = await world();
    const a = await w.attachment(EICAR);
    const earlier = await w.storage.signDownload(a.key, { filename: 'f.pdf', mimeType: 'application/pdf', ttlSeconds: 600, now: T0, generation: a.generation });
    expect(earlier.url).toContain(`generation=${a.generation}`);
    expect(await w.sweep()).toMatchObject({ infected: 1, clean: 0 });
    expect(await w.row(a.id)).toMatchObject({ scanStatus: 'INFECTED' });
    expect(await w.storage.head(a.key)).toBeNull();
    expect(await w.storage.read(a.key, a.generation)).toBeNull();
    expect(w.storage.quarantined.has(a.key)).toBe(true);
    expect((await w.store.audit.list(ORG, { action: 'attachment.quarantined' }, { limit: 10, cursor: null })).items).toHaveLength(1);
  });

  it('a scanner error leaves the file PENDING with one more attempt, never CLEAN', async () => {
    const w = world();
    const a = await w.attachment();
    w.scanner.failWith = new Error('scanner down');
    const summary = await w.sweep();
    expect(summary).toMatchObject({ retried: 1, clean: 0 });
    expect(await w.row(a.id)).toMatchObject({ scanAttempts: 1 });
    expect((await w.row(a.id)).scanStatus ?? 'PENDING').toBe('PENDING');
    // the lease spaces the retry: the next minute's sweep does not touch it
    w.clock.now = new Date(T0.getTime() + 60_000);
    await w.sweep();
    expect(await w.row(a.id)).toMatchObject({ scanAttempts: 1 });
  });

  it('a timeout fails closed the same way', async () => {
    const w = world();
    const a = await w.attachment();
    w.scanner.scan = (_bytes, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
    const summary = await runSweep({ store: w.store, storage: w.storage, scanner: w.scanner, logger: pino({ level: 'silent' }), timeoutMs: 20 }, () => w.clock.now, 5_000);
    expect(summary.retried).toBe(1);
    expect((await w.row(a.id)).scanStatus ?? 'PENDING').toBe('PENDING');
  });

  it(`${SCAN_MAX_ATTEMPTS} errors in a row make it FAILED, visible and still not downloadable`, async () => {
    const w = world();
    const a = await w.attachment();
    w.scanner.failWith = new Error('down');
    for (let i = 0; i < SCAN_MAX_ATTEMPTS; i += 1) {
      await w.sweep();
      w.clock.now = new Date(w.clock.now.getTime() + SCAN_LEASE_MS + 1_000);
    }
    expect(await w.row(a.id)).toMatchObject({ scanAttempts: SCAN_MAX_ATTEMPTS });
    const last = await w.sweep();
    expect(last.failed).toBe(1);
    expect(await w.row(a.id)).toMatchObject({ scanStatus: 'FAILED' });
    expect((await w.store.audit.list(ORG, { action: 'attachment.scan_failed' }, { limit: 10, cursor: null })).items).toHaveLength(1);
  });

  it('30 minutes after its first claim started the scan clock it is FAILED', async () => {
    const w = world();
    const a = await w.attachment();
    w.scanner.failWith = new Error('down');
    await w.sweep(); // the first claim starts the clock; the error leaves it PENDING
    w.scanner.failWith = null;
    w.clock.now = new Date(T0.getTime() + SCAN_GIVE_UP_MS + 1_000);
    expect(await w.sweep()).toMatchObject({ failed: 1, clean: 0 });
    expect(await w.row(a.id)).toMatchObject({ scanStatus: 'FAILED' });
  });

  it('age is measured from the scan clock, never from createdAt: a weeks-old row queued now is scanned, not failed (OV-2)', async () => {
    const w = world();
    const a = await w.attachment('hello', { createdAt: new Date(T0.getTime() - 20 * 24 * 3600_000) });
    expect(await w.sweep()).toMatchObject({ clean: 1, failed: 0 });
    expect(await w.row(a.id)).toMatchObject({ scanStatus: 'CLEAN' });
  });

  it('an object replaced after complete is not the verified bytes: FAILED, never CLEAN', async () => {
    const w = world();
    const a = await w.attachment('first');
    w.storage.put(a.key, { sizeBytes: 6, contentType: 'application/pdf' }, bytesOf('second'));
    expect(await w.sweep()).toMatchObject({ failed: 1, clean: 0 });
    expect(await w.row(a.id)).toMatchObject({ scanStatus: 'FAILED' });
  });

  it('a legacy row (no stored generation) gets the object\'s generation pinned with the verdict', async () => {
    const w = world();
    const a = await w.attachment('old file', { legacy: true });
    expect((await w.row(a.id)).objectGeneration ?? null).toBeNull();
    await w.sweep();
    expect(await w.row(a.id)).toMatchObject({ scanStatus: 'CLEAN', objectGeneration: a.generation });
  });

  it('a leased row is skipped, so overlapping sweeps never scan one file twice', async () => {
    const w = world();
    await w.attachment();
    const first = await w.store.scans.claimNext(T0, SCAN_LEASE_MS);
    expect(first).not.toBeNull();
    expect(await w.store.scans.claimNext(T0, SCAN_LEASE_MS)).toBeNull();
    expect(await w.sweep()).toMatchObject({ clean: 0, retried: 0 });
  });

  it('a soft-deleted file is never claimed', async () => {
    const w = world();
    const a = await w.attachment();
    await w.store.attachments.softDelete(ORG, a.id, T0);
    expect(await w.store.scans.claimNext(T0, SCAN_LEASE_MS)).toBeNull();
  });

  it('the time budget stops the run and leaves unclaimed files\' attempts untouched', async () => {
    const w = world();
    const ids = [await w.attachment('a'), await w.attachment('b'), await w.attachment('c')];
    const summary = await w.sweep(0);
    expect(summary.budgetSpent).toBe(true);
    for (const a of ids) expect((await w.row(a.id)).scanAttempts ?? 0).toBe(0);
  });

  it('a verdict on a row that is no longer PENDING is a no-op', async () => {
    const w = world();
    const a = await w.attachment();
    const target = (await w.store.scans.claimNext(T0, SCAN_LEASE_MS))!;
    expect(await w.store.scans.markFailed(target, T0)).toBe(true);
    expect(await w.store.scans.applyVerdict(target, a.generation, { verdict: 'CLEAN', engine: 'x', signatures: [] }, T0)).toBe(false);
    expect(await w.row(a.id)).toMatchObject({ scanStatus: 'FAILED' });
  });

  it('a verdict for another generation is a no-op', async () => {
    const w = world();
    const a = await w.attachment();
    const target = (await w.store.scans.claimNext(T0, SCAN_LEASE_MS))!;
    expect(await w.store.scans.applyVerdict(target, 'other-generation', { verdict: 'CLEAN', engine: 'x', signatures: [] }, T0)).toBe(false);
    expect((await w.row(a.id)).scanStatus ?? 'PENDING').toBe('PENDING');
  });

  it('rescan puts a FAILED file back to PENDING with a fresh clock; the sweep then scans it', async () => {
    const w = world();
    const a = await w.attachment();
    w.scanner.failWith = new Error('down');
    await w.sweep(); // the first claim starts the clock
    w.scanner.failWith = null;
    w.clock.now = new Date(T0.getTime() + SCAN_GIVE_UP_MS + 1_000);
    await w.sweep();
    expect((await w.row(a.id)).scanStatus).toBe('FAILED');
    const kind: ScanKind = 'attachment';
    expect(await w.store.scans.rescan(kind, a.id, w.clock.now)).toBe(true);
    expect(await w.store.scans.rescan(kind, a.id, w.clock.now)).toBe(false);
    expect(await w.sweep()).toMatchObject({ clean: 1 });
  });

  it('expense receipts go through the same sweep, and the report counts both tables', async () => {
    const w = world();
    const r = await w.store.expenseReceipts.create({ organizationId: ORG, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 4, receivedOn: '2026-12-03', uploadedByUserId: ORG, requestId: null }, T0);
    const key = `org/${ORG}/expense-receipts/${r.id}`;
    await w.store.expenseReceipts.setKey(ORG, r.id, key);
    w.storage.put(key, { sizeBytes: 4, contentType: 'image/jpeg' }, bytesOf('abcd'));
    await w.store.expenseReceipts.complete(ORG, r.id, T0, undefined, undefined, (await w.storage.head(key))!.generation);
    await w.attachment();
    expect((await w.store.scans.report()).attachments.PENDING + (await w.store.scans.report()).expenseReceipts.PENDING).toBe(2);
    expect(await w.sweep()).toMatchObject({ clean: 2 });
    expect(await w.store.scans.report()).toEqual({ attachments: { PENDING: 0, CLEAN: 1, INFECTED: 0, FAILED: 0 }, expenseReceipts: { PENDING: 0, CLEAN: 1, INFECTED: 0, FAILED: 0 }, incomeInvoices: { PENDING: 0, CLEAN: 0, INFECTED: 0, FAILED: 0 } });
  });

  /** MUT-507: an invoice-inbox item completed onto To review, its object in storage. */
  async function incomeInvoice(w: ReturnType<typeof world>, text = 'invoice') {
    const id = crypto.randomUUID();
    const attachmentId = crypto.randomUUID();
    const key = `org/${ORG}/${attachmentId}`;
    await w.store.incomeInvoices.startUploads({ organizationId: ORG, uploadedByUserId: ORG, uploadBatchId: null, at: T0, files: [{ id, attachmentId, storageKey: key, filename: 'inv.pdf', mimeType: 'application/pdf', sizeBytes: text.length, contentSha256: 'a'.repeat(64) }] });
    w.storage.put(key, { sizeBytes: text.length, contentType: 'application/pdf' }, bytesOf(text));
    const generation = (await w.storage.head(key))!.generation!;
    await w.store.incomeInvoices.complete({ organizationId: ORG, id, at: T0, generation, usage: null });
    return { id, key, generation };
  }

  it('MUT-507: invoice-inbox items are the third kind: claimed while To review, audited as theirs, never written as receipts', async () => {
    const w = world();
    const item = await incomeInvoice(w);
    const infected = await incomeInvoice(w, EICAR);
    expect((await w.store.scans.report()).incomeInvoices.PENDING).toBe(2);
    expect(await w.sweep()).toMatchObject({ clean: 1, infected: 1 });
    expect(await w.store.incomeInvoices.getById(ORG, item.id)).toMatchObject({ scanStatus: 'CLEAN', objectGeneration: item.generation, scanEngine: 'fake' });
    expect(await w.store.incomeInvoices.getById(ORG, infected.id)).toMatchObject({ scanStatus: 'INFECTED' });
    expect(w.storage.quarantined.has(infected.key)).toBe(true);
    expect((await w.store.audit.list(ORG, { action: 'income_invoice.scanned' }, { limit: 10, cursor: null })).items).toEqual([expect.objectContaining({ entityType: 'income_invoice', entityId: item.id })]);
    expect((await w.store.audit.list(ORG, { action: 'income_invoice.quarantined' }, { limit: 10, cursor: null })).items).toHaveLength(1);
    expect(await w.store.scans.report()).toEqual({
      attachments: { PENDING: 0, CLEAN: 0, INFECTED: 0, FAILED: 0 },
      expenseReceipts: { PENDING: 0, CLEAN: 0, INFECTED: 0, FAILED: 0 },
      incomeInvoices: { PENDING: 0, CLEAN: 1, INFECTED: 1, FAILED: 0 },
    });
  });

  it('MUT-507: an item still uploading or discarded is not scanned; an approved one still is; a failed one is rescanned', async () => {
    const w = world();
    const [uploading] = await w.store.incomeInvoices.startUploads({ organizationId: ORG, uploadedByUserId: ORG, uploadBatchId: null, at: T0, files: [{ id: crypto.randomUUID(), attachmentId: crypto.randomUUID(), storageKey: `org/${ORG}/x`, filename: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 1, contentSha256: 'b'.repeat(64) }] });
    const discarded = await incomeInvoice(w);
    await w.store.incomeInvoices.discard(ORG, discarded.id, T0, new Date(T0.getTime() + 30 * 86_400_000));
    const approved = await incomeInvoice(w);
    await w.store.incomeInvoices.claimForApproval({ organizationId: ORG, id: approved.id, userId: ORG, at: T0, outcome: { action: 'attach', paymentId: ORG } });
    expect(await w.sweep()).toMatchObject({ clean: 1 });
    expect((await w.store.incomeInvoices.getById(ORG, approved.id))?.scanStatus).toBe('CLEAN');
    expect((await w.store.incomeInvoices.getById(ORG, uploading!.id))?.scanStatus).toBe('PENDING');
    expect((await w.store.incomeInvoices.getById(ORG, discarded.id))?.scanStatus).toBe('PENDING');
    const missing = await incomeInvoice(w);
    w.storage.objects.delete(missing.key);
    expect(await w.sweep()).toMatchObject({ failed: 1 });
    expect((await w.store.incomeInvoices.getById(ORG, missing.id))?.scanStatus).toBe('FAILED');
    expect(await w.store.scans.rescan('income_invoice', missing.id, T0)).toBe(true);
    expect((await w.store.incomeInvoices.getById(ORG, missing.id))?.scanStatus).toBe('PENDING');
  });
});
