import { describe, expect, it } from 'vitest';
import type { CreateExpenseReceiptInput, LedgerStore, Organization, ReceiptSuggestion } from '../ports.js';

/** MUT-441 storage contract: the server's reading state — set with READY, claimed under a lease, ended once, swept, and the grant backlog. */
export function describeLedgerStoreReceiptReadingContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 9, 28, 9, 0, 0) + ms);
  const LEASE = 90_000;
  const org = (store: LedgerStore): Promise<Organization> =>
    store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });

  async function world(store: LedgerStore) {
    const a = await org(store);
    const b = await org(store);
    const person = async () =>
      (await store.users.create({ email: `p-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) })).user;
    const user = await person();
    const upload = (over: Partial<CreateExpenseReceiptInput> = {}): CreateExpenseReceiptInput => ({
      organizationId: a.id,
      expenseId: null,
      filename: 'scan.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 2048,
      receivedOn: '2026-10-28',
      uploadedByUserId: user.id,
      requestId: null,
      ...over,
    });
    const started = async (over: Partial<CreateExpenseReceiptInput> = {}) => {
      const r = await store.expenseReceipts.create(upload(over), at(0));
      return (await store.expenseReceipts.setKey(r.organizationId, r.id, `org/${r.organizationId}/expense-receipts/${r.id}`))!;
    };
    /** A library receipt completed with the server asked to read it. */
    const pending = async (over: Partial<CreateExpenseReceiptInput> = {}, ms = 1) => {
      const r = await started(over);
      return (await store.expenseReceipts.complete(r.organizationId, r.id, at(ms), 'PENDING'))!;
    };
    return { a, b, user, person, started, pending };
  }

  const read: ReceiptSuggestion = { readerVersion: 'server-ocr-test-1', date: { value: '2026-10-28', source: 'ocr', confidence: 0.9 }, totalMinor: { value: '1540', source: 'ocr', confidence: 0.8 } };

  describe(`${name} LedgerStore receipt reading contract (MUT-441)`, () => {
    it('complete sets the reading state in the same update as READY, and only on that flip', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.pending({}, 5);
      // Absent reads as 0 and null (a memory record carries only what was set).
      expect(r).toMatchObject({ status: 'READY', readStatus: 'PENDING', readRequestedAt: at(5) });
      expect([r.readAttempts ?? 0, r.readLeaseUntil ?? null]).toEqual([0, null]);
      const again = await store.expenseReceipts.complete(w.a.id, r.id, at(9), 'SKIPPED');
      expect(again).toMatchObject({ readStatus: 'PENDING', readRequestedAt: at(5) });
      const plain = await w.started();
      expect((await store.expenseReceipts.complete(w.a.id, plain.id, at(5)))?.readStatus ?? 'NONE').toBe('NONE');
      const skipped = await w.started();
      const skippedNow = await store.expenseReceipts.complete(w.a.id, skipped.id, at(5), 'SKIPPED');
      expect([skippedNow?.readStatus, skippedNow?.readRequestedAt ?? null]).toEqual(['SKIPPED', null]);
    });

    it('claimRead takes a free lease once: busy while it lives, claimable again once it lapses, none when not PENDING', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.pending();
      const first = await store.expenseReceipts.claimRead(r.id, at(10), LEASE);
      expect(first).toMatchObject({ kind: 'claimed', record: { id: r.id, readAttempts: 1, readLeaseUntil: at(10 + LEASE), version: r.version } });
      expect(await store.expenseReceipts.claimRead(r.id, at(20), LEASE)).toEqual({ kind: 'busy' });
      expect(first.kind === 'claimed' && first.record.readFirstClaimedAt).toEqual(at(10));
      const lapsed = await store.expenseReceipts.claimRead(r.id, at(11 + LEASE), LEASE);
      // The give-up clock starts at the first claim and stays there (MUT-441 review).
      expect(lapsed).toMatchObject({ kind: 'claimed', record: { readAttempts: 2, readFirstClaimedAt: at(10) } });
      const plain = await w.started();
      await store.expenseReceipts.complete(w.a.id, plain.id, at(1));
      expect(await store.expenseReceipts.claimRead(plain.id, at(10), LEASE)).toEqual({ kind: 'none' });
      expect(await store.expenseReceipts.claimRead('00000000-0000-4000-8000-0000000000ff', at(10), LEASE)).toEqual({ kind: 'none' });
    });

    it('two claims at the same instant: exactly one wins', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.pending();
      const results = await Promise.all([1, 2, 3, 4].map(() => store.expenseReceipts.claimRead(r.id, at(10), LEASE)));
      expect(results.filter((c) => c.kind === 'claimed')).toHaveLength(1);
      expect((await store.expenseReceipts.getById(w.a.id, r.id))?.readAttempts).toBe(1);
    });

    it('releaseRead frees the lease of a PENDING receipt', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.pending();
      await store.expenseReceipts.claimRead(r.id, at(10), LEASE);
      await store.expenseReceipts.releaseRead(r.id);
      expect(await store.expenseReceipts.claimRead(r.id, at(11), LEASE)).toMatchObject({ kind: 'claimed', record: { readAttempts: 2 } });
    });

    it('finishRead DONE writes the suggestion at the expected version only, bumps the version, frees the lease', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.pending();
      await store.expenseReceipts.claimRead(r.id, at(10), LEASE);
      // The person edits under the read: the version moves.
      const theirs: ReceiptSuggestion = { readerVersion: 'phone-1', totalMinor: { value: '9', source: 'ocr', confidence: 0.9 } };
      const edited = await store.expenseReceipts.setSuggested(w.a.id, r.id, r.version, theirs);
      expect(edited.kind).toBe('updated');
      const stale = await store.expenseReceipts.finishRead(r.id, r.version, { status: 'DONE', suggested: read });
      expect(stale).toMatchObject({ kind: 'stale', record: { version: r.version + 1, suggested: theirs } });
      const saved = await store.expenseReceipts.finishRead(r.id, r.version + 1, { status: 'DONE', suggested: { ...read, totalMinor: theirs.totalMinor } });
      expect(saved).toMatchObject({ kind: 'saved', record: { readStatus: 'DONE', readLeaseUntil: null, version: r.version + 2, suggested: { totalMinor: theirs.totalMinor, date: read.date } } });
      expect(await store.expenseReceipts.finishRead(r.id, r.version + 2, { status: 'FAILED', failReason: 'timeout' })).toEqual({ kind: 'not_pending' });
    });

    it('finishRead FAILED keeps the reason and the version; DONE with nothing to write keeps the suggestion', async () => {
      const store = await makeStore();
      const w = await world(store);
      const failing = await w.pending();
      expect(await store.expenseReceipts.finishRead(failing.id, 999, { status: 'FAILED', failReason: 'unreadable' })).toMatchObject({ kind: 'saved', record: { readStatus: 'FAILED', readFailReason: 'unreadable', version: failing.version } });
      const empty = await w.pending();
      expect(await store.expenseReceipts.finishRead(empty.id, empty.version, { status: 'DONE' })).toMatchObject({ kind: 'saved', record: { readStatus: 'DONE', suggested: null, version: empty.version } });
    });

    it('MUT-514: finishRead DONE keeps the read\'s identifiers, with or without a suggestion; the library page carries them back', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect((await store.expenseReceipts.getById(w.a.id, (await w.pending()).id))?.readIdentifiers ?? null).toBeNull();
      const withFields = await w.pending();
      const ids = { buyer: ['0529876543', '520022732'], vendor: ['123456782'] };
      expect(await store.expenseReceipts.finishRead(withFields.id, withFields.version, { status: 'DONE', suggested: read, identifiers: ids })).toMatchObject({ kind: 'saved', record: { readIdentifiers: ids, version: withFields.version + 1 } });
      const nothingAdded = await w.pending();
      expect(await store.expenseReceipts.finishRead(nothingAdded.id, 999, { status: 'DONE', identifiers: { buyer: [], vendor: ['035551234'] } })).toMatchObject({ kind: 'saved', record: { readIdentifiers: { buyer: [], vendor: ['035551234'] } } });
      const page = await store.expenseReceipts.list(w.a.id, {}, { limit: 200, cursor: null });
      expect(page.items.find((r) => r.id === withFields.id)?.readIdentifiers).toEqual(ids);
      // A failed read writes none.
      const failing = await w.pending();
      await store.expenseReceipts.finishRead(failing.id, failing.version, { status: 'FAILED', failReason: 'unreadable' });
      expect((await store.expenseReceipts.getById(w.a.id, failing.id))?.readIdentifiers ?? null).toBeNull();
    });

    it('MUT-514: listServerReadToReview and resetForReread: a server-read To-review receipt read again from scratch, guarded', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.pending();
      await store.expenseReceipts.claimRead(r.id, at(10), LEASE);
      await store.expenseReceipts.finishRead(r.id, r.version, { status: 'DONE', suggested: read });
      const phoneLast = await w.pending();
      await store.expenseReceipts.claimRead(phoneLast.id, at(10), LEASE);
      await store.expenseReceipts.finishRead(phoneLast.id, phoneLast.version, { status: 'DONE', suggested: { ...read, readerVersion: 'phone-1' } });
      const inFlight = await w.pending();
      const ids = (await store.expenseReceipts.listServerReadToReview()).map((x) => x.id);
      expect(ids).toContain(r.id);
      expect(ids).not.toContain(phoneLast.id);
      expect(ids).not.toContain(inFlight.id);
      const done = (await store.expenseReceipts.getById(w.a.id, r.id))!;
      expect(await store.expenseReceipts.resetForReread(r.id, done.version - 1, null, at(99))).toBe(false);
      const kept = { readerVersion: read.readerVersion, date: { value: '2026-10-28', source: 'qr' as const, confidence: 1 } };
      expect(await store.expenseReceipts.resetForReread(r.id, done.version, kept, at(99))).toBe(true);
      const after = (await store.expenseReceipts.getById(w.a.id, r.id))!;
      expect(after).toMatchObject({ suggested: kept, version: done.version + 1, readStatus: 'PENDING', readRequestedAt: at(99), readAttempts: 0, readFirstClaimedAt: null, readLeaseUntil: null });
      // PENDING now: neither listed nor reset again.
      expect((await store.expenseReceipts.listServerReadToReview()).map((x) => x.id)).not.toContain(r.id);
      expect(await store.expenseReceipts.resetForReread(r.id, after.version, null, at(100))).toBe(false);
      expect((await store.expenseReceipts.listPendingForSweep(at(100), 100)).map((x) => x.id)).toContain(r.id);
    });

    it('F8: a deleted or FILED receipt becomes SKIPPED and is given no suggestion, and says which (MUT-590)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const deleted = await w.pending();
      await store.expenseReceipts.softDelete(w.a.id, deleted.id, at(3));
      expect(await store.expenseReceipts.finishRead(deleted.id, deleted.version, { status: 'DONE', suggested: read })).toEqual({ kind: 'skipped', reason: 'deleted' });
      const e = await store.expenses.create({ organizationId: w.a.id, occurredOn: '2026-10-28', amountMinor: 100n, currency: 'ILS', title: null, vendor: 'Cafe', categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: w.user.id }, at(4));
      const filed = await w.pending();
      const result = await store.expenseReceipts.fileOntoExpense({ organizationId: w.a.id, receiptId: filed.id, expenseId: e.id, maxReceipts: 10 });
      expect(result.kind).toBe('filed');
      const before = (await store.expenseReceipts.getById(w.a.id, filed.id))!;
      expect(await store.expenseReceipts.finishRead(filed.id, before.version, { status: 'DONE', suggested: read })).toEqual({ kind: 'skipped', reason: 'filed' });
      expect(await store.expenseReceipts.getById(w.a.id, filed.id)).toMatchObject({ readStatus: 'SKIPPED', suggested: null, version: before.version });
    });

    it('listPendingForSweep: PENDING with a free or lapsed lease, oldest request first, any profile', async () => {
      const store = await makeStore();
      const w = await world(store);
      const older = await w.pending({}, 1);
      const held = await w.pending({}, 2);
      const lapsed = await w.pending({ organizationId: w.b.id }, 3);
      await store.expenseReceipts.claimRead(held.id, at(100), LEASE);
      await store.expenseReceipts.claimRead(lapsed.id, at(100), LEASE);
      const done = await w.pending({}, 4);
      await store.expenseReceipts.finishRead(done.id, done.version, { status: 'FAILED', failReason: 'unreadable' });
      const ids = (await store.expenseReceipts.listPendingForSweep(at(200 + LEASE), 100)).map((r) => r.id);
      expect(ids.filter((id) => [older.id, held.id, lapsed.id, done.id].includes(id))).toEqual([older.id, held.id, lapsed.id]);
      const live = (await store.expenseReceipts.listPendingForSweep(at(150), 100)).map((r) => r.id);
      expect(live).toContain(older.id);
      expect(live).not.toContain(held.id);
    });

    it('markBacklogPending: the uploader\'s To-review READY receipts never asked and missing a field, once', async () => {
      const store = await makeStore();
      const w = await world(store);
      const someoneElse = await w.person();
      const waiting = await w.started();
      await store.expenseReceipts.complete(w.a.id, waiting.id, at(1));
      const otherProfile = await w.started({ organizationId: w.b.id });
      await store.expenseReceipts.complete(w.b.id, otherProfile.id, at(1));
      const unfinished = await w.started();
      const notMine = await w.started({ uploadedByUserId: someoneElse.id });
      await store.expenseReceipts.complete(w.a.id, notMine.id, at(1));
      const already = await w.pending();
      const f = (value: string) => ({ value, source: 'ocr' as const, confidence: 0.9 });
      const complete = await w.started({ suggested: { readerVersion: 'p', date: f('2026-10-28'), totalMinor: f('1'), currency: f('ILS'), vatMinor: f('1'), vatRateBasisPoints: { value: 1, source: 'ocr', confidence: 0.9 }, vendorName: f('x'), registrationNo: f('520022732'), phone: f('1'), email: f('a@b.co') } });
      await store.expenseReceipts.complete(w.a.id, complete.id, at(1));

      const onA = await store.expenseReceipts.markBacklogPending({ userId: w.user.id, organizationId: w.a.id }, at(50));
      expect(onA).toEqual([waiting.id]);
      const all = await store.expenseReceipts.markBacklogPending({ userId: w.user.id }, at(60));
      expect(all).toEqual([otherProfile.id]);
      expect(await store.expenseReceipts.markBacklogPending({ userId: w.user.id }, at(70))).toEqual([]);
      expect(await store.expenseReceipts.getById(w.a.id, waiting.id)).toMatchObject({ readStatus: 'PENDING', readRequestedAt: at(50) });
      for (const id of [unfinished.id, notMine.id, complete.id]) expect((await store.expenseReceipts.getById(w.a.id, id))?.readStatus ?? 'NONE').toBe('NONE');
      expect((await store.expenseReceipts.getById(w.a.id, already.id))?.readRequestedAt).toEqual(at(1));
      // MUT-659: with no userId, everyone's never-asked receipts (here: the other person's) move too.
      // The Postgres contract shares one database across tests, so other tests' never-asked receipts can move here too:
      // assert on this world's receipts only.
      const mine = new Set([waiting.id, otherProfile.id, unfinished.id, notMine.id, already.id, complete.id]);
      const everyone = await store.expenseReceipts.markBacklogPending({}, at(80));
      expect(everyone.filter((id) => mine.has(id))).toEqual([notMine.id]);
      expect((await store.expenseReceipts.markBacklogPending({}, at(90))).filter((id) => mine.has(id))).toEqual([]);
    });

    it('MUT-557 (A2): a never-read receipt with every field that reads as a big ILS invoice without an allocation number is picked once', async () => {
      const store = await makeStore();
      const w = await world(store);
      const f = (value: string) => ({ value, source: 'ocr' as const, confidence: 0.9 });
      const every = { readerVersion: 'p', date: f('2026-10-28'), currency: f('ILS'), vatRateBasisPoints: { value: 1800, source: 'ocr' as const, confidence: 0.9 }, vendorName: f('x'), registrationNo: f('520022732'), phone: f('1'), email: f('a@b.co') };
      // ₪6,000 net + ₪1,080 VAT: above the ₪5,000 threshold.
      const big = await w.started({ suggested: { ...every, totalMinor: f('708000'), vatMinor: f('108000') } });
      await store.expenseReceipts.complete(w.a.id, big.id, at(1));
      const withNumber = await w.started({ suggested: { ...every, totalMinor: f('708000'), vatMinor: f('108000'), allocationNumber: f('304512876') } });
      await store.expenseReceipts.complete(w.a.id, withNumber.id, at(1));
      const small = await w.started({ suggested: { ...every, totalMinor: f('59000'), vatMinor: f('9000') } });
      await store.expenseReceipts.complete(w.a.id, small.id, at(1));

      expect(await store.expenseReceipts.markBacklogPending({ userId: w.user.id }, at(50))).toEqual([big.id]);
      expect(await store.expenseReceipts.markBacklogPending({ userId: w.user.id }, at(60))).toEqual([]);
      for (const id of [withNumber.id, small.id]) expect((await store.expenseReceipts.getById(w.a.id, id))?.readStatus ?? 'NONE').toBe('NONE');
    });

    it('MUT-1009: markAiPending only on a live, reviewable receipt with no OCR read running and no AI read before', async () => {
      const store = await makeStore();
      const w = await world(store);
      const reading = await w.pending();
      expect(await store.expenseReceipts.markAiPending(reading.id, at(5))).toBeNull();
      const done = await w.started();
      await store.expenseReceipts.complete(w.a.id, done.id, at(1));
      const marked = await store.expenseReceipts.markAiPending(done.id, at(5));
      expect(marked).toMatchObject({ id: done.id, aiReadStatus: 'PENDING', aiReadRequestedAt: at(5), version: done.version });
      // Once ever: a second ask changes nothing.
      expect(await store.expenseReceipts.markAiPending(done.id, at(6))).toBeNull();
      const gone = await w.started();
      await store.expenseReceipts.complete(w.a.id, gone.id, at(1));
      await store.expenseReceipts.softDelete(w.a.id, gone.id, at(2));
      expect(await store.expenseReceipts.markAiPending(gone.id, at(5))).toBeNull();
    });

    it('MUT-1009: the AI read has its own lease and attempts, ends once, and writes only at the expected version', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.started({ suggested: read });
      await store.expenseReceipts.complete(w.a.id, r.id, at(1));
      await store.expenseReceipts.markAiPending(r.id, at(2));
      const AI_LEASE = 200_000;
      const first = await store.expenseReceipts.claimAiRead(r.id, at(10), AI_LEASE);
      expect(first).toMatchObject({ kind: 'claimed', record: { aiReadAttempts: 1, aiReadLeaseUntil: at(10 + AI_LEASE) } });
      expect(await store.expenseReceipts.claimAiRead(r.id, at(20), AI_LEASE)).toEqual({ kind: 'busy' });
      // The OCR read's own state is untouched.
      expect((await store.expenseReceipts.claimRead(r.id, at(20), LEASE)).kind).toBe('none');
      // The sweep is global and a Prisma store is one database shared by every test: look at this receipt only.
      const swept = async () => (await store.expenseReceipts.listAiPendingForSweep(at(20), 1000)).map((x) => x.id).filter((id) => id === r.id);
      expect(await swept()).toEqual([]);
      await store.expenseReceipts.releaseAiRead(r.id);
      expect(await swept()).toEqual([r.id]);
      const claimed = await store.expenseReceipts.claimAiRead(r.id, at(30), AI_LEASE);
      const version = claimed.kind === 'claimed' ? claimed.record.version : -1;
      const merged: ReceiptSuggestion = { ...read, vendorName: { value: 'Cafe', source: 'ai', confidence: 0.9 } };
      const recheck = { ocrTotalMinor: '1540', ocrConfidence: 0.8, aiTotalMinor: '1540', outcome: 'agreed' as const };
      expect((await store.expenseReceipts.finishAiRead(r.id, version + 1, { status: 'DONE', suggested: merged, recheck })).kind).toBe('stale');
      const saved = await store.expenseReceipts.finishAiRead(r.id, version, { status: 'DONE', suggested: merged, recheck });
      expect(saved).toMatchObject({ kind: 'saved', record: { aiReadStatus: 'DONE', aiReadAttempts: 2, aiReadLeaseUntil: null, version: version + 1, suggested: merged, aiRecheck: recheck } });
      expect((await store.expenseReceipts.finishAiRead(r.id, version + 1, { status: 'FAILED', failReason: 'timeout' })).kind).toBe('not_pending');
    });

    it('MUT-1009: an AI read ending on a filed or deleted receipt writes nothing (SKIPPED); a SKIPPED reason is kept', async () => {
      const store = await makeStore();
      const w = await world(store);
      const r = await w.started({ suggested: read });
      await store.expenseReceipts.complete(w.a.id, r.id, at(1));
      await store.expenseReceipts.markAiPending(r.id, at(2));
      await store.expenseReceipts.softDelete(w.a.id, r.id, at(3));
      expect(await store.expenseReceipts.finishAiRead(r.id, r.version, { status: 'DONE', suggested: { ...read, vendorName: { value: 'x', source: 'ai', confidence: 0.9 } } })).toEqual({ kind: 'skipped', reason: 'deleted' });
      const capped = await w.started({ suggested: read });
      await store.expenseReceipts.complete(w.a.id, capped.id, at(1));
      await store.expenseReceipts.markAiPending(capped.id, at(2));
      const ended = await store.expenseReceipts.finishAiRead(capped.id, capped.version, { status: 'SKIPPED', failReason: 'cap' });
      expect(ended).toMatchObject({ kind: 'saved', record: { aiReadStatus: 'SKIPPED', aiReadFailReason: 'cap', suggested: read } });
    });

    it('vendors.findByRegistration finds the profile\'s vendor by its registration key, never another profile\'s', async () => {
      const store = await makeStore();
      const w = await world(store);
      const v = await store.vendors.resolve({ organizationId: w.a.id, name: 'Shufersal', registrationNo: '520022732' }, at(1));
      expect((await store.vendors.findByRegistration(w.a.id, '52-002273-2'))?.id).toBe(v!.id);
      expect(await store.vendors.findByRegistration(w.b.id, '520022732')).toBeNull();
      expect(await store.vendors.findByRegistration(w.a.id, '12')).toBeNull();
    });
    it('MUT-1363: profilesHoldingHashes answers live READY receipts of the named profiles only, oldest first, one row per holder', async () => {
      const store = await makeStore();
      const w = await world(store);
      const hash = `${unique()}${unique()}`.padEnd(64, 'c').slice(0, 64);
      const ready = async (organizationId: string, ms: number, withHash: string | null = hash) => {
        const r = await store.expenseReceipts.create({ organizationId, expenseId: null, filename: 'scan.jpg', mimeType: 'image/jpeg', sizeBytes: 2048, receivedOn: '2026-10-28', uploadedByUserId: w.user.id, requestId: null }, at(ms));
        await store.expenseReceipts.setKey(organizationId, r.id, `org/${organizationId}/expense-receipts/${r.id}`);
        await store.expenseReceipts.complete(organizationId, r.id, at(ms));
        if (withHash) await store.expenseReceipts.setContentHash(r.id, withHash);
        return r.id;
      };
      const later = await ready(w.b.id, 20);
      const first = await ready(w.a.id, 10);
      const gone = await ready(w.a.id, 5);
      await store.expenseReceipts.softDelete(w.a.id, gone, at(30));
      const pendingOne = await w.started({ organizationId: w.b.id });
      await store.expenseReceipts.setContentHash(pendingOne.id, hash);
      await ready(w.a.id, 40, 'd'.repeat(64));
      const rows = await store.expenseReceipts.profilesHoldingHashes([w.a.id, w.b.id], [hash]);
      expect(rows.map((r) => r.id)).toEqual([first, later]);
      expect(rows.map((r) => r.organizationId)).toEqual([w.a.id, w.b.id]);
      expect((await store.expenseReceipts.profilesHoldingHashes([w.b.id], [hash])).map((r) => r.id)).toEqual([later]);
      expect(await store.expenseReceipts.profilesHoldingHashes([], [hash])).toEqual([]);
      expect(await store.expenseReceipts.profilesHoldingHashes([w.a.id], [])).toEqual([]);
    });
    it('MUT-1092: setContentHash writes a null hash once without a version bump; getForJob and listUnhashed see the rest', async () => {
      const store = await makeStore();
      const w = await world(store);
      const batch = '5d0c1a52-1f6e-4a5e-9a52-0b0c2f7f6a11';
      const one = await w.pending({ uploadBatchId: batch });
      const two = await w.pending();
      expect(one.uploadBatchId).toBe(batch);
      expect(two.uploadBatchId ?? null).toBeNull();
      expect(await store.expenseReceipts.setContentHash(one.id, 'a'.repeat(64))).toBe(true);
      expect(await store.expenseReceipts.setContentHash(one.id, 'b'.repeat(64))).toBe(false);
      const after = await store.expenseReceipts.getForJob(one.id);
      expect(after).toMatchObject({ contentSha256: 'a'.repeat(64), version: one.version, uploadBatchId: batch });
      expect(await store.expenseReceipts.getForJob('00000000-0000-4000-8000-000000000000')).toBeNull();
      // A shared database holds other tests' unhashed receipts: page through them (by id) instead of trusting the first page.
      const ids: string[] = [];
      for (let after: string | undefined; ; ) {
        const page = await store.expenseReceipts.listUnhashed(50, after);
        ids.push(...page.map((r) => r.id));
        if (page.length < 50) break;
        after = page[page.length - 1]!.id;
      }
      expect(ids).toContain(two.id);
      expect(ids).not.toContain(one.id);
      expect((await store.expenseReceipts.listUnhashed(1, two.id)).map((r) => r.id)).not.toContain(two.id);
    });
  });
}
