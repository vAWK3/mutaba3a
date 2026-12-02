import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../../attachments/storage.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { backfillContentHashes } from '../receipts-hash-backfill.js';

/** MUT-1092: the one-time hash backfill; synthetic bytes only. */
const USER = '00000000-0000-4000-8000-0000000000d1';
const AT = new Date('2026-12-03T09:00:00Z');

async function world(count: number) {
  const store = new MemoryLedgerStore();
  const org = (await store.organizations.create({ name: 'Firm', slug: `hash-${Math.random().toString(36).slice(2, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
  const storage = new MemoryAttachmentStorage();
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const r = await store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 3, receivedOn: '2026-12-03', uploadedByUserId: USER, requestId: null }, AT);
    const keyed = (await store.expenseReceipts.setKey(org, r.id, `org/${org}/expense-receipts/${r.id}`))!;
    storage.put(keyed.storageKey, { sizeBytes: 3, contentType: 'image/jpeg' }, new Uint8Array([i, 2, 3]));
    await store.expenseReceipts.complete(org, r.id, AT);
    ids.push(r.id);
  }
  return { store, storage, ids, org };
}
const sha = (i: number) => createHash('sha256').update(new Uint8Array([i, 2, 3])).digest('hex');

describe('receipts hash backfill (MUT-1092)', () => {
  it('hashes every unhashed READY receipt, and a second run finds nothing', async () => {
    const w = await world(3);
    expect(await backfillContentHashes(w.store, w.storage)).toEqual({ seen: 3, hashed: 3, missing: 0, raced: 0 });
    for (const [i, id] of w.ids.entries()) expect((await w.store.expenseReceipts.getForJob(id))?.contentSha256).toBe(sha(i));
    expect(await backfillContentHashes(w.store, w.storage)).toEqual({ seen: 0, hashed: 0, missing: 0, raced: 0 });
  });

  it('--dry-run reads and writes nothing; --limit stops after that many', async () => {
    const w = await world(3);
    expect(await backfillContentHashes(w.store, w.storage, { dryRun: true })).toMatchObject({ seen: 3, hashed: 0 });
    expect((await w.store.expenseReceipts.listUnhashed(10)).length).toBe(3);
    expect(await backfillContentHashes(w.store, w.storage, { limit: 2 })).toMatchObject({ seen: 2, hashed: 2 });
    expect((await w.store.expenseReceipts.listUnhashed(10)).length).toBe(1);
  });

  it('a receipt whose file is gone is counted missing, and the others still get theirs', async () => {
    const w = await world(2);
    w.storage.objects.delete((await w.store.expenseReceipts.getForJob(w.ids[0]!))!.storageKey);
    expect(await backfillContentHashes(w.store, w.storage)).toEqual({ seen: 2, hashed: 1, missing: 1, raced: 0 });
  });

  it('a receipt hashed meanwhile is never overwritten', async () => {
    const w = await world(1);
    await w.store.expenseReceipts.setContentHash(w.ids[0]!, 'c'.repeat(64));
    expect(await backfillContentHashes(w.store, w.storage)).toMatchObject({ seen: 0 });
    expect((await w.store.expenseReceipts.getForJob(w.ids[0]!))?.contentSha256).toBe('c'.repeat(64));
  });
});
