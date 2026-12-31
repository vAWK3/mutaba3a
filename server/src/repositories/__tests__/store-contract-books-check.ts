import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, RUN_TRIGGERS, type Finding, type RunCounts } from '../../books-check/types.js';
import { BooksCheckActionSchema, BooksCheckRuleSchema } from '../../schemas.js';
import { vendorNameKey } from '../../vendors/keys.js';
import type { CreateExpenseInput, LedgerStore } from '../ports.js';

/**
 * MUT-1060 storage contract (ADR-432): what a run reads (live READY receipts To review or recent or on an expense in the
 * window, live expenses and conversions in the window, vendors with their name keys) and how runs are kept: one RUNNING
 * run per profile (a stale one is given up on), one run per upload batch, findings land with DONE and stale the earlier
 * run's open ones, `latest` and the receipts' open findings read the newest DONE run only. Run against both stores.
 */
export function describeLedgerStoreBooksCheckContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2032, 0, 1 + Math.floor(Math.random() * 200), 9, 0, 0));
  const plus = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
  const counts: RunCounts = { byRule: { R1: 0, R2: 0, R3: 0, R4: 0, R5: 1, R6: 0, R7: 0, R8: 0, R9: 0, R10: 0, R11: 0, R12: 0, R13: 0, R14: 0, R15: 0, R16: 0, R17: 0, R18: 0, R19: 0, R20: 0, R21: 0, R22: 0, R23: 0, R24: 0, R25: 0, R26: 0, R27: 0 }, exact: 1, suggested: 0, fxSkipped: 0 };

  async function profile(store: LedgerStore) {
    const { user, personalOrganization } = await store.users.create({
      email: `books-${unique()}@shop${unique()}.ps`,
      displayName: 'Rana',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
      locale: 'ar',
      personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: T0,
    });
    return { userId: user.id, organizationId: personalOrganization.id };
  }

  const expenseInput = (organizationId: string, userId: string, over: Partial<CreateExpenseInput> = {}): CreateExpenseInput => ({
    organizationId,
    occurredOn: '2032-01-05',
    amountMinor: 1500n,
    currency: 'ILS',
    title: null,
    vendor: null,
    categoryId: null,
    customerId: null,
    projectId: null,
    notes: null,
    createdByUserId: userId,
    vatTreatment: null,
    vatRateBasisPoints: null,
    netMinor: null,
    vatMinor: null,
    allocationNumber: null,
    ...over,
  });

  async function readyReceipt(store: LedgerStore, organizationId: string, userId: string, expenseId: string | null, at: Date) {
    const r = await store.expenseReceipts.create({ organizationId, expenseId, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2032-01-05', uploadedByUserId: userId, requestId: null }, at);
    return (await store.expenseReceipts.complete(organizationId, r.id, at))!;
  }

  const finding = (subjectKey: string, receiptIds: string[]): Finding => ({
    rule: 'R5',
    confidence: 'EXACT',
    subjectKey,
    dataFingerprint: 'f'.repeat(64),
    subjectOn: '2032-01-05',
    refs: { receiptIds, expenseIds: [], candidates: [] },
    action: 'FILE_ONTO',
    actionArgs: { receiptId: receiptIds[0] ?? null, expenseId: null },
  });

  const start = (store: LedgerStore, organizationId: string, at: Date, uploadBatchId: string | null = null) =>
    store.booksCheck.startRun({ organizationId, trigger: uploadBatchId ? 'BATCH' : 'ON_DEMAND', uploadBatchId, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: at }, new Date(at.getTime() - 5 * 60_000));

  describe(`${name} LedgerStore books-check contract (MUT-1060)`, () => {
    it('MUT-2583: keeps a finding of every rule and every action: no name is longer than its column', async () => {
      const store = await makeStore();
      const { organizationId } = await profile(store);
      const { run } = (await start(store, organizationId, T0))!;
      const all = [
        ...BooksCheckActionSchema.options.map((action) => ({ ...finding(`action:${action}`, []), action })),
        ...BooksCheckRuleSchema.options.map((rule) => ({ ...finding(`rule:${rule}`, []), rule })),
      ];
      expect(await store.booksCheck.finishRun(run.id, all, counts, plus(1))).not.toBeNull();
      const kept = await store.booksCheck.latest(organizationId);
      expect(new Set(kept!.findings.map((f) => f.action))).toEqual(new Set(BooksCheckActionSchema.options));
      expect(new Set(kept!.findings.map((f) => f.rule))).toEqual(new Set(BooksCheckRuleSchema.options));
    });

    it('reads the window: To-review receipts, receipts on expenses in it, live expenses and conversions, vendors with name keys', async () => {
      const store = await makeStore();
      const { userId, organizationId } = await profile(store);
      const inside = await store.expenses.create(expenseInput(organizationId, userId, { occurredOn: '2032-01-05' }), T0);
      const outside = await store.expenses.create(expenseInput(organizationId, userId, { occurredOn: '2030-01-05' }), T0);
      const deleted = await store.expenses.create(expenseInput(organizationId, userId), T0);
      await store.expenses.softDelete(organizationId, deleted.id, T0, 'unlink');
      const toReview = await readyReceipt(store, organizationId, userId, null, T0);
      const onInside = await readyReceipt(store, organizationId, userId, inside.id, T0);
      const unfinished = await store.expenseReceipts.create({ organizationId, expenseId: null, filename: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 1, receivedOn: '2032-01-05', uploadedByUserId: userId, requestId: null }, T0);
      await store.conversions.create({ organizationId, occurredOn: '2032-01-04', amountMinor: 100n, currency: 'ILS', toAmountMinor: 27n, toCurrency: 'USD', notes: null, createdByUserId: userId }, T0);
      await store.vendors.resolve({ organizationId, name: 'The Corner Café Ltd', registrationNo: '514123456' }, T0);

      const rows = await store.booksCheck.snapshot(organizationId, { expensesFrom: '2031-01-01', conversionsFrom: '2031-01-01', receiptsCreatedSince: plus(60) });
      expect(rows.expenses.map((e) => e.id)).toEqual([inside.id]);
      expect(rows.receipts.map((r) => r.id).sort()).toEqual([toReview.id, onInside.id].sort());
      expect(rows.receipts.map((r) => r.id)).not.toContain(unfinished.id);
      expect(rows.conversions).toHaveLength(1);
      expect(rows.vendors).toEqual([expect.objectContaining({ registrationKey: '514123456', nameKeys: [vendorNameKey('The Corner Café Ltd')] })]);
      expect(outside.id).not.toBe(inside.id);
      // Another profile's rows never appear.
      const other = await profile(store);
      expect((await store.booksCheck.snapshot(other.organizationId, { expensesFrom: '2031-01-01', conversionsFrom: '2031-01-01', receiptsCreatedSince: T0 })).receipts).toEqual([]);
    });

    it('MUT-1364: sibling rows are the live READY files with one of the hashes and the live expenses with one of the amounts, per profile', async () => {
      const store = await makeStore();
      const a = await profile(store);
      const b = await profile(store);
      const hash = unique().padEnd(64, '0');
      const match = await store.expenses.create(expenseInput(b.organizationId, b.userId, { amountMinor: 4500n, occurredOn: '2032-01-05' }), T0);
      await store.expenses.create(expenseInput(b.organizationId, b.userId, { amountMinor: 4501n }), T0);
      await store.expenses.create(expenseInput(b.organizationId, b.userId, { amountMinor: 4500n, occurredOn: '2030-01-05' }), T0);
      const file = await readyReceipt(store, b.organizationId, b.userId, null, T0);
      await store.expenseReceipts.setContentHash(file.id, hash);
      const onMatch = await readyReceipt(store, b.organizationId, b.userId, match.id, T0);
      const otherFile = await readyReceipt(store, b.organizationId, b.userId, null, T0);
      await store.expenseReceipts.setContentHash(otherFile.id, unique().padEnd(64, '1'));
      // Profile a's own rows with the same hash and amount never come back for b.
      const mine = await readyReceipt(store, a.organizationId, a.userId, null, T0);
      await store.expenseReceipts.setContentHash(mine.id, hash);

      const bounds = { expensesFrom: '2031-01-01' as const, receiptsCreatedSince: plus(-60) };
      const [rows, ...rest] = await store.booksCheck.siblingRows([b.organizationId], { hashes: [hash], amounts: [4500n], bounds });
      expect(rest).toEqual([]);
      expect(rows!.organizationId).toBe(b.organizationId);
      expect(rows!.receipts.map((r) => r.id)).toEqual([file.id]);
      expect(rows!.expenses.map((e) => e.id)).toEqual([match.id]);
      expect(rows!.receiptsOnExpenses).toEqual([{ id: onMatch.id, expenseId: match.id }]);
      // MUT-2764: an expense asked for by id comes whatever its amount.
      const [named] = await store.booksCheck.siblingRows([b.organizationId], { hashes: [], amounts: [], expenseIds: [match.id], bounds });
      expect(named!.expenses.map((e) => e.id)).toEqual([match.id]);
      expect(await store.booksCheck.siblingRows([], { hashes: [hash], amounts: [4500n], bounds })).toEqual([]);
      const empty = await store.booksCheck.siblingRows([b.organizationId], { hashes: [], amounts: [], bounds });
      expect(empty).toEqual([{ organizationId: b.organizationId, receipts: [], expenses: [], receiptsOnExpenses: [] }]);
    });

    it('MUT-1804: starts a run for every trigger the code writes', async () => {
      const store = await makeStore();
      for (const trigger of RUN_TRIGGERS) {
        const { organizationId } = await profile(store);
        const started = await store.booksCheck.startRun(
          { organizationId, trigger, uploadBatchId: null, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: T0 },
          new Date(T0.getTime() - 5 * 60_000),
        );
        expect(started).toMatchObject({ created: true, run: { status: 'RUNNING', trigger } });
      }
    });

    it('one RUNNING run per profile; a stale one is given up on; one run per batch', async () => {
      const store = await makeStore();
      const { organizationId } = await profile(store);
      const first = await start(store, organizationId, T0);
      expect(first).toMatchObject({ created: true, run: { status: 'RUNNING', trigger: 'ON_DEMAND', engineVersion: ENGINE_VERSION } });
      const again = await start(store, organizationId, plus(1));
      expect(again).toEqual({ created: false, run: first.run });
      const later = await start(store, organizationId, plus(10));
      expect(later.created).toBe(true);
      expect((await store.booksCheck.newestRun(organizationId))?.id).toBe(later.run.id);
      expect(await store.booksCheck.finishRun(first.run.id, [], counts, plus(11))).toBeNull();

      const batch = '0b0e5c2a-1d47-4d8f-9a3e-2f6c1b7d9e10';
      await store.booksCheck.finishRun(later.run.id, [], counts, plus(11));
      const b1 = await start(store, organizationId, plus(20), batch);
      expect(b1.created).toBe(true);
      await store.booksCheck.finishRun(b1.run.id, [], counts, plus(21));
      expect(await start(store, organizationId, plus(30), batch)).toMatchObject({ created: false, run: { id: b1.run.id, status: 'DONE' } });
    });

    it('a finished run replaces the report: its findings are OPEN, the earlier ones STALE; a failed run changes nothing', async () => {
      const store = await makeStore();
      const { organizationId } = await profile(store);
      expect(await store.booksCheck.latest(organizationId)).toBeNull();
      const one = await start(store, organizationId, T0);
      const done = await store.booksCheck.finishRun(one.run.id, [finding('R5:b', ['rb']), finding('R5:a', ['ra'])], counts, plus(1));
      expect(done).toMatchObject({ status: 'DONE', counts, finishedAt: plus(1) });
      const latest = await store.booksCheck.latest(organizationId);
      expect(latest?.findings.map((f) => [f.subjectKey, f.status])).toEqual([
        ['R5:a', 'OPEN'],
        ['R5:b', 'OPEN'],
      ]);
      expect(latest?.findings[0]).toMatchObject({ rule: 'R5', confidence: 'EXACT', refs: { receiptIds: ['ra'] }, actionArgs: { receiptId: 'ra', expenseId: null }, subjectOn: '2032-01-05' });

      const failed = await start(store, organizationId, plus(2));
      await store.booksCheck.failRun(failed.run.id, plus(3));
      expect((await store.booksCheck.latest(organizationId))?.run.id).toBe(one.run.id);

      const two = await start(store, organizationId, plus(4));
      await store.booksCheck.finishRun(two.run.id, [finding('R5:c', ['rc'])], counts, plus(5));
      const after = await store.booksCheck.latest(organizationId);
      expect(after?.run.id).toBe(two.run.id);
      expect(after?.findings.map((f) => f.subjectKey)).toEqual(['R5:c']);
    });

    it('MUT-1061: a batch: its receipts and pending reads, its run (which never waits for another), and the settled batches with no run', async () => {
      const store = await makeStore();
      const { userId, organizationId } = await profile(store);
      const batch = '7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
      const make = async () => {
        const r = await store.expenseReceipts.create({ organizationId, expenseId: null, filename: 'b.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2032-01-05', uploadedByUserId: userId, requestId: null, uploadBatchId: batch }, T0);
        return (await store.expenseReceipts.complete(organizationId, r.id, T0, 'PENDING'))!;
      };
      const [a, b, c] = [await make(), await make(), await make()];
      expect(await store.booksCheck.batchReceipts(organizationId, batch)).toEqual({ receiptIds: [a.id, b.id, c.id].sort(), pending: 3, failed: 0 });
      expect(await store.booksCheck.settledBatchesWithoutRun(plus(-60), 3, 10)).not.toContainEqual({ organizationId, uploadBatchId: batch });
      await store.expenseReceipts.finishRead(a.id, a.version, { status: 'DONE' });
      await store.expenseReceipts.finishRead(b.id, b.version, { status: 'FAILED', failReason: 'unreadable' });
      await store.expenseReceipts.finishRead(c.id, c.version, { status: 'SKIPPED' });
      expect(await store.booksCheck.batchReceipts(organizationId, batch)).toEqual({ receiptIds: [a.id, b.id, c.id].sort(), pending: 0, failed: 1 });
      expect(await store.booksCheck.settledBatchesWithoutRun(plus(-60), 3, 1000)).toContainEqual({ organizationId, uploadBatchId: batch });
      expect(await store.booksCheck.settledBatchesWithoutRun(plus(-60), 4, 1000)).not.toContainEqual({ organizationId, uploadBatchId: batch });
      expect(await store.booksCheck.settledBatchesWithoutRun(plus(60), 3, 1000)).not.toContainEqual({ organizationId, uploadBatchId: batch });

      const going = await start(store, organizationId, T0);
      const batchRun = await start(store, organizationId, plus(1), batch);
      expect(batchRun.created).toBe(true);
      expect(batchRun.run.id).not.toBe(going.run.id);
      expect(await store.booksCheck.runForBatch(organizationId, batch)).toEqual(batchRun.run);
      expect(await store.booksCheck.getRun(batchRun.run.id)).toEqual(batchRun.run);
      expect(await store.booksCheck.settledBatchesWithoutRun(plus(-60), 3, 1000)).not.toContainEqual({ organizationId, uploadBatchId: batch });
      await store.booksCheck.finishRun(batchRun.run.id, [finding('R5:z', [a.id])], counts, plus(2));
      // A later run stales its findings; the batch's run still has them.
      await store.booksCheck.finishRun(going.run.id, [], counts, plus(3));
      expect((await store.booksCheck.findingsOfRun(organizationId, batchRun.run.id)).map((f) => [f.subjectKey, f.status])).toEqual([['R5:z', 'STALE']]);
      expect(await store.booksCheck.getRun('00000000-0000-4000-8000-000000000000')).toBeNull();
    });

    it('MUT-1094: guarded deletes, restores and unfiles go by version; an extra expense takes its receipts back To review and Undo relinks them', async () => {
      const store = await makeStore();
      const { userId, organizationId } = await profile(store);
      const expense = await store.expenses.create(expenseInput(organizationId, userId), T0);
      const onIt = await readyReceipt(store, organizationId, userId, expense.id, T0);
      const loose = await readyReceipt(store, organizationId, userId, null, T0);

      expect(await store.booksCheck.versionsOf(organizationId, [loose.id, onIt.id], [expense.id])).toEqual(expect.arrayContaining([{ id: loose.id, version: loose.version }, { id: expense.id, version: expense.version }]));
      expect(await store.booksCheck.deleteReceipt(organizationId, loose.id, loose.version + 5, plus(1), plus(100))).toEqual({ kind: 'stale' });
      expect(await store.booksCheck.deleteReceipt(organizationId, loose.id, loose.version, plus(1), plus(100))).toEqual({ kind: 'done', version: loose.version + 1 });
      expect(await store.booksCheck.versionsOf(organizationId, [loose.id], [])).toEqual([]);
      expect(await store.booksCheck.receiptsDuePurge(plus(50), 10)).not.toContainEqual(expect.objectContaining({ id: loose.id }));
      expect(await store.booksCheck.receiptsDuePurge(plus(100), 1000)).toContainEqual({ id: loose.id, storageKey: loose.storageKey });
      expect(await store.booksCheck.restoreReceipt(organizationId, loose.id, loose.version + 1, plus(200))).toEqual({ kind: 'gone' });
      expect(await store.booksCheck.restoreReceipt(organizationId, loose.id, loose.version, plus(2))).toEqual({ kind: 'stale' });
      expect(await store.booksCheck.restoreReceipt(organizationId, loose.id, loose.version + 1, plus(2))).toEqual({ kind: 'done', version: loose.version + 2 });
      expect((await store.expenseReceipts.getById(organizationId, loose.id))?.deletedAt).toBeNull();

      const removed = await store.booksCheck.deleteExpense(organizationId, expense.id, expense.version, plus(3));
      expect(removed).toEqual({ kind: 'done', version: expense.version + 1, receipts: [{ id: onIt.id, version: onIt.version + 1 }] });
      expect(await store.expenses.getById(organizationId, expense.id)).toBeNull();
      expect(await store.expenseReceipts.getById(organizationId, onIt.id)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null });
      expect(await store.booksCheck.restoreExpense(organizationId, expense.id, expense.version, [], plus(4))).toEqual({ kind: 'stale' });
      expect(await store.booksCheck.restoreExpense(organizationId, expense.id, expense.version + 1, [{ id: onIt.id, version: onIt.version + 1 }], plus(4))).toEqual({ kind: 'done', version: expense.version + 2 });
      expect(await store.expenseReceipts.getById(organizationId, onIt.id)).toMatchObject({ filingStatus: 'FILED', expenseId: expense.id, version: onIt.version + 2 });

      expect(await store.booksCheck.unfileReceipt(organizationId, onIt.id, expense.id, onIt.version)).toEqual({ kind: 'stale' });
      expect(await store.booksCheck.unfileReceipt(organizationId, onIt.id, expense.id, onIt.version + 2)).toEqual({ kind: 'done', version: onIt.version + 3 });
      expect(await store.booksCheck.unfileReceipt(organizationId, onIt.id, expense.id, onIt.version + 3)).toEqual({ kind: 'not_found' });
    });

    it('MUT-1094: applied findings keep their undo steps; a Fix all names its findings; dismissals upsert', async () => {
      const store = await makeStore();
      const { userId, organizationId } = await profile(store);
      const run = await start(store, organizationId, T0);
      await store.booksCheck.finishRun(run.run.id, [finding('R5:a', ['ra']), finding('R5:b', ['rb'])], counts, plus(1));
      const [a, b] = (await store.booksCheck.latest(organizationId))!.findings;
      const steps = [{ op: 'unfile' as const, receiptId: 'ra', expenseId: 'ea', version: 3 }];
      expect(await store.booksCheck.markApplied(a!.id, { at: plus(2), userId, inverse: steps })).toBe(true);
      expect(await store.booksCheck.markApplied(a!.id, { at: plus(2), userId, inverse: steps })).toBe(false);
      expect(await store.booksCheck.inverseOf(a!.id)).toEqual(steps);
      expect(await store.booksCheck.getFinding(organizationId, a!.id)).toMatchObject({ status: 'APPLIED', appliedByUserId: userId, appliedAt: plus(2) });
      const fix = await store.booksCheck.createFixAll({ runId: run.run.id, organizationId, userId, at: plus(3), findingIds: [a!.id] });
      expect(await store.booksCheck.getFixAll(organizationId, fix.id)).toEqual(fix);
      expect((await store.booksCheck.getFinding(organizationId, a!.id))?.fixAllId).toBe(fix.id);
      expect(await store.booksCheck.markFixAllUndone(fix.id, plus(4))).toBe(true);
      expect(await store.booksCheck.markFixAllUndone(fix.id, plus(5))).toBe(false);
      expect(await store.booksCheck.setFindingStatus(a!.id, 'APPLIED', 'UNDONE')).toBe(true);
      expect(await store.booksCheck.setFindingStatus(b!.id, 'APPLIED', 'UNDONE')).toBe(false);
      expect(await store.booksCheck.setFindingStatus(b!.id, 'OPEN', 'DISMISSED')).toBe(true);
      await store.booksCheck.dismiss(organizationId, 'R5:b', 'a'.repeat(64), userId, plus(6));
      await store.booksCheck.dismiss(organizationId, 'R5:b', 'b'.repeat(64), userId, plus(7));
      expect(await store.booksCheck.dismissals(organizationId)).toEqual([{ subjectKey: 'R5:b', dataFingerprint: 'b'.repeat(64) }]);
    });

    it('MUT-1062: the dismissed list is the findings whose dismissal still holds; Restore drops it and reopens the finding', async () => {
      const store = await makeStore();
      const { userId, organizationId } = await profile(store);
      const run = await start(store, organizationId, T0);
      await store.booksCheck.finishRun(run.run.id, [finding('R5:a', ['ra']), finding('R5:b', ['rb'])], counts, plus(1));
      const [a, b] = (await store.booksCheck.latest(organizationId))!.findings;
      expect(await store.booksCheck.dismissedFindings(organizationId)).toEqual([]);
      expect(await store.booksCheck.setFindingStatus(b!.id, 'OPEN', 'DISMISSED')).toBe(true);
      // a dismissal at another fingerprint does not hold for this finding
      await store.booksCheck.dismiss(organizationId, 'R5:b', 'a'.repeat(64), userId, plus(2));
      expect(await store.booksCheck.dismissedFindings(organizationId)).toEqual([]);
      await store.booksCheck.dismiss(organizationId, 'R5:b', 'f'.repeat(64), userId, plus(3));
      expect((await store.booksCheck.dismissedFindings(organizationId)).map((f) => f.id)).toEqual([b!.id]);
      expect(await store.booksCheck.setFindingStatus(a!.id, 'DISMISSED', 'OPEN')).toBe(false);
      await store.booksCheck.undismiss(organizationId, 'R5:b');
      expect(await store.booksCheck.dismissals(organizationId)).toEqual([]);
      expect(await store.booksCheck.dismissedFindings(organizationId)).toEqual([]);
      expect(await store.booksCheck.setFindingStatus(b!.id, 'DISMISSED', 'OPEN')).toBe(true);
      expect((await store.booksCheck.latest(organizationId))!.findings.map((f) => f.id).sort()).toEqual([a!.id, b!.id].sort());
    });

    it('MUT-1219: subjects are the live records of this profile among the ids, one row each, with only what the views draw', async () => {
      const store = await makeStore();
      const { userId, organizationId } = await profile(store);
      const withReceipt = await store.expenses.create(expenseInput(organizationId, userId, { vendor: 'Bezeq', amountMinor: 11990n, occurredOn: '2032-01-04' }), T0);
      const bare = await store.expenses.create(expenseInput(organizationId, userId, { vendor: null }), T0);
      const gone = await store.expenses.create(expenseInput(organizationId, userId), T0);
      await store.expenses.softDelete(organizationId, gone.id, T0, 'unlink');
      const filed = await readyReceipt(store, organizationId, userId, withReceipt.id, T0);
      const loose = await readyReceipt(store, organizationId, userId, null, T0);
      const suggested = { readerVersion: 't', vendorName: { value: 'Netlify', source: 'ocr' as const, confidence: 0.9 }, documentNumber: { value: 'UESWCH-00020', source: 'pdf-text' as const, confidence: 1 } };
      await store.expenseReceipts.setSuggested(organizationId, loose.id, loose.version, suggested);
      const other = await profile(store);
      const theirs = await store.expenses.create(expenseInput(other.organizationId, other.userId), T0);

      const rows = await store.booksCheck.subjects(organizationId, [filed.id, loose.id, filed.id, 'f0f0f0f0-0000-4000-8000-000000000000'], [withReceipt.id, bare.id, gone.id, theirs.id]);
      expect(rows.receipts.map((r) => r.id).sort()).toEqual([filed.id, loose.id].sort());
      expect(rows.receipts.find((r) => r.id === loose.id)).toMatchObject({ filename: 'r.pdf', mimeType: 'application/pdf', status: 'READY', filingStatus: 'TO_REVIEW', expenseId: null, suggested, approved: null });
      expect(rows.receipts.find((r) => r.id === filed.id)).toMatchObject({ filingStatus: 'FILED', expenseId: withReceipt.id });
      expect(rows.expenses.map((e) => e.id).sort()).toEqual([withReceipt.id, bare.id].sort());
      expect(rows.expenses.find((e) => e.id === withReceipt.id)).toEqual({
        id: withReceipt.id,
        vendor: 'Bezeq',
        amountMinor: 11990n,
        currency: 'ILS',
        occurredOn: '2032-01-04',
        occurredTime: null,
        categoryId: null,
        billId: null,
        billPaymentId: null,
        readyReceipts: 1,
        notes: null,
        vatMinor: null,
        statementConfirmId: null,
        statementLinkConfirmId: null,
        pictures: [expect.objectContaining({ id: filed.id, mimeType: 'application/pdf', status: 'READY' })],
      });
      expect(rows.expenses.find((e) => e.id === bare.id)?.readyReceipts).toBe(0);
      // An accountant's view: only the expenses with a receipt.
      expect((await store.booksCheck.subjects(organizationId, [], [withReceipt.id, bare.id], { expensesWithReceipt: true })).expenses.map((e) => e.id)).toEqual([withReceipt.id]);
      expect(await store.booksCheck.subjects(organizationId, [], [])).toEqual({ receipts: [], expenses: [] });
    });

    it('MUT-1219 (AC4): 500 receipts and 500 expenses come back in one read per table, well under 300 ms', async () => {
      const store = await makeStore();
      const { userId, organizationId } = await profile(store);
      const expenses = [];
      const receipts = [];
      for (let i = 0; i < 500; i += 1) {
        const e = await store.expenses.create(expenseInput(organizationId, userId, { amountMinor: BigInt(100 + i) }), T0);
        expenses.push(e.id);
        receipts.push((await readyReceipt(store, organizationId, userId, i % 2 === 0 ? e.id : null, T0)).id);
      }
      await store.booksCheck.subjects(organizationId, receipts.slice(0, 5), expenses.slice(0, 5));
      const started = performance.now();
      const rows = await store.booksCheck.subjects(organizationId, receipts, expenses);
      const ms = performance.now() - started;
      expect(rows.receipts).toHaveLength(500);
      expect(rows.expenses).toHaveLength(500);
      expect(rows.expenses.filter((e) => e.readyReceipts === 1)).toHaveLength(250);
      expect(ms).toBeLessThan(300);
    }, 60_000);

    it('MUT-1219: approve with the pair files both onto the new expense and applies the finding, all or nothing', async () => {
      const store = await makeStore();
      const { userId, organizationId } = await profile(store);
      const pairFinding = (ids: string[]): Finding => ({ ...finding(`R2:${ids.join(',')}`, ids), rule: 'R2', confidence: 'SUGGESTED', action: 'FILE_TOGETHER', actionArgs: { receiptIds: ids, expenseId: null } });
      const approved = { occurredOn: '2032-01-05', amountMinor: '1500', currency: 'ILS', vendor: null, categoryId: null };
      const approve = (receiptId: string, others: string[], findingId: string, maxReceipts = 10) =>
        store.expenseReceipts.fileAsExpenseWithPair({ organizationId, receiptId, userId, expense: expenseInput(organizationId, userId), approved, fileWith: { receiptIds: others, findingId, maxReceipts } }, plus(2));
      const expenseCount = async () => (await store.booksCheck.snapshot(organizationId, { expensesFrom: '2000-01-01', conversionsFrom: '2000-01-01', receiptsCreatedSince: new Date(0) })).expenses.length;

      const invoice = await readyReceipt(store, organizationId, userId, null, T0);
      const receipt = await readyReceipt(store, organizationId, userId, null, T0);
      const run = await start(store, organizationId, T0);
      await store.booksCheck.finishRun(run.run.id, [pairFinding([invoice.id, receipt.id])], counts, plus(1));
      const [pair] = (await store.booksCheck.latest(organizationId))!.findings;

      // Too many for one expense: nothing written.
      expect(await approve(invoice.id, [receipt.id], pair!.id, 1)).toEqual({ kind: 'pair_refused', receiptId: receipt.id, reason: 'too_many_receipts' });
      expect(await expenseCount()).toBe(0);

      const done = await approve(invoice.id, [receipt.id], pair!.id);
      if (done.kind !== 'filed') throw new Error(done.kind);
      expect(done.receipt).toMatchObject({ id: invoice.id, filingStatus: 'FILED', expenseId: done.expense.id, approved });
      expect(done.others).toEqual([expect.objectContaining({ id: receipt.id, filingStatus: 'FILED', expenseId: done.expense.id, approved: null, version: receipt.version + 1 })]);
      expect(await store.booksCheck.getFinding(organizationId, pair!.id)).toMatchObject({ status: 'APPLIED', appliedByUserId: userId, appliedAt: plus(2) });
      expect(await store.booksCheck.inverseOf(pair!.id)).toEqual([{ op: 'unfile', receiptId: receipt.id, expenseId: done.expense.id, version: receipt.version + 1 }]);
      expect(await expenseCount()).toBe(1);

      // A second pair: the other one already filed elsewhere, or the finding no longer OPEN: nothing written.
      const [c, d, e] = [await readyReceipt(store, organizationId, userId, null, T0), await readyReceipt(store, organizationId, userId, null, T0), await readyReceipt(store, organizationId, userId, null, T0)];
      const run2 = await start(store, organizationId, plus(3));
      await store.booksCheck.finishRun(run2.run.id, [pairFinding([c.id, d.id]), pairFinding([c.id, e.id])], counts, plus(4));
      const [cd, ce] = (await store.booksCheck.latest(organizationId))!.findings;
      await store.expenseReceipts.fileOntoExpense({ organizationId, receiptId: d.id, expenseId: done.expense.id, maxReceipts: 10 });
      expect(await approve(c.id, [d.id], cd!.id)).toEqual({ kind: 'pair_refused', receiptId: d.id, reason: 'already_filed' });
      await store.booksCheck.setFindingStatus(ce!.id, 'OPEN', 'STALE');
      expect(await approve(c.id, [e.id], ce!.id)).toEqual({ kind: 'finding_stale' });
      expect(await store.expenseReceipts.getById(organizationId, c.id)).toMatchObject({ filingStatus: 'TO_REVIEW', expenseId: null, version: c.version });
      expect(await store.expenseReceipts.getById(organizationId, e.id)).toMatchObject({ filingStatus: 'TO_REVIEW', version: e.version });
      expect(await expenseCount()).toBe(1);
      // The approved receipt's own refusals come first, as fileAsExpense's.
      expect(await approve(invoice.id, [c.id], cd!.id)).toEqual({ kind: 'already_filed' });
    });

    it("a receipt's open findings come from the newest DONE run only", async () => {
      const store = await makeStore();
      const { organizationId } = await profile(store);
      const one = await start(store, organizationId, T0);
      await store.booksCheck.finishRun(one.run.id, [finding('R5:x', ['rx']), finding('R5:y', ['ry', 'rz'])], counts, plus(1));
      expect((await store.booksCheck.openFindingsForReceipts(organizationId, ['rz', 'nope'])).map((f) => f.subjectKey)).toEqual(['R5:y']);
      expect(await store.booksCheck.openFindingsForReceipts(organizationId, [])).toEqual([]);
      const two = await start(store, organizationId, plus(2));
      await store.booksCheck.finishRun(two.run.id, [], counts, plus(3));
      expect(await store.booksCheck.openFindingsForReceipts(organizationId, ['rz', 'rx'])).toEqual([]);
      expect(await store.booksCheck.dismissals(organizationId)).toEqual([]);
    });

    it('MUT-2819: a resolution writes every record and the finding together or not at all, and one Undo takes it back', async () => {
      const store = await makeStore();
      const { organizationId, userId } = await profile(store);
      const stranger = await profile(store);
      const first = await store.expenses.create(expenseInput(organizationId, userId), T0);
      const second = await store.expenses.create(expenseInput(organizationId, userId, { notes: 'card' }), plus(1));
      const picture = await readyReceipt(store, organizationId, userId, second.id, plus(2));
      const { run } = (await start(store, organizationId, plus(3)))!;
      await store.booksCheck.finishRun(run.id, [finding('R6:x', [])], counts, plus(4));
      const id = (await store.booksCheck.latest(organizationId))!.findings[0]!.id;

      const input = {
        organizationId,
        userId,
        at: plus(5),
        finding: { id, from: 'OPEN' as const },
        expenses: [
          { id: first.id, version: first.version, patch: { notes: 'card', amountMinor: 1600n } },
          { id: second.id, version: second.version, remove: true },
        ],
        receipts: [{ id: picture.id, version: picture.version, expenseId: first.id }],
        purgeAfter: plus(1000),
        maxReceipts: 10,
        remember: { subjectKey: 'R6:x', dataFingerprint: 'a'.repeat(64) },
      };
      // A moved record, a picture the plan did not name, another profile and a full expense: nothing is written.
      expect(await store.booksCheck.commit({ ...input, expenses: [input.expenses[0]!, { ...input.expenses[1]!, version: 9 }] })).toEqual({ kind: 'stale' });
      expect(await store.booksCheck.commit({ ...input, receipts: [] })).toEqual({ kind: 'stale' });
      expect(await store.booksCheck.commit({ ...input, organizationId: stranger.organizationId })).toEqual({ kind: 'stale' });
      expect(await store.booksCheck.commit({ ...input, maxReceipts: 0 })).toEqual({ kind: 'too_many_receipts' });
      expect(await store.expenses.getById(organizationId, first.id)).toMatchObject({ version: first.version, notes: null, amountMinor: 1500n });
      expect(await store.expenses.getById(organizationId, second.id)).not.toBeNull();
      expect(await store.booksCheck.dismissals(organizationId)).toEqual([]);

      expect(await store.booksCheck.commit(input)).toEqual({ kind: 'done', createdExpenseId: null });
      expect(await store.expenses.getById(organizationId, first.id)).toMatchObject({ notes: 'card', amountMinor: 1600n, version: first.version + 1 });
      expect(await store.expenses.getById(organizationId, second.id)).toBeNull();
      expect(await store.expenseReceipts.getById(organizationId, picture.id)).toMatchObject({ expenseId: first.id });
      expect((await store.booksCheck.getFinding(organizationId, id))!.status).toBe('APPLIED');
      expect(await store.booksCheck.dismissals(organizationId)).toHaveLength(1);
      expect(await store.booksCheck.commit(input)).toEqual({ kind: 'stale' });

      const [step] = (await store.booksCheck.inverseOf(id))!;
      if (step?.op !== 'resolution') throw new Error('expected a resolution step');
      const back = await store.booksCheck.commit({
        organizationId,
        userId,
        at: plus(6),
        finding: { id, from: 'APPLIED' },
        expenses: step.expenses.map(({ before, ...c }) => ({ ...c, ...(before ? { patch: { notes: before.notes as string | null, amountMinor: BigInt(before.amountMinor as string) } } : {}) })),
        receipts: step.receipts,
        purgeAfter: plus(1000),
        maxReceipts: 10,
        forget: step.forget!,
      });
      expect(back).toEqual({ kind: 'done', createdExpenseId: null });
      expect(await store.expenses.getById(organizationId, first.id)).toMatchObject({ notes: null, amountMinor: 1500n });
      expect(await store.expenses.getById(organizationId, second.id)).toMatchObject({ notes: 'card' });
      expect(await store.expenseReceipts.getById(organizationId, picture.id)).toMatchObject({ expenseId: second.id });
      expect((await store.booksCheck.getFinding(organizationId, id))!.status).toBe('UNDONE');
      expect(await store.booksCheck.dismissals(organizationId)).toEqual([]);
    });

    it('MUT-2819: a resolution records the new expense, files and deletes its receipts, and refuses a finding applied meanwhile', async () => {
      const store = await makeStore();
      const { organizationId, userId } = await profile(store);
      const kept = await readyReceipt(store, organizationId, userId, null, plus(1));
      const dropped = await readyReceipt(store, organizationId, userId, null, plus(2));
      const { run } = (await start(store, organizationId, plus(3)))!;
      await store.booksCheck.finishRun(run.id, [finding('R2:x', [kept.id, dropped.id])], counts, plus(4));
      const id = (await store.booksCheck.latest(organizationId))!.findings[0]!.id;
      const input = {
        organizationId,
        userId,
        at: plus(5),
        finding: { id, from: 'OPEN' as const },
        create: expenseInput(organizationId, userId),
        expenses: [],
        receipts: [
          { id: kept.id, version: kept.version, expenseId: 'new' },
          { id: dropped.id, version: dropped.version, remove: true },
        ],
        purgeAfter: plus(1000),
        maxReceipts: 10,
      };
      await store.booksCheck.setFindingStatus(id, 'OPEN', 'DISMISSED');
      expect(await store.booksCheck.commit(input)).toEqual({ kind: 'not_open' });
      expect(await store.expenseReceipts.getById(organizationId, kept.id)).toMatchObject({ expenseId: null, filingStatus: 'TO_REVIEW' });
      expect(await store.booksCheck.subjects(organizationId, [kept.id, dropped.id], [])).toMatchObject({ receipts: { length: 2 } });
      await store.booksCheck.setFindingStatus(id, 'DISMISSED', 'OPEN');
      const done = await store.booksCheck.commit(input);
      expect(done.kind).toBe('done');
      const expenseId = (done as { createdExpenseId: string }).createdExpenseId;
      expect(await store.expenseReceipts.getById(organizationId, kept.id)).toMatchObject({ expenseId, filingStatus: 'FILED' });
      expect(await store.expenseReceipts.getById(organizationId, dropped.id)).toBeNull();
    });
  });
}
