import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { ReceiptSuggestion } from '../../repositories/ports.js';
import { purgeBooksCheckReceiptFiles } from '../../routes/usage-prune.js';
import { batchSnapshot } from '../__fixtures__/batch-2026-12-02.js';
import { applyFinding, dismissFinding, fixAll, restoreFinding, undoFinding, undoFixAll, UNDO_WINDOW_MS, type ApplyContext } from '../apply.js';
import { startRun } from '../run.js';

/**
 * MUT-1094 (AC9): the synthetic نال batch seeded into a real store, Fix all on it, and Undo back to the state before;
 * a record edited between the check and the fix is skipped, and one edited between the fix and Undo is not undone.
 * Then each single action's apply and Undo, dismissing, the undo window, and the file purge.
 */
const USER_EMAIL = () => `books-${Math.random().toString(36).slice(2, 8)}@shop.ps`;

async function seeded() {
  const store = new MemoryLedgerStore();
  const { user, personalOrganization } = await store.users.create({
    email: USER_EMAIL(),
    displayName: 'Rana',
    passwordHash: null,
    locale: 'ar',
    personal: { name: 'Business', slug: `b-${Math.random().toString(36).slice(2, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: new Date('2026-11-01T00:00:00Z'),
  });
  const org = personalOrganization.id;
  const clock = { now: new Date('2026-12-03T10:00:00Z') };
  const snap = batchSnapshot();
  const ids = new Map<string, string>();
  for (const e of snap.expenses) {
    const created = await store.expenses.create(
      { organizationId: org, occurredOn: e.occurredOn, amountMinor: e.amountMinor, currency: e.currency, title: null, vendor: e.vendor, categoryId: null, customerId: null, projectId: null, notes: e.notes, createdByUserId: user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null },
      clock.now,
    );
    ids.set(e.id, created.id);
  }
  for (const c of snap.conversions) await store.conversions.create({ organizationId: org, occurredOn: c.occurredOn, amountMinor: c.amountMinor, currency: c.currency, toAmountMinor: c.toAmountMinor, toCurrency: c.toCurrency, notes: null, createdByUserId: user.id }, clock.now);
  for (const r of [...snap.receipts].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
    const created = await store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: r.receivedOn, uploadedByUserId: user.id, requestId: null }, new Date(r.createdAt));
    const ready = (await store.expenseReceipts.complete(org, created.id, new Date(r.createdAt)))!;
    const field = <T>(value: T) => ({ value, source: 'ocr' as const, confidence: 0.9 });
    const suggested: ReceiptSuggestion = {
      readerVersion: 'test',
      ...(r.date ? { date: field(r.date) } : {}),
      ...(r.totalMinor !== null ? { totalMinor: field(r.totalMinor.toString()) } : {}),
      ...(r.currency ? { currency: field(r.currency) } : {}),
      ...(r.vendorName ? { vendorName: field(r.vendorName) } : {}),
      ...(r.documentNumber ? { documentNumber: field(r.documentNumber) } : {}),
    };
    await store.expenseReceipts.setSuggested(org, created.id, ready.version, suggested);
    if (r.contentSha256) await store.expenseReceipts.setContentHash(created.id, r.contentSha256);
    ids.set(r.id, created.id);
  }
  const deps = { store, fx: null, logger: pino({ level: 'silent' }), now: () => clock.now };
  const ctx = (): ApplyContext => ({ store, organizationId: org, userId: user.id, now: clock.now, requestId: null });
  const organization = (await store.organizations.getById(org))!;
  const run = async () => (await startRun(deps, organization, { trigger: 'ON_DEMAND', userId: user.id })).run;
  /** What the books are, apart from versions: every receipt's filing and deletion, every expense's deletion and fields. */
  const state = async () => {
    const receipts = (await store.expenseReceipts.list(org, {}, { limit: 100, cursor: null })).items.map((r) => [r.id, r.filingStatus, r.expenseId] as const);
    const all = await store.booksCheck.snapshot(org, { expensesFrom: '2000-01-01', conversionsFrom: '2000-01-01', receiptsCreatedSince: new Date(0) });
    const expenses = all.expenses.map((e) => [e.id, e.amountMinor, e.vendor, e.categoryId, e.deletedAt] as const);
    return { receipts: receipts.sort(), expenses: expenses.sort() };
  };
  return { store, org, user, clock, ids, ctx, run, state };
}

describe('MUT-1094 Fix all and Undo on the batch (AC9)', () => {
  it('files the sure matches and the pair, deletes the two copies, and Undo restores the books as they were', async () => {
    const h = await seeded();
    const before = await h.state();
    const run = await h.run();
    const result = await fixAll(h.ctx(), run.id);
    expect(result.skipped).toEqual([]);
    expect(result.applied.map((a) => a.finding.rule).sort()).toEqual([...Array(2).fill('R1'), 'R2', ...Array(17).fill('R5')]);
    const after = await h.state();
    expect(after.receipts.filter(([, status]) => status === 'FILED')).toHaveLength(19);
    expect(after.receipts).toHaveLength(before.receipts.length - 2);
    for (const copy of ['r-copy-0', 'r-copy-3']) expect((await h.store.expenseReceipts.getForJob(h.ids.get(copy)!))?.purgeAfter?.getTime()).toBe(h.clock.now.getTime() + UNDO_WINDOW_MS);
    // Nothing is approved by a fix.
    expect((await h.store.expenseReceipts.getForJob(h.ids.get('r-usd-0')!))?.approved).toBeNull();

    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    const undo = await undoFixAll(h.ctx(), result.fixAll.id);
    expect(undo.notUndone).toEqual([]);
    expect(undo.undone).toHaveLength(20);
    expect(await h.state()).toEqual(before);
  });

  it('a record edited after the check is skipped; one edited after the fix is not undone', async () => {
    const h = await seeded();
    const run = await h.run();
    const edited = h.ids.get('e-usd-5')!;
    const e = (await h.store.expenses.getById(h.org, edited))!;
    await h.store.expenses.update(h.org, edited, e.version, { title: 'typed meanwhile' }, h.clock.now);
    const result = await fixAll(h.ctx(), run.id);
    expect(result.skipped).toEqual([{ findingId: expect.any(String), reason: 'STALE' }]);
    expect(result.applied).toHaveLength(19);
    expect((await h.store.booksCheck.getFinding(h.org, result.skipped[0]!.findingId))?.status).toBe('STALE');

    // Between the fix and its Undo, the person re-files one receipt by hand elsewhere: that one stays.
    const moved = result.applied.find((a) => a.finding.rule === 'R5')!;
    const receiptId = moved.affected.receipts[0]!;
    const r = (await h.store.expenseReceipts.getForJob(receiptId))!;
    await h.store.booksCheck.unfileReceipt(h.org, receiptId, r.expenseId!, r.version);
    const undo = await undoFixAll(h.ctx(), result.fixAll.id);
    expect(undo.notUndone).toEqual([{ findingId: moved.finding.id, reason: 'GONE' }]);
    expect(undo.undone).toHaveLength(18);
  });

  it('past 30 days Undo answers BOOKS_CHECK_UNDO_EXPIRED', async () => {
    const h = await seeded();
    const result = await fixAll(h.ctx(), (await h.run()).id);
    h.clock.now = new Date(h.clock.now.getTime() + UNDO_WINDOW_MS + 1000);
    await expect(undoFixAll(h.ctx(), result.fixAll.id)).rejects.toMatchObject({ code: 'BOOKS_CHECK_UNDO_EXPIRED' });
    await expect(undoFinding(h.ctx(), result.applied[0]!.finding.id)).rejects.toMatchObject({ code: 'BOOKS_CHECK_UNDO_EXPIRED' });
  });

  it('the prune removes a deleted copy’s file only after its window, and Undo can no longer bring it back', async () => {
    const h = await seeded();
    const removed: string[] = [];
    const storage = { remove: async (key: string) => void removed.push(key) };
    const result = await fixAll(h.ctx(), (await h.run()).id);
    expect(await purgeBooksCheckReceiptFiles(h.store, storage, h.clock.now)).toBe(0);
    h.clock.now = new Date(h.clock.now.getTime() + UNDO_WINDOW_MS + 1000);
    expect(await purgeBooksCheckReceiptFiles(h.store, storage, h.clock.now)).toBe(2);
    expect(await purgeBooksCheckReceiptFiles(h.store, storage, h.clock.now)).toBe(0);
    const copy = result.applied.find((a) => a.finding.rule === 'R1')!;
    expect(await h.store.booksCheck.restoreReceipt(h.org, copy.affected.receipts[0]!, 2, h.clock.now)).toEqual({ kind: 'gone' });
  });
});

describe('MUT-1094 one finding at a time', () => {
  it('apply, then apply again: STALE; Undo; dismiss holds on the next run until the data changes', async () => {
    const h = await seeded();
    const run = await h.run();
    const latest = (await h.store.booksCheck.latest(h.org))!;
    const slip = latest.findings.find((f) => f.rule === 'R5' && f.confidence === 'SUGGESTED')!;
    const applied = await applyFinding(h.ctx(), slip.id);
    expect(applied.finding.status).toBe('APPLIED');
    await expect(applyFinding(h.ctx(), slip.id)).rejects.toMatchObject({ code: 'BOOKS_CHECK_STALE', details: { reason: 'NOT_OPEN' } });
    expect(await undoFinding(h.ctx(), slip.id)).toEqual({ undone: true });
    expect((await h.store.booksCheck.getFinding(h.org, slip.id))?.status).toBe('UNDONE');
    expect(run.status).toBe('DONE');

    const next = await h.run();
    const again = (await h.store.booksCheck.findingsOfRun(h.org, next.id)).find((f) => f.subjectKey === slip.subjectKey)!;
    await dismissFinding(h.ctx(), again.id);
    const third = await h.run();
    expect((await h.store.booksCheck.findingsOfRun(h.org, third.id)).some((f) => f.subjectKey === slip.subjectKey)).toBe(false);
  });

  it('MUT-1062: a record edited after the check refuses with reason CHANGED (the row says so); an applied finding with NOT_OPEN', async () => {
    const h = await seeded();
    await h.run();
    const edited = h.ids.get('e-usd-5')!;
    const e = (await h.store.expenses.getById(h.org, edited))!;
    await h.store.expenses.update(h.org, edited, e.version, { title: 'typed meanwhile' }, h.clock.now);
    const finding = (await h.store.booksCheck.latest(h.org))!.findings.find((f) => f.refs.expenseIds.includes(edited) || f.refs.candidates.some((c) => c.expenseId === edited) || f.actionArgs.expenseId === edited)!;
    await expect(applyFinding(h.ctx(), finding.id)).rejects.toMatchObject({ code: 'BOOKS_CHECK_STALE', details: { reason: 'CHANGED' } });
  });

  it('MUT-1062: Restore lists a dismissal again: at once in the latest report, through a new check from an older one', async () => {
    const h = await seeded();
    await h.run();
    const first = (await h.store.booksCheck.latest(h.org))!.findings.find((f) => f.rule === 'R5' && f.confidence === 'SUGGESTED')!;
    await dismissFinding(h.ctx(), first.id);
    expect((await h.store.booksCheck.dismissedFindings(h.org)).map((f) => f.id)).toEqual([first.id]);
    expect((await h.store.booksCheck.latest(h.org))!.findings.some((f) => f.id === first.id)).toBe(false);
    expect(await restoreFinding(h.ctx(), first.id)).toMatchObject({ rerun: false, finding: { status: 'OPEN' } });
    expect((await h.store.booksCheck.latest(h.org))!.findings.some((f) => f.id === first.id)).toBe(true);
    expect(await h.store.booksCheck.dismissedFindings(h.org)).toEqual([]);
    await expect(restoreFinding(h.ctx(), first.id)).rejects.toMatchObject({ code: 'BOOKS_CHECK_STALE' });

    // dismissed, then a new check hides it (the old run's finding is what the list shows); Restore asks for a new check
    await dismissFinding(h.ctx(), first.id);
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    await h.run();
    expect((await h.store.booksCheck.latest(h.org))!.findings.some((f) => f.subjectKey === first.subjectKey)).toBe(false);
    expect((await h.store.booksCheck.dismissedFindings(h.org)).map((f) => f.id)).toEqual([first.id]);
    expect(await restoreFinding(h.ctx(), first.id)).toMatchObject({ rerun: true });
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    await h.run();
    expect((await h.store.booksCheck.latest(h.org))!.findings.some((f) => f.subjectKey === first.subjectKey)).toBe(true);
  });

  it('R6 delete-extra and R7 set-field apply and undo through versions', async () => {
    const h = await seeded();
    const keep = await h.store.expenses.create({ organizationId: h.org, occurredOn: '2026-11-05', amountMinor: 5000n, currency: 'ILS', title: null, vendor: 'Garage', categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: h.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, new Date('2026-11-05T09:00:00Z'));
    const extra = await h.store.expenses.create({ organizationId: h.org, occurredOn: '2026-11-06', amountMinor: 5000n, currency: 'ILS', title: null, vendor: 'Garage', categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: h.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, new Date('2026-11-06T09:00:00Z'));
    await h.run();
    const findings = (await h.store.booksCheck.latest(h.org))!.findings;
    const r6 = findings.find((f) => f.rule === 'R6')!;
    expect(r6.actionArgs).toEqual({ keepExpenseId: keep.id, deleteExpenseId: extra.id });
    await applyFinding(h.ctx(), r6.id);
    expect(await h.store.expenses.getById(h.org, extra.id)).toBeNull();
    expect(await undoFinding(h.ctx(), r6.id)).toEqual({ undone: true });
    expect(await h.store.expenses.getById(h.org, extra.id)).not.toBeNull();

    // MUT-1292: pick R7 by its expense, not by list position. Findings sort by subjectKey, which holds the expense's
    // random id, so "the first R7" was sometimes the one on `extra`, whose version the R6 apply and undo just moved:
    // that one is stale (409) before its action is even looked at.
    const r7On = (expenseId: string) => findings.find((f) => f.rule === 'R7' && f.action === 'OPEN_EXPENSE' && f.actionArgs.expenseId === expenseId)!;
    await expect(applyFinding(h.ctx(), r7On(keep.id).id)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(applyFinding(h.ctx(), r7On(extra.id).id)).rejects.toMatchObject({ code: 'BOOKS_CHECK_STALE' });
    expect(new ApiError('BOOKS_CHECK_STALE', 'x').status).toBe(409);
  });
});
