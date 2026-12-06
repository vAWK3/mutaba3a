import { assertNotPostedByBill } from '../bills/posted.js';
import { ApiError } from '../errors.js';
import { MAX_RECEIPTS_PER_EXPENSE } from '../expenses/compose.js';
import type { BooksCheckFindingRecord, BooksCheckFixAllRecord, BooksCheckUndoStep, ExpenseRecord, LedgerStore, UpdateExpensePatch } from '../repositories/ports.js';
import { dataFingerprint } from './fingerprint.js';

/**
 * MUT-1094 (plan D7, D8): applying a finding, Fix all exact, dismissing, and Undo. Every write goes through a store method
 * that checks the record's version (or the filing rules of `fileOntoExpense`); before anything is written the finding's
 * fingerprint is read again, so a finding whose records changed since the check is STALE and never forced. Each apply
 * keeps the steps that reverse it (`inverse`); Undo walks them backwards and stops at a record that moved since.
 * Approve is never run here. Logs and audit rows carry ids, rule codes and actions only.
 */

/** A deleted copy or extra keeps its file this long, and a fix can be undone this long. */
export const UNDO_WINDOW_MS = 30 * 24 * 60 * 60_000;
/** Fix all takes only these: sure copies, sure pairs and sure receipt ↔ expense matches (plan D3). */
export const FIX_ALL_RULES: ReadonlySet<string> = new Set(['R1', 'R2', 'R5']);

export type ApplyStore = Pick<LedgerStore, 'booksCheck' | 'expenseReceipts' | 'expenses' | 'vendors' | 'audit'>;

export interface ApplyContext {
  store: ApplyStore;
  organizationId: string;
  userId: string;
  now: Date;
  requestId: string | null;
}

export interface Applied {
  finding: BooksCheckFindingRecord;
  affected: { receipts: string[]; expenses: string[] };
}

/** `CHANGED`: its records moved since the check (MUT-1062: the row says so and offers Check again). `NOT_OPEN`: it was applied, dismissed or replaced already, nothing moved (the row just leaves). */
const stale = (reason: 'CHANGED' | 'NOT_OPEN' = 'CHANGED') => new ApiError('BOOKS_CHECK_STALE', 'The records this finding was about changed since the check; run it again', { reason });
const notApplicable = (action: string) => new ApiError('VALIDATION_FAILED', 'This finding has no fix to apply here; open it instead', { reason: 'NOT_APPLICABLE', action });

async function mustFinding(ctx: ApplyContext, id: string): Promise<BooksCheckFindingRecord> {
  const finding = await ctx.store.booksCheck.getFinding(ctx.organizationId, id);
  if (!finding) throw new ApiError('NOT_FOUND', 'No such finding');
  return finding;
}

/** The finding's records as they are now give the fingerprint it was found at, or it is STALE (marked so). */
export async function assertFresh(ctx: Pick<ApplyContext, 'store' | 'organizationId'>, finding: BooksCheckFindingRecord): Promise<void> {
  const expenseIds = [...finding.refs.expenseIds, ...finding.refs.candidates.map((c) => c.expenseId)];
  const now = await ctx.store.booksCheck.versionsOf(ctx.organizationId, finding.refs.receiptIds, expenseIds);
  if (dataFingerprint(now) === finding.dataFingerprint) return;
  await ctx.store.booksCheck.setFindingStatus(finding.id, 'OPEN', 'STALE');
  throw stale();
}

async function liveExpense(ctx: ApplyContext, id: string): Promise<ExpenseRecord> {
  const expense = await ctx.store.expenses.getById(ctx.organizationId, id);
  if (!expense) throw stale();
  return expense;
}

/** File one To-review receipt onto an expense through the library's own rules (limit, locks, already filed). */
async function fileOnto(ctx: ApplyContext, receiptId: string, expenseId: string): Promise<BooksCheckUndoStep> {
  assertNotPostedByBill(await liveExpense(ctx, expenseId));
  const result = await ctx.store.expenseReceipts.fileOntoExpense({ organizationId: ctx.organizationId, receiptId, expenseId, maxReceipts: MAX_RECEIPTS_PER_EXPENSE });
  if (result.kind === 'filed') return { op: 'unfile', receiptId, expenseId, version: result.receipt.version };
  if (result.kind === 'too_many_receipts') throw new ApiError('CONFLICT', `An expense holds at most ${MAX_RECEIPTS_PER_EXPENSE} receipts`, { reason: 'TOO_MANY_RECEIPTS' });
  throw stale();
}

const minor = (v: string | number | null | undefined): bigint | null => (v === null || v === undefined ? null : BigInt(v));

/** A patch from stored values (money as decimal strings) back to the store's shape. */
function toPatch(values: Record<string, string | number | null>): UpdateExpensePatch {
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) patch[k] = k === 'amountMinor' || k === 'vatMinor' || k === 'netMinor' ? minor(v) : v;
  return patch as UpdateExpensePatch;
}

/** R7's one field, with the values it replaces kept for Undo. */
async function setField(ctx: ApplyContext, args: BooksCheckFindingRecord['actionArgs']): Promise<BooksCheckUndoStep> {
  const expense = await liveExpense(ctx, String(args.expenseId));
  assertNotPostedByBill(expense);
  let after: Record<string, string | number | null>;
  let before: Record<string, string | number | null>;
  switch (args.field) {
    case 'categoryId':
      after = { categoryId: String(args.value) };
      before = { categoryId: expense.categoryId };
      break;
    case 'vendor': {
      const vendor = await ctx.store.vendors.resolve({ organizationId: ctx.organizationId, name: String(args.value) }, ctx.now);
      after = { vendor: String(args.value), vendorId: vendor?.id ?? null };
      before = { vendor: expense.vendor, vendorId: expense.vendorId };
      break;
    }
    case 'amountMinor':
      // With VAT recorded, the split would have to change too: that is the person's call, in the expense.
      if (expense.vatTreatment !== null) throw new ApiError('CONFLICT', 'This expense records VAT; change its amount in the expense', { reason: 'VAT_RECORDED' });
      after = { amountMinor: String(args.value), currency: expense.currency };
      before = { amountMinor: expense.amountMinor.toString(), currency: expense.currency };
      break;
    case 'vat': {
      const vat = typeof args.vatMinor === 'string' ? minor(args.vatMinor) : null;
      const rate = typeof args.vatRateBasisPoints === 'number' ? args.vatRateBasisPoints : null;
      if (vat === null || rate === null || expense.vatTreatment !== null || vat >= expense.amountMinor) throw new ApiError('CONFLICT', 'Set the VAT in the expense', { reason: 'VAT_NEEDS_PERSON' });
      after = { vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: rate, vatMinor: vat.toString(), netMinor: (expense.amountMinor - vat).toString() };
      before = { vatTreatment: null, vatRateBasisPoints: null, vatMinor: null, netMinor: null };
      break;
    }
    default:
      throw notApplicable('SET_FIELD');
  }
  const result = await ctx.store.expenses.update(ctx.organizationId, expense.id, expense.version, toPatch(after), ctx.now);
  if (result.kind !== 'updated') throw stale();
  return { op: 'patch', expenseId: expense.id, version: result.record.version, before };
}

/** Undo the steps taken so far, newest first, when a later step of the same apply failed. Best effort. */
async function rollBack(ctx: ApplyContext, steps: BooksCheckUndoStep[]): Promise<void> {
  for (const step of [...steps].reverse()) await undoStep(ctx, step).catch(() => undefined);
}

async function runAction(ctx: ApplyContext, finding: BooksCheckFindingRecord): Promise<BooksCheckUndoStep[]> {
  const args = finding.actionArgs;
  const steps: BooksCheckUndoStep[] = [];
  try {
    switch (finding.action) {
      case 'FILE_ONTO':
        steps.push(await fileOnto(ctx, String(args.receiptId), String(args.expenseId)));
        break;
      case 'FILE_TOGETHER': {
        if (!args.expenseId) throw notApplicable(finding.action);
        const expenseId = String(args.expenseId);
        for (const receiptId of (args.receiptIds as string[]) ?? []) {
          const receipt = await ctx.store.expenseReceipts.getById(ctx.organizationId, receiptId);
          if (!receipt) throw stale();
          if (receipt.filingStatus === 'FILED' && receipt.expenseId === expenseId) continue;
          steps.push(await fileOnto(ctx, receiptId, expenseId));
        }
        break;
      }
      case 'DELETE_COPY':
        for (const receiptId of (args.deleteReceiptIds as string[]) ?? []) {
          const receipt = await ctx.store.expenseReceipts.getById(ctx.organizationId, receiptId);
          if (!receipt) throw stale();
          const result = await ctx.store.booksCheck.deleteReceipt(ctx.organizationId, receiptId, receipt.version, ctx.now, new Date(ctx.now.getTime() + UNDO_WINDOW_MS));
          if (result.kind !== 'done') throw stale();
          steps.push({ op: 'restoreReceipt', receiptId, version: result.version });
        }
        break;
      case 'DELETE_EXTRA': {
        const expense = await liveExpense(ctx, String(args.deleteExpenseId));
        const result = await ctx.store.booksCheck.deleteExpense(ctx.organizationId, expense.id, expense.version, ctx.now);
        if (result.kind === 'posted') assertNotPostedByBill(expense);
        if (result.kind !== 'done') throw stale();
        steps.push({ op: 'restoreExpense', expenseId: expense.id, version: result.version, receipts: result.receipts });
        break;
      }
      case 'SET_FIELD':
        steps.push(await setField(ctx, args));
        break;
      default:
        throw notApplicable(finding.action);
    }
  } catch (err) {
    await rollBack(ctx, steps);
    throw err;
  }
  return steps;
}

function affectedOf(steps: readonly BooksCheckUndoStep[]): Applied['affected'] {
  const receipts = new Set<string>();
  const expenses = new Set<string>();
  for (const s of steps) {
    if (s.op === 'unfile') {
      receipts.add(s.receiptId);
      expenses.add(s.expenseId);
    } else if (s.op === 'restoreReceipt') receipts.add(s.receiptId);
    else {
      expenses.add(s.expenseId);
      if (s.op === 'restoreExpense') for (const r of s.receipts) receipts.add(r.id);
    }
  }
  return { receipts: [...receipts].sort(), expenses: [...expenses].sort() };
}

function audit(ctx: ApplyContext, action: string, entityId: string, metadata: Record<string, string | number>) {
  return ctx.store.audit.append({ organizationId: ctx.organizationId, actorType: 'USER', actorId: ctx.userId, action, entityType: 'books_check', entityId, metadata, requestId: ctx.requestId });
}

async function applyOne(ctx: ApplyContext, finding: BooksCheckFindingRecord, fixAllId: string | null): Promise<Applied> {
  if (finding.status !== 'OPEN') throw stale('NOT_OPEN');
  await assertFresh(ctx, finding);
  const steps = await runAction(ctx, finding);
  if (!(await ctx.store.booksCheck.markApplied(finding.id, { at: ctx.now, userId: ctx.userId, inverse: steps, fixAllId }))) {
    // Applied twice at once: the other one won; this one's writes go back.
    await rollBack(ctx, steps);
    throw stale('NOT_OPEN');
  }
  await audit(ctx, 'books_check.applied', finding.id, { rule: finding.rule, action: finding.action, confidence: finding.confidence });
  return { finding: { ...finding, status: 'APPLIED', appliedAt: ctx.now, appliedByUserId: ctx.userId, fixAllId }, affected: affectedOf(steps) };
}

/** MUT-1219 (AC8): what the person picked instead of the top candidate. */
export interface ApplyChoice {
  expenseId?: string;
}

const notACandidate = (expenseId: string) => new ApiError('VALIDATION_FAILED', 'File onto one of this finding’s matches', { field: 'expenseId', reason: 'NOT_A_CANDIDATE', expenseId });

/**
 * The finding as it is applied with the person's pick: a SUGGESTED R5 files onto any of its stored candidates; an EXACT
 * one only onto its own expense (the pick changes nothing); any other action takes no pick. Undo needs nothing more:
 * the unfile step names the expense the receipt went onto.
 */
function withChoice(finding: BooksCheckFindingRecord, choice: ApplyChoice | undefined): BooksCheckFindingRecord {
  const chosen = choice?.expenseId;
  if (chosen === undefined) return finding;
  if (finding.action !== 'FILE_ONTO') throw notACandidate(chosen);
  if (chosen === finding.actionArgs.expenseId) return finding;
  if (finding.confidence === 'EXACT' || !finding.refs.candidates.some((c) => c.expenseId === chosen)) throw notACandidate(chosen);
  return { ...finding, actionArgs: { ...finding.actionArgs, expenseId: chosen } };
}

/** `POST /v1/books-check/findings/{id}/apply`, with MUT-1219's optional pick of another candidate. */
export async function applyFinding(ctx: ApplyContext, findingId: string, choice?: ApplyChoice): Promise<Applied> {
  const finding = await mustFinding(ctx, findingId);
  if (finding.status !== 'OPEN') throw stale('NOT_OPEN');
  const applied = await applyOne(ctx, withChoice(finding, choice), null);
  // The stored finding keeps its own arguments; `affected` names the expense the receipt went onto.
  return { ...applied, finding: { ...applied.finding, actionArgs: finding.actionArgs } };
}

/** `POST /v1/books-check/findings/{id}/dismiss`: hidden until its records change (the fingerprint it was found at). */
export async function dismissFinding(ctx: ApplyContext, findingId: string): Promise<BooksCheckFindingRecord> {
  const finding = await mustFinding(ctx, findingId);
  if (finding.status !== 'OPEN' || !(await ctx.store.booksCheck.setFindingStatus(finding.id, 'OPEN', 'DISMISSED'))) throw stale('NOT_OPEN');
  await ctx.store.booksCheck.dismiss(ctx.organizationId, finding.subjectKey, finding.dataFingerprint, ctx.userId, ctx.now);
  await audit(ctx, 'books_check.dismissed', finding.id, { rule: finding.rule });
  return { ...finding, status: 'DISMISSED' };
}

/**
 * MUT-1062, `POST /v1/books-check/findings/{id}/restore`: the person takes a dismissal back. The dismissal goes; a
 * finding of the latest report is OPEN again at once, one of an older run (`rerun: true`) comes back through a new check
 * (the caller runs it), since the engine no longer emits what a dismissal held.
 */
export async function restoreFinding(ctx: ApplyContext, findingId: string): Promise<{ finding: BooksCheckFindingRecord; rerun: boolean }> {
  const finding = await mustFinding(ctx, findingId);
  if (finding.status !== 'DISMISSED') throw stale('NOT_OPEN');
  const held = (await ctx.store.booksCheck.dismissals(ctx.organizationId)).some((d) => d.subjectKey === finding.subjectKey && d.dataFingerprint === finding.dataFingerprint);
  if (!held) throw stale('NOT_OPEN');
  await ctx.store.booksCheck.undismiss(ctx.organizationId, finding.subjectKey);
  const latest = await ctx.store.booksCheck.latest(ctx.organizationId);
  const inLatest = latest?.run.id === finding.runId;
  if (inLatest) await ctx.store.booksCheck.setFindingStatus(finding.id, 'DISMISSED', 'OPEN');
  await audit(ctx, 'books_check.restored', finding.id, { rule: finding.rule });
  return { finding: { ...finding, status: inLatest ? 'OPEN' : 'DISMISSED' }, rerun: !inLatest };
}

export interface FixAllResult {
  fixAll: BooksCheckFixAllRecord;
  applied: Applied[];
  skipped: Array<{ findingId: string; reason: string }>;
}

/** `POST /v1/books-check/runs/{id}/fix-all`: the run's open EXACT R1, R2 and R5 findings, each on its own; stale ones skipped. */
export async function fixAll(ctx: ApplyContext, runId: string): Promise<FixAllResult> {
  const run = await ctx.store.booksCheck.getRun(runId);
  if (!run || run.organizationId !== ctx.organizationId) throw new ApiError('NOT_FOUND', 'No such run');
  const candidates = (await ctx.store.booksCheck.findingsOfRun(ctx.organizationId, runId)).filter((f) => f.status === 'OPEN' && f.confidence === 'EXACT' && FIX_ALL_RULES.has(f.rule));
  const applied: Applied[] = [];
  const skipped: FixAllResult['skipped'] = [];
  for (const finding of candidates) {
    try {
      applied.push(await applyOne(ctx, finding, null));
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      skipped.push({ findingId: finding.id, reason: err.code === 'BOOKS_CHECK_STALE' ? 'STALE' : String((err.details as { reason?: unknown } | undefined)?.reason ?? err.code) });
    }
  }
  const row = await ctx.store.booksCheck.createFixAll({ runId, organizationId: ctx.organizationId, userId: ctx.userId, at: ctx.now, findingIds: applied.map((a) => a.finding.id) });
  await audit(ctx, 'books_check.fix_all', row.id, { applied: applied.length, skipped: skipped.length });
  return { fixAll: row, applied: applied.map((a) => ({ ...a, finding: { ...a.finding, fixAllId: row.id } })), skipped };
}

async function undoStep(ctx: ApplyContext, step: BooksCheckUndoStep): Promise<'done' | 'CHANGED' | 'GONE'> {
  const { store, organizationId, now } = ctx;
  let kind: string;
  switch (step.op) {
    case 'unfile':
      kind = (await store.booksCheck.unfileReceipt(organizationId, step.receiptId, step.expenseId, step.version)).kind;
      break;
    case 'restoreReceipt':
      kind = (await store.booksCheck.restoreReceipt(organizationId, step.receiptId, step.version, now)).kind;
      break;
    case 'restoreExpense':
      kind = (await store.booksCheck.restoreExpense(organizationId, step.expenseId, step.version, step.receipts, now)).kind;
      break;
    case 'patch': {
      const result = await store.expenses.update(organizationId, step.expenseId, step.version, toPatch(step.before), now);
      kind = result.kind === 'updated' ? 'done' : result.kind;
      break;
    }
  }
  return kind === 'done' ? 'done' : kind === 'stale' ? 'CHANGED' : 'GONE';
}

/** Undo one applied finding's steps, newest first; the first record that moved since stops it (`reason`). */
async function undoOne(ctx: ApplyContext, finding: BooksCheckFindingRecord): Promise<{ undone: true } | { undone: false; reason: string }> {
  if (finding.status !== 'APPLIED') return { undone: false, reason: 'NOT_APPLIED' };
  for (const step of [...((await ctx.store.booksCheck.inverseOf(finding.id)) ?? [])].reverse()) {
    const outcome = await undoStep(ctx, step);
    if (outcome !== 'done') return { undone: false, reason: outcome };
  }
  await ctx.store.booksCheck.setFindingStatus(finding.id, 'APPLIED', 'UNDONE');
  await audit(ctx, 'books_check.undone', finding.id, { rule: finding.rule, action: finding.action });
  return { undone: true };
}

const expired = (at: Date | null, now: Date) => !at || now.getTime() - at.getTime() > UNDO_WINDOW_MS;
const undoExpired = () => new ApiError('BOOKS_CHECK_UNDO_EXPIRED', 'This fix is past its 30-day undo window');

/** `POST /v1/books-check/findings/{id}/undo`: one row's Undo. */
export async function undoFinding(ctx: ApplyContext, findingId: string): Promise<{ undone: boolean; reason?: string }> {
  const finding = await mustFinding(ctx, findingId);
  if (finding.status === 'APPLIED' && expired(finding.appliedAt, ctx.now)) throw undoExpired();
  const outcome = await undoOne(ctx, finding);
  return outcome.undone ? { undone: true } : { undone: false, reason: outcome.reason };
}

/** `POST /v1/books-check/fix-alls/{id}/undo`: every item whose records haven't moved; the rest with a reason. */
export async function undoFixAll(ctx: ApplyContext, fixAllId: string): Promise<{ undone: string[]; notUndone: Array<{ findingId: string; reason: string }> }> {
  const row = await ctx.store.booksCheck.getFixAll(ctx.organizationId, fixAllId);
  if (!row) throw new ApiError('NOT_FOUND', 'No such Fix all');
  if (expired(row.appliedAt, ctx.now)) throw undoExpired();
  const undone: string[] = [];
  const notUndone: Array<{ findingId: string; reason: string }> = [];
  for (const findingId of [...row.findingIds].reverse()) {
    const finding = await ctx.store.booksCheck.getFinding(ctx.organizationId, findingId);
    const outcome = finding ? await undoOne(ctx, finding) : { undone: false as const, reason: 'GONE' };
    if (outcome.undone) undone.push(findingId);
    else notUndone.push({ findingId, reason: outcome.reason });
  }
  await ctx.store.booksCheck.markFixAllUndone(row.id, ctx.now);
  return { undone: undone.reverse(), notUndone: notUndone.reverse() };
}
