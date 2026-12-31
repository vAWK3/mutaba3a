import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PLAN_LIMITS } from '../../billing/plans.js';
import { usageMonthOf } from '../../usage/month.js';
import { documentEntry } from '../../income-invoices/__tests__/issued-fixture.js';
import type { IncomeInvoiceCleanupBounds, LedgerStore, UsageStamp } from '../ports.js';

/**
 * MUT-507 (epic MUT-1294, ADR-448) storage contract: the invoice inbox's items (upload, complete with its scan counted
 * once under the cap, list, counts, a person's edits, discard, move), the read job's claim and finish (never over a
 * person's edits), the stored suggestion, the cleanup, and approval's claim (once, under concurrency). Also the store
 * changes the inbox leans on: `customers.findByTaxId`, the amount filters, and MUT-647's links with `part`, `docType`
 * and a shared file. Run against the memory store and Postgres.
 */
export function describeLedgerStoreIncomeInvoicesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 6, 9, 0, 0));
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;
  const sha = () => `${unique()}${unique()}${unique()}`.padEnd(64, '0').slice(0, 64);
  const shekels = (n: number): bigint => BigInt(Math.round(n * 100));

  async function world(store: LedgerStore) {
    const org = await store.organizations.create({ name: 'Shop', slug: `shop-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const other = await store.organizations.create({ name: 'Other', slug: `other-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `inbox-${unique()}@shop.ps`, displayName: 'Lina', passwordHash: 'x', locale: 'ar', organizationId: org.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0 });
    const stamp = (scans: number | null = null): UsageStamp => ({
      subjectKey: `org:${org.id}`,
      plan: scans === null ? 'business' : 'starter',
      door: 'PORTAL',
      actorUserId: user.id,
      ...(scans === null ? {} : { limits: { ...PLAN_LIMITS, starter: { ...PLAN_LIMITS.starter, scansPerMonth: scans } } }),
    });
    const upload = async (count = 1, over: { organizationId?: string; contentSha256?: string; at?: Date } = {}) => {
      const organizationId = over.organizationId ?? org.id;
      return store.incomeInvoices.startUploads({
        organizationId,
        uploadedByUserId: user.id,
        uploadBatchId: randomUUID(),
        at: over.at ?? T0,
        files: Array.from({ length: count }, (_, i) => {
          const attachmentId = randomUUID();
          return { id: randomUUID(), attachmentId, storageKey: `org/${organizationId}/${attachmentId}`, filename: `invoice-${i}.pdf`, mimeType: 'application/pdf', sizeBytes: 1000 + i, contentSha256: over.contentSha256 ?? sha() };
        }),
      });
    };
    const ready = async (over: { contentSha256?: string; at?: Date } = {}) => {
      const [item] = await upload(1, over);
      const done = await store.incomeInvoices.complete({ organizationId: org.id, id: item!.id, at: over.at ?? T0, generation: 'g1', usage: null });
      if (done.kind !== 'ready') throw new Error(`expected ready, got ${done.kind}`);
      return done.record;
    };
    return { org, other, user, stamp, upload, ready };
  }

  const scansOf = async (store: LedgerStore, subjectKey: string) => (await store.usage.countersFor(subjectKey, [usageMonthOf(T0)])).find((c) => c.meter === 'SCANS')?.count ?? 0;
  const DONE = { status: 'DONE' as const, read: { number: { value: '3381', source: 'ocr', confidence: 0.9 } }, docType: 'TAX_INVOICE' as const, billToYou: false, readerVersion: 'invoice-1' };

  describe(`${name} LedgerStore income invoices contract (MUT-507)`, () => {
    it('starts uploads as PENDING_UPLOAD, scoped to the profile, and out of the To review list', async () => {
      const store = await makeStore();
      const w = await world(store);
      const items = await w.upload(2);
      expect(items).toHaveLength(2);
      expect(items[0]).toMatchObject({ organizationId: w.org.id, status: 'PENDING_UPLOAD', source: 'UPLOAD', uploadedByUserId: w.user.id, scanStatus: 'PENDING', readStatus: 'NONE', aiReadStatus: 'NONE', docType: null, billToYou: false, read: null, edited: null, suggestion: null, outcome: null, version: 1, createdAt: T0 });
      expect(await store.incomeInvoices.getById(w.org.id, items[0]!.id)).toMatchObject({ id: items[0]!.id, attachmentId: items[0]!.attachmentId, filename: 'invoice-0.pdf', sizeBytes: 1000 });
      expect(await store.incomeInvoices.getById(w.other.id, items[0]!.id)).toBeNull();
      expect((await store.incomeInvoices.list(w.org.id, {}, { cursor: null, limit: 10 })).items).toEqual([]);
      expect((await store.incomeInvoices.list(w.org.id, { status: 'PENDING_UPLOAD' }, { cursor: null, limit: 10 })).items).toHaveLength(2);
    });

    it('complete moves it to To review with its read asked for, counts the scan once, and flags the same bytes', async () => {
      const store = await makeStore();
      const w = await world(store);
      const digest = sha();
      const [first, second] = await w.upload(2, { contentSha256: digest });
      const stamp = w.stamp();
      expect(await store.incomeInvoices.complete({ organizationId: w.other.id, id: first!.id, at: T0, generation: 'g1', usage: stamp })).toEqual({ kind: 'not_found' });
      const done = await store.incomeInvoices.complete({ organizationId: w.org.id, id: first!.id, at: plus(MINUTE), generation: 'g1', usage: stamp });
      expect(done).toMatchObject({ kind: 'ready', duplicateOf: null, record: { status: 'TO_REVIEW', readStatus: 'PENDING', readRequestedAt: plus(MINUTE), objectGeneration: 'g1', scanStatus: 'PENDING' } });
      expect(await scansOf(store, stamp.subjectKey)).toBe(1);
      // A retry writes and counts nothing.
      expect(await store.incomeInvoices.complete({ organizationId: w.org.id, id: first!.id, at: plus(2 * MINUTE), generation: 'g2', usage: stamp })).toMatchObject({ kind: 'already', record: { objectGeneration: 'g1', readRequestedAt: plus(MINUTE) } });
      expect(await scansOf(store, stamp.subjectKey)).toBe(1);
      const again = await store.incomeInvoices.complete({ organizationId: w.org.id, id: second!.id, at: plus(MINUTE), generation: 'g1', usage: stamp });
      expect(again).toMatchObject({ kind: 'ready', duplicateOf: first!.id });
      expect(await scansOf(store, stamp.subjectKey)).toBe(2);
    });

    it('at the scan cap complete writes nothing and the item stays PENDING_UPLOAD', async () => {
      const store = await makeStore();
      const w = await world(store);
      const [a, b] = await w.upload(2);
      const stamp = w.stamp(1);
      expect((await store.incomeInvoices.complete({ organizationId: w.org.id, id: a!.id, at: T0, generation: 'g1', usage: stamp })).kind).toBe('ready');
      expect(await store.incomeInvoices.complete({ organizationId: w.org.id, id: b!.id, at: T0, generation: 'g1', usage: stamp })).toEqual({ kind: 'plan_limit', used: 1, cap: 1 });
      expect(await store.incomeInvoices.getById(w.org.id, b!.id)).toMatchObject({ status: 'PENDING_UPLOAD', readStatus: 'NONE', objectGeneration: null });
      expect(await scansOf(store, stamp.subjectKey)).toBe(1);
    });

    it('lists by status newest first with a cursor, and counts To review and reading', async () => {
      const store = await makeStore();
      const w = await world(store);
      const a = await w.ready({ at: plus(1) });
      const b = await w.ready({ at: plus(2) });
      const c = await w.ready({ at: plus(3) });
      await w.upload(1);
      const page1 = await store.incomeInvoices.list(w.org.id, { status: 'TO_REVIEW' }, { cursor: null, limit: 2 });
      expect(page1.items.map((i) => i.id)).toEqual([c.id, b.id]);
      expect(page1.nextCursor).not.toBeNull();
      const page2 = await store.incomeInvoices.list(w.org.id, { status: 'TO_REVIEW' }, { cursor: page1.nextCursor, limit: 2 });
      expect(page2).toEqual({ items: [expect.objectContaining({ id: a.id })], nextCursor: null });
      expect(await store.incomeInvoices.counts(w.org.id)).toEqual({ toReview: 3, reading: 3 });
      await store.incomeInvoices.claimRead(a.id, T0, MINUTE);
      await store.incomeInvoices.finishRead(a.id, DONE, T0);
      await store.incomeInvoices.discard(w.org.id, b.id, T0, plus(30 * DAY));
      expect(await store.incomeInvoices.counts(w.org.id)).toEqual({ toReview: 2, reading: 1 });
      expect(await store.incomeInvoices.counts(w.other.id)).toEqual({ toReview: 0, reading: 0 });
    });

    it("a person's edits replace `edited` at the expected version, only while To review", async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      expect(await store.incomeInvoices.saveEdited(w.other.id, item.id, 1, { number: '1' }, T0)).toEqual({ kind: 'not_found' });
      const saved = await store.incomeInvoices.saveEdited(w.org.id, item.id, 1, { number: '3382' }, T0);
      expect(saved).toMatchObject({ kind: 'updated', record: { edited: { number: '3382' }, version: 2 } });
      expect(await store.incomeInvoices.saveEdited(w.org.id, item.id, 1, { number: '9' }, T0)).toMatchObject({ kind: 'stale', record: { edited: { number: '3382' }, version: 2 } });
      await store.incomeInvoices.discard(w.org.id, item.id, T0, plus(30 * DAY));
      expect(await store.incomeInvoices.saveEdited(w.org.id, item.id, 3, { number: '9' }, T0)).toMatchObject({ kind: 'not_reviewable', record: { status: 'DISCARDED' } });
    });

    it('discard and move end To review, keep the file until purgeAfter, and answer a repeat the same', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      const discarded = await store.incomeInvoices.discard(w.org.id, item.id, plus(MINUTE), plus(30 * DAY));
      expect(discarded).toMatchObject({ kind: 'updated', record: { status: 'DISCARDED', discardedAt: plus(MINUTE), purgeAfter: plus(30 * DAY), version: 2 } });
      expect(await store.incomeInvoices.discard(w.org.id, item.id, plus(2 * MINUTE), plus(31 * DAY))).toMatchObject({ kind: 'updated', record: { discardedAt: plus(MINUTE), version: 2 } });
      const other = await w.ready();
      const receiptId = randomUUID();
      expect(await store.incomeInvoices.markMoved(w.org.id, other.id, receiptId, T0, plus(30 * DAY))).toMatchObject({ kind: 'updated', record: { status: 'MOVED', outcome: { action: 'moved', receiptId }, purgeAfter: plus(30 * DAY) } });
      expect(await store.incomeInvoices.markMoved(w.org.id, item.id, receiptId, T0, plus(30 * DAY))).toMatchObject({ kind: 'not_reviewable' });
      expect(await store.incomeInvoices.discard(w.org.id, other.id, T0, plus(30 * DAY))).toMatchObject({ kind: 'not_reviewable' });
    });

    it('the read job claims once per lease, never moves the version, and finishing writes only the read', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      await store.incomeInvoices.saveEdited(w.org.id, item.id, 1, { number: 'mine' }, T0);
      const claimed = await store.incomeInvoices.claimRead(item.id, T0, 90_000);
      expect(claimed).toMatchObject({ kind: 'claimed', record: { readAttempts: 1, readLeaseUntil: plus(90_000), readFirstClaimedAt: T0, version: 2 } });
      expect(await store.incomeInvoices.claimRead(item.id, plus(MINUTE), 90_000)).toEqual({ kind: 'busy' });
      expect((await store.incomeInvoices.listPendingForSweep(plus(MINUTE), 50)).map((i) => i.id)).not.toContain(item.id);
      await store.incomeInvoices.releaseRead(item.id);
      expect((await store.incomeInvoices.listPendingForSweep(plus(MINUTE), 500)).map((i) => i.id)).toContain(item.id);
      expect(await store.incomeInvoices.claimRead(item.id, plus(2 * MINUTE), 90_000)).toMatchObject({ kind: 'claimed', record: { readAttempts: 2, readFirstClaimedAt: T0 } });
      const finished = await store.incomeInvoices.finishRead(item.id, { ...DONE, billToYou: true }, plus(3 * MINUTE));
      expect(finished).toMatchObject({ kind: 'saved', record: { readStatus: 'DONE', readLeaseUntil: null, read: DONE.read, docType: 'TAX_INVOICE', billToYou: true, readerVersion: 'invoice-1', edited: { number: 'mine' }, version: 2 } });
      expect(await store.incomeInvoices.finishRead(item.id, DONE, plus(3 * MINUTE))).toEqual({ kind: 'not_pending' });
      expect(await store.incomeInvoices.claimRead(item.id, plus(4 * MINUTE), 90_000)).toEqual({ kind: 'none' });
      expect(await store.incomeInvoices.claimRead(randomUUID(), T0, 90_000)).toEqual({ kind: 'none' });
      expect(await store.incomeInvoices.finishRead(randomUUID(), DONE, T0)).toEqual({ kind: 'not_found' });
    });

    it('a read that ends after the item left To review writes nothing it found; a failure keeps its code', async () => {
      const store = await makeStore();
      const w = await world(store);
      const gone = await w.ready();
      await store.incomeInvoices.claimRead(gone.id, T0, 90_000);
      await store.incomeInvoices.discard(w.org.id, gone.id, T0, plus(30 * DAY));
      expect(await store.incomeInvoices.finishRead(gone.id, DONE, T0)).toMatchObject({ kind: 'skipped', record: { readStatus: 'DONE', read: null, docType: null, readLeaseUntil: null } });
      const failing = await w.ready();
      await store.incomeInvoices.claimRead(failing.id, T0, 90_000);
      expect(await store.incomeInvoices.finishRead(failing.id, { status: 'FAILED', failReason: 'unreadable' }, T0)).toMatchObject({ kind: 'saved', record: { readStatus: 'FAILED', readFailReason: 'unreadable', read: null } });
    });

    it('stores the suggestion while To review, without moving the version', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      const suggestion = { action: 'attach' as const, candidates: [{ entryKind: 'RECEIVED' as const, entryId: randomUUID() }] };
      expect(await store.incomeInvoices.saveSuggestion(item.id, suggestion)).toBe(true);
      expect(await store.incomeInvoices.getById(w.org.id, item.id)).toMatchObject({ suggestion, version: 1 });
      expect(await store.incomeInvoices.saveSuggestion(item.id, null)).toBe(true);
      expect((await store.incomeInvoices.getById(w.org.id, item.id))?.suggestion).toBeNull();
      await store.incomeInvoices.discard(w.org.id, item.id, T0, plus(30 * DAY));
      expect(await store.incomeInvoices.saveSuggestion(item.id, suggestion)).toBe(false);
      expect(await store.incomeInvoices.saveSuggestion(randomUUID(), suggestion)).toBe(false);
    });

    it('cleanup takes stale uploads (row and file) and the files of discarded and moved items past purgeAfter', async () => {
      const store = await makeStore();
      const w = await world(store);
      const [stale] = await w.upload(1, { at: plus(-25 * HOUR) });
      const [fresh] = await w.upload(1, { at: plus(-1 * HOUR) });
      const old = await w.ready();
      await store.incomeInvoices.discard(w.org.id, old.id, T0, plus(-1));
      const young = await w.ready();
      await store.incomeInvoices.discard(w.org.id, young.id, T0, plus(DAY));
      const moved = await w.ready();
      await store.incomeInvoices.markMoved(w.org.id, moved.id, randomUUID(), T0, plus(-1));
      const kept = await w.ready();
      const bounds: IncomeInvoiceCleanupBounds = { now: T0, pendingUploadBefore: plus(-24 * HOUR) };
      const due = (await store.incomeInvoices.listForCleanup(bounds, 500)).map((i) => i.id);
      expect(due).toEqual(expect.arrayContaining([stale!.id, old.id, moved.id]));
      for (const id of [fresh!.id, young.id, kept.id]) expect(due).not.toContain(id);
      expect(await store.incomeInvoices.removeForCleanup(stale!.id, bounds)).toEqual({ storageKey: stale!.storageKey });
      expect(await store.incomeInvoices.getById(w.org.id, stale!.id)).toBeNull();
      expect(await store.incomeInvoices.removeForCleanup(old.id, bounds)).toEqual({ storageKey: old.storageKey });
      expect(await store.incomeInvoices.getById(w.org.id, old.id)).toMatchObject({ status: 'DISCARDED', storageKey: '', purgeAfter: null });
      expect(await store.incomeInvoices.removeForCleanup(old.id, bounds)).toBeNull();
      expect(await store.incomeInvoices.removeForCleanup(young.id, bounds)).toBeNull();
      expect(await store.incomeInvoices.removeForCleanup(kept.id, bounds)).toBeNull();
      const after = (await store.incomeInvoices.listForCleanup(bounds, 500)).map((i) => i.id);
      expect(after).not.toContain(old.id);
      expect(after).toContain(moved.id);
    });

    it('approval is claimed once: a retry answers the stored outcome, and of two at once exactly one claims', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      const outcome = { action: 'attach' as const, paymentId: randomUUID() };
      expect(await store.incomeInvoices.claimForApproval({ organizationId: w.other.id, id: item.id, userId: w.user.id, at: T0, outcome })).toEqual({ kind: 'not_found' });
      const claimed = await store.incomeInvoices.claimForApproval({ organizationId: w.org.id, id: item.id, userId: w.user.id, at: plus(MINUTE), outcome });
      expect(claimed).toMatchObject({ kind: 'claimed', record: { status: 'APPROVED', outcome, approvedAt: plus(MINUTE), approvedByUserId: w.user.id, version: 2 } });
      const retry = await store.incomeInvoices.claimForApproval({ organizationId: w.org.id, id: item.id, userId: w.user.id, at: plus(2 * MINUTE), outcome: { action: 'add', receivableId: randomUUID() } });
      expect(retry).toMatchObject({ kind: 'already_approved', outcome, record: { approvedAt: plus(MINUTE) } });

      const raced = await w.ready();
      const results = await Promise.all(
        [1, 2, 3].map((n) => store.incomeInvoices.claimForApproval({ organizationId: w.org.id, id: raced.id, userId: w.user.id, at: plus(n), outcome: { action: 'add', receivableId: randomUUID() } })),
      );
      expect(results.filter((r) => r.kind === 'claimed')).toHaveLength(1);
      expect(results.filter((r) => r.kind === 'already_approved')).toHaveLength(2);
      const winner = results.find((r) => r.kind === 'claimed');
      for (const r of results) if (r.kind === 'already_approved') expect(r.outcome).toEqual(winner?.kind === 'claimed' ? winner.record.outcome : null);

      const [pending] = await w.upload(1);
      expect(await store.incomeInvoices.claimForApproval({ organizationId: w.org.id, id: pending!.id, userId: w.user.id, at: T0, outcome })).toMatchObject({ kind: 'not_reviewable', record: { status: 'PENDING_UPLOAD' } });
    });

    it('customers.findByTaxId: the oldest active customer of the profile with that number', async () => {
      const store = await makeStore();
      const w = await world(store);
      const taxId = `5${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`;
      const archived = await store.customers.create({ organizationId: w.org.id, name: 'Old Acme', email: null, phone: null, notes: null, taxId }, plus(1));
      await store.customers.archive(w.org.id, archived.id, plus(2));
      const acme = await store.customers.create({ organizationId: w.org.id, name: 'Acme', email: null, phone: null, notes: null, taxId }, plus(3));
      await store.customers.create({ organizationId: w.org.id, name: 'Acme again', email: null, phone: null, notes: null, taxId }, plus(4));
      await store.customers.create({ organizationId: w.other.id, name: 'Elsewhere', email: null, phone: null, notes: null, taxId }, plus(0));
      expect((await store.customers.findByTaxId(w.org.id, taxId))?.id).toBe(acme.id);
      expect(await store.customers.findByTaxId(w.org.id, '000000018')).toBeNull();
    });

    it('customers.withoutTaxId: the active clients with no number, counted, the first by name (MUT-2414)', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.customers.withoutTaxId(w.org.id)).toEqual({ count: 0, first: null });
      const add = (organizationId: string, name: string, taxId?: string) => store.customers.create({ organizationId, name, email: null, phone: null, notes: null, ...(taxId === undefined ? {} : { taxId }) }, T0);
      await add(w.org.id, 'Zeina');
      const amal = await add(w.org.id, 'Amal', '');
      await add(w.org.id, 'Basma', '516123452');
      const gone = await add(w.org.id, 'Aaron');
      await store.customers.archive(w.org.id, gone.id, plus(1));
      await add(w.other.id, 'Abir');
      expect(await store.customers.withoutTaxId(w.org.id)).toEqual({ count: 2, first: { id: amal.id } });
    });

    it('payments and receivables filter by exact amount and currency', async () => {
      const store = await makeStore();
      const w = await world(store);
      const customer = await store.customers.create({ organizationId: w.org.id, name: 'Acme', email: null, phone: null, notes: null }, T0);
      const capture = async (amount: number, currency: string) =>
        (await store.payments.capture({ organizationId: w.org.id, customerId: customer.id, projectId: null, currency, amountMinor: shekels(amount), receivedOn: '2026-12-05', method: 'BANK', notes: null, createdByUserId: w.user.id, requestId: null, captureSource: null }, T0)).payment;
      const p1 = await capture(117, 'ILS');
      await capture(117, 'USD');
      await capture(118, 'ILS');
      const page = { cursor: null, limit: 50 };
      expect((await store.payments.list(w.org.id, { amountMinor: shekels(117), currency: 'ILS' }, page)).items.map((p) => p.id)).toEqual([p1.id]);
      expect((await store.payments.list(w.org.id, { amountMinor: shekels(117) }, page)).items).toHaveLength(2);
      const owed = (gross: number, currency: string) =>
        store.receivables.createAdjustment({ organizationId: w.org.id, customerId: customer.id, projectId: null, currency, netMinor: shekels(gross), vatMinor: 0n, grossMinor: shekels(gross), vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: null, dueDate: '2026-12-31', postingDate: '2026-12-05', postedAt: T0, createdByUserId: w.user.id, requestId: null }, T0);
      const r1 = await owed(500, 'ILS');
      await owed(500, 'USD');
      await owed(501, 'ILS');
      expect((await store.receivables.list(w.org.id, { amountMinor: shekels(500), currency: 'ILS' }, page)).items.map((r) => r.id)).toEqual([r1.id]);
    });

    it('external invoices: parts sit side by side, a whole one is alone, and docType is kept', async () => {
      const store = await makeStore();
      const w = await world(store);
      const entryId = randomUUID();
      const fileFor = (attachmentId: string) => ({ filename: 'z.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `org/${w.org.id}/${attachmentId}`, customerId: null, paymentId: entryId, requestId: null });
      const link = (attachmentId: string, over: { part?: boolean; docType?: 'RECEIPT' | 'DAILY_SUMMARY'; entryId?: string } = {}) =>
        store.issuing.attachExternal({ organizationId: w.org.id, entryKind: 'RECEIVED', entryId: over.entryId ?? entryId, attachmentId, number: `R-${unique()}`, documentDate: '2026-12-05', createdByUserId: w.user.id, createdAt: T0, ...(over.part === undefined ? {} : { part: over.part }), ...(over.docType ? { docType: over.docType } : {}) }, fileFor(attachmentId));
      const p1 = await link(randomUUID(), { part: true, docType: 'RECEIPT' });
      const p2 = await link(randomUUID(), { part: true, docType: 'RECEIPT' });
      expect(p1).toMatchObject({ kind: 'attached', record: { part: true, docType: 'RECEIPT' } });
      expect(p2.kind).toBe('attached');
      expect(await store.issuing.liveExternal(w.org.id, 'RECEIVED', [entryId])).toHaveLength(2);
      expect((await link(randomUUID())).kind).toBe('exists');
      const lone = randomUUID();
      const whole = await link(randomUUID(), { entryId: lone });
      expect(whole).toMatchObject({ kind: 'attached', record: { part: false, docType: null } });
      expect(await link(randomUUID(), { entryId: lone, part: true })).toMatchObject({ kind: 'exists', record: { id: whole.record.id } });
    });

    it('removeExternal keeps a file another live link still points at, and deletes it with the last', async () => {
      const store = await makeStore();
      const w = await world(store);
      const owedId = randomUUID();
      const paymentId = randomUUID();
      const attachmentId = randomUUID();
      const base = { organizationId: w.org.id, attachmentId, number: `INV-${unique()}`, documentDate: '2026-12-05', createdByUserId: w.user.id, createdAt: T0, docType: 'INVOICE_RECEIPT' as const };
      const owed = await store.issuing.attachExternal({ ...base, entryKind: 'OWED', entryId: owedId }, { filename: 'ir.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `org/${w.org.id}/${attachmentId}`, customerId: null, paymentId: null, requestId: null });
      const received = await store.issuing.attachExternal({ ...base, entryKind: 'RECEIVED', entryId: paymentId }, null);
      expect(received).toMatchObject({ kind: 'attached', record: { attachmentId } });
      await expect(store.issuing.attachExternal({ ...base, attachmentId: randomUUID(), entryKind: 'RECEIVED', entryId: randomUUID() }, null)).rejects.toThrow();
      expect(await store.issuing.removeExternal(w.org.id, owed.record.id, plus(1))).toMatchObject({ removedAt: plus(1) });
      expect(await store.attachments.getById(w.org.id, attachmentId)).toMatchObject({ id: attachmentId, kind: 'INVOICE' });
      expect(await store.issuing.removeExternal(w.org.id, received.record.id, plus(2))).toMatchObject({ removedAt: plus(2) });
      expect(await store.attachments.getById(w.org.id, attachmentId)).toBeNull();
    });

    it('removing both links of a shared file at once still deletes the file (MUT-507 review)', async () => {
      const store = await makeStore();
      const w = await world(store);
      for (let round = 0; round < 5; round += 1) {
        const attachmentId = randomUUID();
        const base = { organizationId: w.org.id, attachmentId, number: `INV-${unique()}`, documentDate: '2026-12-05', createdByUserId: w.user.id, createdAt: T0, docType: 'INVOICE_RECEIPT' as const };
        const owed = await store.issuing.attachExternal({ ...base, entryKind: 'OWED', entryId: randomUUID() }, { filename: 'ir.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `org/${w.org.id}/${attachmentId}`, customerId: null, paymentId: null, requestId: null });
        const received = await store.issuing.attachExternal({ ...base, entryKind: 'RECEIVED', entryId: randomUUID() }, null);
        await Promise.all([store.issuing.removeExternal(w.org.id, owed.record.id, plus(1)), store.issuing.removeExternal(w.org.id, received.record.id, plus(1))]);
        expect(await store.attachments.getById(w.org.id, attachmentId), `round ${round}`).toBeNull();
      }
    });

    it('a discarded, moved or approved item is never claimed or swept for its OCR read (MUT-507 review)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const [discarded, moved, approved] = [await w.ready(), await w.ready(), await w.ready()];
      await store.incomeInvoices.discard(w.org.id, discarded.id, T0, plus(30 * DAY));
      await store.incomeInvoices.markMoved(w.org.id, moved.id, randomUUID(), T0, plus(30 * DAY));
      expect(await store.incomeInvoices.claimForApproval({ organizationId: w.org.id, id: approved.id, userId: w.user.id, at: T0, outcome: { action: 'add' } })).toMatchObject({ kind: 'claimed' });
      const swept = (await store.incomeInvoices.listPendingForSweep(plus(MINUTE), 500)).map((i) => i.id);
      for (const item of [discarded, moved, approved]) {
        expect(await store.incomeInvoices.claimRead(item.id, plus(MINUTE), 90_000)).toEqual({ kind: 'none' });
        expect(swept).not.toContain(item.id);
      }
    });

    it('matchFacts (slice 4): the live link with the same number, which entries MTB3A documented, and the clients asked for', async () => {
      const store = await makeStore();
      const w = await world(store);
      const acme = await store.customers.create({ organizationId: w.org.id, name: 'Acme', email: null, phone: null, notes: null, taxId: '514141414' }, T0);
      const galil = await store.customers.create({ organizationId: w.org.id, name: 'Galil', email: null, phone: null, notes: null }, T0);
      const elsewhere = await store.customers.create({ organizationId: w.other.id, name: 'Elsewhere', email: null, phone: null, notes: null }, T0);
      const owed = () =>
        store.receivables.createAdjustment({ organizationId: w.org.id, customerId: acme.id, projectId: null, currency: 'ILS', netMinor: shekels(100), vatMinor: 0n, grossMinor: shekels(100), vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: null, dueDate: '2026-12-31', postingDate: '2026-12-01', postedAt: T0, createdByUserId: w.user.id, requestId: null }, T0);
      const paid = async () =>
        (await store.payments.capture({ organizationId: w.org.id, customerId: acme.id, projectId: null, currency: 'ILS', amountMinor: shekels(100), receivedOn: '2026-12-01', method: 'BANK', notes: null, createdByUserId: w.user.id, requestId: null, captureSource: null }, T0)).payment;
      const [invoiced, plain] = [await owed(), await owed()];
      const [receipted, unreceipted] = [await paid(), await paid()];
      await documentEntry(store, { organizationId: w.org.id, customerId: acme.id, userId: w.user.id, entry: { kind: 'receivable', id: invoiced.id }, amountMinor: shekels(100), at: plus(1) });
      await documentEntry(store, { organizationId: w.org.id, customerId: acme.id, userId: w.user.id, entry: { kind: 'payment', id: receipted.id }, amountMinor: shekels(100), at: plus(2) });
      const number = `INV-${unique()}`;
      const link = (entryId: string, at: Date, over: { organizationId?: string } = {}) => {
        const attachmentId = randomUUID();
        const organizationId = over.organizationId ?? w.org.id;
        return store.issuing.attachExternal(
          { organizationId, entryKind: 'OWED', entryId, attachmentId, number, documentDate: '2026-12-01', createdByUserId: w.user.id, createdAt: at },
          { filename: 'i.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `org/${organizationId}/${attachmentId}`, customerId: null, paymentId: null, requestId: null },
        );
      };
      await link(randomUUID(), plus(0), { organizationId: w.other.id });
      const removed = await link(randomUUID(), plus(1));
      await store.issuing.removeExternal(w.org.id, removed.record.id, plus(2));
      const first = await link(plain.id, plus(3));
      await link(randomUUID(), plus(4));

      const facts = await store.incomeInvoices.matchFacts(w.org.id, {
        number,
        receivableIds: [invoiced.id, plain.id],
        paymentIds: [receipted.id, unreceipted.id],
        customerIds: [acme.id, galil.id, elsewhere.id],
      });
      expect(facts.sameNumber).toMatchObject({ id: first.record.id, entryKind: 'OWED', entryId: plain.id, number, part: false, docType: null });
      expect(facts.documentedReceivableIds).toEqual([invoiced.id]);
      expect(facts.documentedPaymentIds).toEqual([receipted.id]);
      expect(facts.customers.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
        { id: acme.id, name: 'Acme', taxId: '514141414' },
        { id: galil.id, name: 'Galil', taxId: null },
      ]);
      expect(await store.incomeInvoices.matchFacts(w.org.id, { number: `none-${unique()}`, receivableIds: [], paymentIds: [], customerIds: [] })).toEqual({ sameNumber: null, documentedReceivableIds: [], documentedPaymentIds: [], customers: [] });
      expect((await store.incomeInvoices.matchFacts(w.other.id, { number: null, receivableIds: [invoiced.id], paymentIds: [receipted.id], customerIds: [acme.id] })).customers).toEqual([]);
    });

    // ---- MUT-509: what the portal's and the phone's lists need ------------------------------------------------------

    it('lists a set of statuses together, newest first with the same cursor (MUT-509 "All")', async () => {
      const store = await makeStore();
      const w = await world(store);
      const ALL = ['TO_REVIEW', 'APPROVED', 'MOVED'] as const;
      const toReview = await w.ready({ at: plus(1) });
      const approved = await w.ready({ at: plus(2) });
      const discarded = await w.ready({ at: plus(3) });
      const moved = await w.ready({ at: plus(4) });
      await w.upload(1, { at: plus(5) });
      await store.incomeInvoices.claimForApproval({ organizationId: w.org.id, id: approved.id, userId: w.user.id, at: T0, outcome: { action: 'add', receivableId: randomUUID() } });
      await store.incomeInvoices.discard(w.org.id, discarded.id, T0, plus(30 * DAY));
      await store.incomeInvoices.markMoved(w.org.id, moved.id, randomUUID(), T0, plus(30 * DAY));

      const page1 = await store.incomeInvoices.list(w.org.id, { status: ALL }, { cursor: null, limit: 2 });
      expect(page1.items.map((i) => [i.id, i.status])).toEqual([
        [moved.id, 'MOVED'],
        [approved.id, 'APPROVED'],
      ]);
      const page2 = await store.incomeInvoices.list(w.org.id, { status: ALL }, { cursor: page1.nextCursor, limit: 2 });
      expect(page2).toEqual({ items: [expect.objectContaining({ id: toReview.id, status: 'TO_REVIEW' })], nextCursor: null });
      expect((await store.incomeInvoices.list(w.other.id, { status: ALL }, { cursor: null, limit: 10 })).items).toEqual([]);
      // One status still lists only that one.
      expect((await store.incomeInvoices.list(w.org.id, { status: 'DISCARDED' }, { cursor: null, limit: 10 })).items.map((i) => i.id)).toEqual([discarded.id]);
    });

    it('complete stores duplicateOf on the item: the oldest earlier live item with the same bytes (MUT-509)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const digest = sha();
      const first = await w.ready({ contentSha256: digest, at: plus(1) });
      expect(first.duplicateOf).toBeNull();
      expect((await store.incomeInvoices.getById(w.org.id, first.id))!.duplicateOf).toBeNull();
      const second = await w.ready({ contentSha256: digest, at: plus(2) });
      expect(second.duplicateOf).toBe(first.id);
      expect((await store.incomeInvoices.getById(w.org.id, second.id))!.duplicateOf).toBe(first.id);
      // It stays as stored: listed, and after the first one is discarded.
      await store.incomeInvoices.discard(w.org.id, first.id, T0, plus(30 * DAY));
      expect((await store.incomeInvoices.list(w.org.id, {}, { cursor: null, limit: 10 })).items).toEqual([expect.objectContaining({ id: second.id, duplicateOf: first.id })]);
      // A file uploaded but not finished has none.
      const [pending] = await w.upload(1, { contentSha256: digest });
      expect(pending!.duplicateOf).toBeNull();
    });

    it('approvalClients: the active clients with those registration numbers, and the oldest active clients for the name match (MUT-509)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const taxId = `5${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`;
      const customer = (organizationId: string, name: string, at: Date, tax: string | null = null) => store.customers.create({ organizationId, name, email: null, phone: null, notes: null, taxId: tax }, at);
      const archived = await customer(w.org.id, 'Old Acme', plus(1), taxId);
      await store.customers.archive(w.org.id, archived.id, plus(2));
      const acme = await customer(w.org.id, 'Acme', plus(3), taxId);
      const acme2 = await customer(w.org.id, 'Acme again', plus(4), taxId);
      const galil = await customer(w.org.id, 'Galil', plus(5));
      await customer(w.other.id, 'Elsewhere', plus(0), taxId);

      const both = await store.incomeInvoices.approvalClients(w.org.id, { taxIds: [taxId, '000000018'], byName: true });
      expect(both.withTaxId).toEqual([
        { id: acme.id, name: 'Acme', taxId },
        { id: acme2.id, name: 'Acme again', taxId },
      ]);
      expect(both.active).toEqual([
        { id: acme.id, name: 'Acme', taxId },
        { id: acme2.id, name: 'Acme again', taxId },
        { id: galil.id, name: 'Galil', taxId: null },
      ]);
      // Nothing asked, nothing read.
      expect(await store.incomeInvoices.approvalClients(w.org.id, { taxIds: [], byName: false })).toEqual({ withTaxId: [], active: [] });
      expect(await store.incomeInvoices.approvalClients(w.other.id, { taxIds: [], byName: true })).toEqual({ withTaxId: [], active: [expect.objectContaining({ name: 'Elsewhere' })] });
    });

    it('a daily total is undone whole, once; a repeat writes nothing and it approves again (MUT-2793)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const ids = [(await w.ready({ at: plus(1) })).id, (await w.ready({ at: plus(2) })).id];
      const approve = (number: string) =>
        store.incomeInvoiceApprovals.approve({
          organizationId: w.org.id, userId: w.user.id, at: T0, requestId: null, requireClean: false, allowDuplicate: true, audit: () => [],
          items: ids.map((invoiceId, i) => ({ invoiceId, number: `${number}${i}`, documentDate: '2026-12-06', docType: 'RECEIPT' as const })),
          write: {
            action: 'daily',
            customer: { kind: 'walk_in', name: 'Walk-in' },
            receivable: { projectId: null, currency: 'ILS', netMinor: 1000n, vatMinor: 180n, grossMinor: 1180n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, title: null, dueDate: '2026-12-06', postingDate: '2026-12-06', postedAt: T0, createdByUserId: w.user.id, requestId: null },
            payment: { currency: 'ILS', amountMinor: 1180n, receivedOn: '2026-12-06', method: 'CASH', notes: null, requestId: null, createdByUserId: w.user.id, captureSource: 'invoice' },
          },
        });
      const first = await approve('90');
      if (first.kind !== 'approved') throw new Error(first.kind);
      const receivableId = first.made.outcome.receivableId!;
      const undo = (organizationId = w.org.id) => store.incomeInvoiceApprovals.undoDaily({ organizationId, receivableId, at: plus(MINUTE), audit: () => [] });
      expect(await undo(w.other.id)).toEqual({ kind: 'not_found' });
      const done = await undo();
      expect(done).toMatchObject({ kind: 'undone' });
      if (done.kind === 'undone') expect(done.records.map((r) => [r.status, r.outcome])).toEqual([['TO_REVIEW', null], ['TO_REVIEW', null]]);
      expect(await store.payments.getById(w.org.id, first.made.outcome.paymentId!)).toMatchObject({ status: 'REVERSED' });
      expect(await store.issuing.liveExternal(w.org.id, 'OWED', [receivableId])).toEqual([]);
      expect(await undo()).toMatchObject({ kind: 'already_undone' });
      expect(await approve('91')).toMatchObject({ kind: 'approved' });
    });
  });
}
