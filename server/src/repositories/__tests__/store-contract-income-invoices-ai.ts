import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-507 slice 6 (ADR-371) storage contract: the inbox's AI fallback read. Asked for once, only after the OCR read
 * ended on a To-review item; its own lease and attempts; finishing writes only `read` (never `edited`, never the
 * version), and an item that left To review meanwhile ends SKIPPED with nothing written; the sweep's work. Run against
 * the memory store and Postgres.
 */
export function describeLedgerStoreIncomeInvoicesAiContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 6, 9, 0, 0));
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const MINUTE = 60_000;
  const LEASE = 200_000;
  const OCR_READ = { number: { value: '3381', source: 'ocr', confidence: 0.9 } };
  const DONE = { status: 'DONE' as const, read: OCR_READ, docType: 'TAX_INVOICE' as const, billToYou: false, readerVersion: 'invoice-1' };

  async function world(store: LedgerStore) {
    const org = await store.organizations.create({ name: 'Shop', slug: `shop-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `inbox-ai-${unique()}@shop.ps`, displayName: 'Lina', passwordHash: 'x', locale: 'ar', organizationId: org.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0 });
    /** A To-review item whose OCR read is still PENDING. */
    const ready = async (at = T0) => {
      const attachmentId = randomUUID();
      const [item] = await store.incomeInvoices.startUploads({
        organizationId: org.id,
        uploadedByUserId: user.id,
        uploadBatchId: null,
        at,
        files: [{ id: randomUUID(), attachmentId, storageKey: `org/${org.id}/${attachmentId}`, filename: 'invoice.pdf', mimeType: 'application/pdf', sizeBytes: 1000, contentSha256: `${unique()}${unique()}`.padEnd(64, '0') }],
      });
      const done = await store.incomeInvoices.complete({ organizationId: org.id, id: item!.id, at, generation: 'g1', usage: null });
      if (done.kind !== 'ready') throw new Error(`expected ready, got ${done.kind}`);
      return done.record;
    };
    /** A To-review item whose OCR read ended. */
    const read = async (at = T0) => {
      const item = await ready(at);
      await store.incomeInvoices.claimRead(item.id, at, MINUTE);
      const ended = await store.incomeInvoices.finishRead(item.id, DONE, at);
      if (ended.kind !== 'saved') throw new Error(`expected saved, got ${ended.kind}`);
      return ended.record;
    };
    return { org, user, ready, read };
  }

  describe(`${name} LedgerStore income invoices AI read contract (MUT-507 slice 6)`, () => {
    it('is asked for once, only after the OCR read ended on a To-review item, without moving the version', async () => {
      const store = await makeStore();
      const w = await world(store);
      const reading = await w.ready();
      expect(await store.incomeInvoices.markAiPending(reading.id, T0)).toBeNull();
      const item = await w.read();
      const marked = await store.incomeInvoices.markAiPending(item.id, plus(MINUTE));
      expect(marked).toMatchObject({ id: item.id, aiReadStatus: 'PENDING', aiReadRequestedAt: plus(MINUTE), aiReadAttempts: 0, aiReadLeaseUntil: null, version: 1 });
      // Once ever: a second ask writes nothing.
      expect(await store.incomeInvoices.markAiPending(item.id, plus(2 * MINUTE))).toBeNull();
      expect(await store.incomeInvoices.counts(w.org.id)).toEqual({ toReview: 2, reading: 2 });
      const discarded = await w.read();
      await store.incomeInvoices.discard(w.org.id, discarded.id, T0, plus(MINUTE));
      expect(await store.incomeInvoices.markAiPending(discarded.id, T0)).toBeNull();
      expect(await store.incomeInvoices.markAiPending(randomUUID(), T0)).toBeNull();
    });

    it('claims once per lease with its own attempts, and gives the lease back', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.read();
      expect(await store.incomeInvoices.claimAiRead(item.id, T0, LEASE)).toEqual({ kind: 'none' });
      await store.incomeInvoices.markAiPending(item.id, T0);
      const claimed = await store.incomeInvoices.claimAiRead(item.id, T0, LEASE);
      expect(claimed).toMatchObject({ kind: 'claimed', record: { aiReadAttempts: 1, aiReadLeaseUntil: plus(LEASE), readAttempts: 1, version: 1 } });
      expect(await store.incomeInvoices.claimAiRead(item.id, plus(MINUTE), LEASE)).toEqual({ kind: 'busy' });
      await store.incomeInvoices.releaseAiRead(item.id);
      expect(await store.incomeInvoices.claimAiRead(item.id, plus(MINUTE), LEASE)).toMatchObject({ kind: 'claimed', record: { aiReadAttempts: 2 } });
      expect(await store.incomeInvoices.claimAiRead(randomUUID(), T0, LEASE)).toEqual({ kind: 'none' });
    });

    it("finishing writes only `read`, never a person's edits or the version; a second finish is not pending", async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.read();
      await store.incomeInvoices.markAiPending(item.id, T0);
      await store.incomeInvoices.claimAiRead(item.id, T0, LEASE);
      const edited = await store.incomeInvoices.saveEdited(w.org.id, item.id, 1, { grossMinor: '5000' }, T0);
      expect(edited.kind).toBe('updated');
      const read = { ...OCR_READ, grossMinor: { value: '4200', source: 'ai', confidence: 0.9 } };
      const finished = await store.incomeInvoices.finishAiRead(item.id, { status: 'DONE', read });
      expect(finished).toMatchObject({ kind: 'saved', record: { aiReadStatus: 'DONE', aiReadLeaseUntil: null, aiReadFailReason: null, read, edited: { grossMinor: '5000' }, version: 2, readerVersion: 'invoice-1', docType: 'TAX_INVOICE' } });
      expect(await store.incomeInvoices.finishAiRead(item.id, { status: 'DONE', read })).toEqual({ kind: 'not_pending' });
      expect(await store.incomeInvoices.finishAiRead(randomUUID(), { status: 'DONE' })).toEqual({ kind: 'not_found' });

      // DONE with nothing to write keeps what OCR read.
      const same = await w.read();
      await store.incomeInvoices.markAiPending(same.id, T0);
      expect(await store.incomeInvoices.finishAiRead(same.id, { status: 'DONE' })).toMatchObject({ kind: 'saved', record: { aiReadStatus: 'DONE', read: OCR_READ } });
    });

    it('a failure and a skip keep their codes; an item that left To review ends SKIPPED with nothing written', async () => {
      const store = await makeStore();
      const w = await world(store);
      const failing = await w.read();
      await store.incomeInvoices.markAiPending(failing.id, T0);
      expect(await store.incomeInvoices.finishAiRead(failing.id, { status: 'FAILED', failReason: 'timeout' })).toMatchObject({ kind: 'saved', record: { aiReadStatus: 'FAILED', aiReadFailReason: 'timeout', read: OCR_READ } });
      const refused = await w.read();
      await store.incomeInvoices.markAiPending(refused.id, T0);
      expect(await store.incomeInvoices.finishAiRead(refused.id, { status: 'SKIPPED', failReason: 'not_opted_in' })).toMatchObject({ kind: 'saved', record: { aiReadStatus: 'SKIPPED', aiReadFailReason: 'not_opted_in' } });
      expect(await store.incomeInvoices.counts(w.org.id)).toEqual({ toReview: 2, reading: 0 });

      const gone = await w.read();
      await store.incomeInvoices.markAiPending(gone.id, T0);
      await store.incomeInvoices.claimAiRead(gone.id, T0, LEASE);
      await store.incomeInvoices.discard(w.org.id, gone.id, T0, plus(MINUTE));
      const ended = await store.incomeInvoices.finishAiRead(gone.id, { status: 'DONE', read: { ...OCR_READ, grossMinor: { value: '1', source: 'ai', confidence: 0.9 } } });
      expect(ended).toMatchObject({ kind: 'skipped', record: { status: 'DISCARDED', aiReadStatus: 'SKIPPED', aiReadLeaseUntil: null, read: OCR_READ } });
    });

    it("the sweep's work: AI-PENDING items whose lease is free, oldest request first", async () => {
      const store = await makeStore();
      const w = await world(store);
      const late = await w.read();
      const early = await w.read();
      const held = await w.read();
      const never = await w.read();
      await store.incomeInvoices.markAiPending(late.id, plus(3 * MINUTE));
      await store.incomeInvoices.markAiPending(early.id, plus(MINUTE));
      await store.incomeInvoices.markAiPending(held.id, plus(2 * MINUTE));
      await store.incomeInvoices.claimAiRead(held.id, plus(4 * MINUTE), LEASE);
      const ids = (await store.incomeInvoices.listAiPendingForSweep(plus(5 * MINUTE), 500)).map((r) => r.id);
      const mine = ids.filter((id) => [late.id, early.id, held.id, never.id].includes(id));
      expect(mine).toEqual([early.id, late.id]);
      // Once the lease lapsed, the held one is swept too.
      const later = (await store.incomeInvoices.listAiPendingForSweep(plus(4 * MINUTE + LEASE + 1), 500)).map((r) => r.id);
      expect(later.filter((id) => [late.id, early.id, held.id].includes(id))).toEqual([early.id, held.id, late.id]);
    });
  });
}
