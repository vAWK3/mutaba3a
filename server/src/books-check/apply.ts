import { assertNotPostedByBill } from '../bills/posted.js';
import type { SourceType } from '../general-ledger/journal.js';
import { assertOpenPeriod } from '../close/period.js';
import { ApiError } from '../errors.js';
import { MAX_RECEIPTS_PER_EXPENSE } from '../expenses/compose.js';
import { expenseVat, storedExpenseVat } from '../expenses/vat.js';
import { matchedToStatement } from './compare.js';
import { ownsProfile } from '../personal-profile.js';
import { ForeignKeyViolation, LockConflict, StateConflict } from '../repositories/memory.js';
import { SAME_PAYMENT_REASON } from '../repositories/ports.js';
import type { BooksCheckFindingRecord, BooksCheckFixAllRecord, BooksCheckUndoStep, ExpenseRecord, LedgerStore, Organization, PaymentMethod, UpdateExpensePatch } from '../repositories/ports.js';
import { otherRecordIds } from './engine.js';
import { dataFingerprint } from './fingerprint.js';
import { isPayrollFinding } from './payroll-findings.js';
import { joinBlock, sideOf, stays, type PaymentPairStore } from './payment-pairs.js';
import { paymentParts } from './rules/r27-same-payment.js';
import { siblingProfiles } from './siblings.js';
import { isLookalike, moneyOf } from '../payments/lookalike.js';
import { assertAccountFits } from '../payment-accounts/rules.js';

/**
 * MUT-1094 (plan D7, D8): applying a finding, Fix all exact, dismissing, and Undo. Every write goes through a store method
 * that checks the record's version (or the filing rules of `fileOntoExpense`); before anything is written the finding's
 * fingerprint is read again, so a finding whose records changed since the check is STALE and never forced. Each apply
 * keeps the steps that reverse it (`inverse`); Undo walks them backwards and stops at a record that moved since.
 * Approve is never run here. Logs and audit rows carry ids, rule codes and actions only.
 *
 * MUT-1364 (R8, ADR-502): `KEEP_ONE_OF_PAIR` is the one write in a second profile. The person picks the side to keep;
 * the copy on the other side goes, and only when the caller owns the profile it is deleted from, the two are still the
 * same person's profiles, both sides are unchanged since the check and the month is open. Its undo step names that
 * profile. "Both are right" is remembered in both profiles when the caller owns both.
 */

/** A deleted copy or extra keeps its file this long, and a fix can be undone this long. */
export const UNDO_WINDOW_MS = 30 * 24 * 60 * 60_000;
/** Fix all takes only these: sure copies, sure pairs and sure receipt ↔ expense matches (plan D3). */
export const FIX_ALL_RULES: ReadonlySet<string> = new Set(['R1', 'R2', 'R5']);

export type ApplyStore = Pick<LedgerStore, 'booksCheck' | 'expenseReceipts' | 'expenses' | 'vendors' | 'audit' | 'organizations' | 'memberships'> & { paymentAccounts?: Pick<LedgerStore['paymentAccounts'], 'getById'> };

/** MUT-1795, MUT-1804: findings whose fix opens a screen; their fingerprint is their own parts, so they are refused before the freshness read. */
const OPEN_ONLY: ReadonlySet<string> = new Set(['OPEN_NEEDS_RECEIPT', 'REVIEW_STATEMENT_ROW', 'REVIEW_EXPENSE_STATEMENT', 'REVIEW_CHEQUE', 'ADD_CHEQUE_IMAGE', 'OPEN_LEDGER']);

export interface ApplyContext {
  store: ApplyStore;
  organizationId: string;
  userId: string;
  now: Date;
  requestId: string | null;
  /** MUT-1284: the books, beneath the guard; absent while GENERAL_LEDGER is off. */
  ledger?: Pick<LedgerStore['generalLedger'], 'sync'> | null;
  /** MUT-2574: the person may not open this client's payroll. */
  payrollHidden?: boolean;
  /** MUT-2560 (R27): where payments are joined; null when the person's role may not correct them here. */
  joins?: PaymentPairStore | null;
}

/** MUT-2560: `BOTH_DOCUMENTS` needs a credit note first; the others are settled on the entries themselves. */
const notJoinable = (reason: string) => new ApiError('CONFLICT', 'These two payments can’t be made one', { reason });

export interface Applied {
  finding: BooksCheckFindingRecord;
  affected: { receipts: string[]; expenses: string[] };
}

/** `CHANGED`: its records moved since the check (MUT-1062: the row says so and offers Check again). `NOT_OPEN`: it was applied, dismissed or replaced already, nothing moved (the row just leaves). */
export const stale = (reason: 'CHANGED' | 'NOT_OPEN' = 'CHANGED') => new ApiError('BOOKS_CHECK_STALE', 'The records this finding was about changed since the check; run it again', { reason });
const notApplicable = (action: string) => new ApiError('VALIDATION_FAILED', 'This finding has no fix to apply here; open it instead', { reason: 'NOT_APPLICABLE', action });
/** MUT-1364: a copy is deleted only by someone who owns the profile it is in (the profiles route's refusal). */
const notOwner = () => new ApiError('READ_ONLY_PROFILE', 'Only an owner of that profile can delete its copy', { reason: 'NOT_OWNER' });

export async function mustFinding(ctx: ApplyContext, id: string): Promise<BooksCheckFindingRecord> {
  const finding = await ctx.store.booksCheck.getFinding(ctx.organizationId, id);
  // MUT-2574: a payroll finding does not exist for someone who may not open the client's payroll.
  if (!finding || (ctx.payrollHidden && isPayrollFinding(finding))) throw new ApiError('NOT_FOUND', 'No such finding');
  return finding;
}

/**
 * The finding's records as they are now give the fingerprint it was found at, or it is STALE (marked so). MUT-1364: an
 * R8 pair's other side is read in its own profile, so a change or a delete there makes the finding stale too.
 */
export async function assertFresh(ctx: Pick<ApplyContext, 'store' | 'organizationId'>, finding: BooksCheckFindingRecord): Promise<void> {
  const expenseIds = [...finding.refs.expenseIds, ...finding.refs.candidates.map((c) => c.expenseId)];
  const other = otherRecordIds(finding.actionArgs);
  const otherProfileId = finding.actionArgs.otherProfileId;
  const [now, theirs] = await Promise.all([
    ctx.store.booksCheck.versionsOf(ctx.organizationId, finding.refs.receiptIds, expenseIds),
    typeof otherProfileId === 'string' ? ctx.store.booksCheck.versionsOf(otherProfileId, other.receiptIds, other.expenseIds) : [],
  ]);
  if (dataFingerprint([...now, ...theirs]) === finding.dataFingerprint) return;
  await ctx.store.booksCheck.setFindingStatus(finding.id, 'OPEN', 'STALE');
  throw stale();
}

/** MUT-2560: both payments as they are now, or STALE; the same reading decides which stays and whether it may. */
async function joinPayments(ctx: ApplyContext, finding: BooksCheckFindingRecord): Promise<BooksCheckUndoStep> {
  const { joins } = ctx;
  if (!joins) throw new ApiError('READ_ONLY_PROFILE', 'Your role can’t correct payments here', { reason: 'NOT_OWNER' });
  const ids = [String(finding.actionArgs.keepPaymentId), String(finding.actionArgs.dropPaymentId)];
  const payments = await Promise.all(ids.map((id) => joins.payments.getById(ctx.organizationId, id)));
  const [first, second] = payments;
  if (!first || !second || dataFingerprint(paymentParts([first, second]).map((id) => ({ id, version: 0 }))) !== finding.dataFingerprint) {
    await ctx.store.booksCheck.setFindingStatus(finding.id, 'OPEN', 'STALE');
    throw stale();
  }
  const cheques = await joins.cheques.forPayments(ctx.organizationId, ids);
  const sides = await Promise.all([first, second].map((p) => sideOf(joins, { payment: p, money: moneyOf(p, cheques.get(p.id)?.number ?? null) })));
  // A statement confirmed since the check links a payment without moving its version, and may show they are two.
  if (!isLookalike(sides[0]!.money, sides[1]!.money)) throw stale();
  // Read again: a document issued since the check moves no payment's version, and it decides which one stays.
  const [keep, drop] = stays(sides[0]!, sides[1]!);
  const blocked = joinBlock(keep, drop);
  if (blocked) throw notJoinable(blocked);
  if (keep.payment.id !== ids[0]) throw stale();
  const join = await joins.payments.joinSame(ctx.organizationId, { keepId: keep.payment.id, keepVersion: keep.payment.version, dropId: drop.payment.id, dropVersion: drop.payment.version }, ctx.now).catch((err: unknown) => {
    if (err instanceof StateConflict) throw notJoinable(err.reason);
    // An invoice took what the other one pays since the reading above: read again, that one stays.
    if (err instanceof LockConflict || err instanceof ForeignKeyViolation) throw stale();
    throw err;
  });
  if (!join) throw stale();
  const entry = { organizationId: ctx.organizationId, actorType: 'USER' as const, actorId: ctx.userId, entityType: 'payment', requestId: ctx.requestId };
  await ctx.store.audit.append({ ...entry, action: 'payment.joined', entityId: join.keepId, metadata: { number: keep.payment.number, joined: drop.payment.number, allocationsMoved: join.allocationIds.length } });
  await ctx.store.audit.append({ ...entry, action: 'payment.reversed', entityId: join.dropId, metadata: { number: drop.payment.number, reason: SAME_PAYMENT_REASON, keptAs: keep.payment.number } });
  return { op: 'splitPayments', ...join };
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
    case 'amountMinor': {
      // MUT-2819: a bank row fixes the amount; with VAT recorded it is split again at the same rate.
      if (matchedToStatement(expense)) throw new ApiError('CONFLICT', 'This expense is matched to a bank statement', { reason: 'MATCHED_TO_STATEMENT' });
      after = { amountMinor: String(args.value), currency: expense.currency };
      before = { amountMinor: expense.amountMinor.toString(), currency: expense.currency };
      const rate = storedExpenseVat(expense);
      if (rate) {
        const split = expenseVat(BigInt(String(args.value)), rate);
        after = { ...after, netMinor: split.netMinor!.toString(), vatMinor: split.vatMinor!.toString() };
        before = { ...before, netMinor: expense.netMinor!.toString(), vatMinor: expense.vatMinor!.toString() };
      }
      break;
    }
    case 'vat': {
      const vat = typeof args.vatMinor === 'string' ? minor(args.vatMinor) : null;
      const rate = typeof args.vatRateBasisPoints === 'number' ? args.vatRateBasisPoints : null;
      if (vat === null || rate === null || expense.vatTreatment !== null || vat >= expense.amountMinor) throw new ApiError('CONFLICT', 'Set the VAT in the expense', { reason: 'VAT_NEEDS_PERSON' });
      after = { vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: rate, vatMinor: vat.toString(), netMinor: (expense.amountMinor - vat).toString() };
      before = { vatTreatment: null, vatRateBasisPoints: null, vatMinor: null, netMinor: null };
      break;
    }
    case 'paidWith':
    case 'paymentAccountId': {
      // MUT-1804 (R20): the statement's method and account, through the expense rules (ADR-481, ADR-482): the account must fit the method and be live.
      const paidWith = args.field === 'paidWith' ? String(args.value) : expense.paidWith ?? null;
      const accountId = args.field === 'paidWith' ? (typeof args.paymentAccountId === 'string' ? args.paymentAccountId : null) : typeof args.value === 'string' ? args.value : null;
      if (accountId !== null) {
        const account = await ctx.store.paymentAccounts?.getById(ctx.organizationId, accountId);
        if (!account) throw stale();
        assertAccountFits('expense', paidWith as PaymentMethod, account);
      }
      after = { paidWith, paymentAccountId: accountId };
      before = { paidWith: expense.paidWith ?? null, paymentAccountId: expense.paymentAccountId ?? null };
      break;
    }
    default:
      throw notApplicable('SET_FIELD');
  }
  const result = await ctx.store.expenses.update(ctx.organizationId, expense.id, expense.version, toPatch(after), ctx.now);
  if (result.kind !== 'updated') throw stale();
  return { op: 'patch', expenseId: expense.id, version: result.record.version, before };
}

/** Whether the caller owns the profile: its creator, or an OWNER member of one that can be co-owned. */
async function callerOwns(ctx: Pick<ApplyContext, 'store' | 'userId'>, organization: Organization): Promise<boolean> {
  if (ownsProfile(organization, ctx.userId, null)) return true;
  return ownsProfile(organization, ctx.userId, (await ctx.store.memberships.find(ctx.userId, organization.id))?.role ?? null);
}

/** R8: this profile and the pair's other one, which must still be one of its siblings (siblings.ts), or the finding is STALE. */
async function pairProfiles(ctx: ApplyContext, finding: BooksCheckFindingRecord): Promise<{ here: Organization; other: Organization }> {
  const otherId = finding.actionArgs.otherProfileId;
  if (typeof otherId !== 'string') throw notApplicable(finding.action);
  const here = await ctx.store.organizations.getById(ctx.organizationId);
  const other = here ? (await siblingProfiles(ctx.store, here)).find((s) => s.id === otherId) : undefined;
  if (!here || !other) throw stale();
  return { here, other };
}

/** The pair's other profile when the caller owns it (dismiss and restore write there too), else null. */
async function ownedPairProfile(ctx: ApplyContext, finding: BooksCheckFindingRecord): Promise<string | null> {
  if (finding.action !== 'KEEP_ONE_OF_PAIR') return null;
  const otherId = finding.actionArgs.otherProfileId;
  const here = await ctx.store.organizations.getById(ctx.organizationId);
  const other = here && typeof otherId === 'string' ? (await siblingProfiles(ctx.store, here)).find((s) => s.id === otherId) : undefined;
  return other && (await callerOwns(ctx, other)) ? other.id : null;
}

/**
 * R8's fix: the copy on the side not kept goes, in the profile it is in. A receipt is soft-deleted (30-day undo); an
 * expense goes with its receipts back To review, as R6's. Refused (nothing written) when the caller doesn't own that
 * profile, a bill posted the expense, or the month it touches is closed there.
 */
async function keepOneOfPair(ctx: ApplyContext, finding: BooksCheckFindingRecord): Promise<BooksCheckUndoStep> {
  const args = finding.actionArgs;
  if (args.keepIn !== 'here' && args.keepIn !== 'other') throw notApplicable(finding.action);
  const { here, other } = await pairProfiles(ctx, finding);
  const target = args.keepIn === 'here' ? other : here;
  if (!(await callerOwns(ctx, target))) throw notOwner();
  const receiptId = args.keepIn === 'here' ? args.otherReceiptId : args.thisReceiptId;
  const expenseId = args.keepIn === 'here' ? args.otherExpenseId : args.thisExpenseId;
  if (typeof receiptId === 'string') {
    const receipt = await ctx.store.expenseReceipts.getById(target.id, receiptId);
    if (!receipt) throw stale();
    const filedOn = receipt.expenseId ? await ctx.store.expenses.getById(target.id, receipt.expenseId) : null;
    assertOpenPeriod(target.closedThroughMonth, [filedOn?.occurredOn]);
    const result = await ctx.store.booksCheck.deleteReceipt(target.id, receiptId, receipt.version, ctx.now, new Date(ctx.now.getTime() + UNDO_WINDOW_MS));
    if (result.kind !== 'done') throw stale();
    return { op: 'restoreReceipt', receiptId, version: result.version, organizationId: target.id };
  }
  if (typeof expenseId !== 'string') throw notApplicable(finding.action);
  const expense = await ctx.store.expenses.getById(target.id, expenseId);
  if (!expense) throw stale();
  assertNotPostedByBill(expense);
  assertOpenPeriod(target.closedThroughMonth, [expense.occurredOn]);
  const result = await ctx.store.booksCheck.deleteExpense(target.id, expense.id, expense.version, ctx.now);
  if (result.kind === 'posted') assertNotPostedByBill(expense);
  if (result.kind !== 'done') throw stale();
  return { op: 'restoreExpense', expenseId: expense.id, version: result.version, receipts: result.receipts, organizationId: target.id };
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
      case 'KEEP_ONE_OF_PAIR':
        steps.push(await keepOneOfPair(ctx, finding));
        break;
      case 'JOIN_PAYMENTS':
        steps.push(await joinPayments(ctx, finding));
        break;
      case 'RESYNC_SOURCE': {
        if (!ctx.ledger) throw notApplicable(finding.action);
        // A closed month refuses as PERIOD_CLOSED; a record with no rate stays out, and the finding stays open.
        const { withoutRate } = await ctx.ledger.sync(ctx.organizationId, [{ type: String(args.sourceType) as SourceType, id: String(args.sourceId) }], { at: ctx.now });
        if (withoutRate.length > 0) throw new ApiError('CONFLICT', 'No exchange rate is stored for this record yet', { reason: 'NO_RATE' });
        break;
      }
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
    else if (s.op !== 'resolution' && s.op !== 'splitPayments') {
      expenses.add(s.expenseId);
      if (s.op === 'restoreExpense') for (const r of s.receipts) receipts.add(r.id);
    }
  }
  return { receipts: [...receipts].sort(), expenses: [...expenses].sort() };
}

function audit(ctx: ApplyContext, action: string, entityId: string, metadata: Record<string, string | number>, organizationId = ctx.organizationId) {
  return ctx.store.audit.append({ organizationId, actorType: 'USER', actorId: ctx.userId, action, entityType: 'books_check', entityId, metadata, requestId: ctx.requestId });
}

async function applyOne(ctx: ApplyContext, finding: BooksCheckFindingRecord, fixAllId: string | null): Promise<Applied> {
  if (finding.status !== 'OPEN') throw stale('NOT_OPEN');
  if (OPEN_ONLY.has(finding.action)) throw notApplicable(finding.action);
  // MUT-1284: posting a record again changes nothing when it is already in step, so it needs no freshness read.
  // MUT-2560: a pair of payments reads its own two rows (`joinPayments`).
  if (finding.action !== 'RESYNC_SOURCE' && finding.action !== 'JOIN_PAYMENTS') await assertFresh(ctx, finding);
  const steps = await runAction(ctx, finding);
  if (!(await ctx.store.booksCheck.markApplied(finding.id, { at: ctx.now, userId: ctx.userId, inverse: steps, fixAllId }))) {
    // Applied twice at once: the other one won; this one's writes go back.
    await rollBack(ctx, steps);
    throw stale('NOT_OPEN');
  }
  const metadata = { rule: finding.rule, action: finding.action, confidence: finding.confidence, ...(typeof finding.actionArgs.keepIn === 'string' ? { keepIn: finding.actionArgs.keepIn } : {}) };
  await audit(ctx, 'books_check.applied', finding.id, metadata);
  // MUT-1364: an R8 fix is written in the pair's other profile's audit too (the rule and the side; no record of it).
  if (finding.action === 'KEEP_ONE_OF_PAIR') await audit(ctx, 'books_check.applied', finding.id, metadata, String(finding.actionArgs.otherProfileId));
  return { finding: { ...finding, status: 'APPLIED', appliedAt: ctx.now, appliedByUserId: ctx.userId, fixAllId }, affected: affectedOf(steps) };
}

/** MUT-1219 (AC8): what the person picked instead of the top candidate. MUT-1364: R8's side to keep. */
export interface ApplyChoice {
  expenseId?: string;
  keepIn?: 'here' | 'other';
  /** MUT-2091: receipts taken out of a same-number group (R2) before it is filed; they are left as they are. */
  excludeReceiptIds?: readonly string[];
}

const groupRefusal = (reason: 'NOT_A_GROUP' | 'NOT_IN_GROUP' | 'NOTHING_LEFT') => new ApiError('VALIDATION_FAILED', 'Take out only receipts of this group, and leave one', { field: 'excludeReceiptIds', reason });

/** MUT-2091: the group without the receipts the person took out; at least one must be left to file. */
function withoutExcluded(finding: BooksCheckFindingRecord, excluded: readonly string[]): BooksCheckFindingRecord {
  if (finding.action !== 'FILE_TOGETHER') throw groupRefusal('NOT_A_GROUP');
  const ids = Array.isArray(finding.actionArgs.receiptIds) ? (finding.actionArgs.receiptIds as string[]) : [];
  if (excluded.some((id) => !ids.includes(id))) throw groupRefusal('NOT_IN_GROUP');
  const left = ids.filter((id) => !excluded.includes(id));
  if (left.length === 0) throw groupRefusal('NOTHING_LEFT');
  return { ...finding, actionArgs: { ...finding.actionArgs, receiptIds: left } };
}

const notACandidate = (expenseId: string) => new ApiError('VALIDATION_FAILED', 'File onto one of this finding’s matches', { field: 'expenseId', reason: 'NOT_A_CANDIDATE', expenseId });

/**
 * The finding as it is applied with the person's pick: a SUGGESTED R5 files onto any of its stored candidates; an EXACT
 * one only onto its own expense (the pick changes nothing); any other action takes no pick. Undo needs nothing more:
 * the unfile step names the expense the receipt went onto.
 */
function withChoice(finding: BooksCheckFindingRecord, choice: ApplyChoice | undefined): BooksCheckFindingRecord {
  if (choice?.excludeReceiptIds !== undefined) {
    if (choice.expenseId !== undefined || choice.keepIn !== undefined) throw groupRefusal('NOT_A_GROUP');
    return withoutExcluded(finding, choice.excludeReceiptIds);
  }
  // MUT-1364: R8 never has a default side; any other finding takes none.
  if (finding.action === 'KEEP_ONE_OF_PAIR') {
    if (choice?.expenseId !== undefined) throw notACandidate(choice.expenseId);
    if (!choice?.keepIn) throw new ApiError('VALIDATION_FAILED', 'Say which profile keeps it', { field: 'keepIn', reason: 'KEEP_IN_REQUIRED' });
    return { ...finding, actionArgs: { ...finding.actionArgs, keepIn: choice.keepIn } };
  }
  if (choice?.keepIn !== undefined) throw new ApiError('VALIDATION_FAILED', 'Only a pair across two profiles takes a side to keep', { field: 'keepIn', reason: 'NOT_A_PAIR' });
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
  // MUT-1364: "Both are right" holds in the pair's other profile too (same key, same fingerprint), and leaves its report now.
  const otherId = await ownedPairProfile(ctx, finding);
  if (otherId) {
    await ctx.store.booksCheck.dismiss(otherId, finding.subjectKey, finding.dataFingerprint, ctx.userId, ctx.now);
    const mirror = (await ctx.store.booksCheck.latest(otherId))?.findings.find((f) => f.subjectKey === finding.subjectKey);
    if (mirror) await ctx.store.booksCheck.setFindingStatus(mirror.id, 'OPEN', 'DISMISSED');
    await audit(ctx, 'books_check.dismissed', mirror?.id ?? finding.id, { rule: finding.rule }, otherId);
  }
  return { ...finding, status: 'DISMISSED' };
}

/**
 * MUT-1062, `POST /v1/books-check/findings/{id}/restore`: the person takes a dismissal back. The dismissal goes; a
 * finding of the latest report is OPEN again at once, one of an older run (`rerun: true`) comes back through a new check
 * (the caller runs it), since the engine no longer emits what a dismissal held.
 */
export async function restoreFinding(ctx: ApplyContext, findingId: string): Promise<{ finding: BooksCheckFindingRecord; rerun: boolean; rerunOther: string | null }> {
  const finding = await mustFinding(ctx, findingId);
  if (finding.status !== 'DISMISSED') throw stale('NOT_OPEN');
  const held = (await ctx.store.booksCheck.dismissals(ctx.organizationId)).some((d) => d.subjectKey === finding.subjectKey && d.dataFingerprint === finding.dataFingerprint);
  if (!held) throw stale('NOT_OPEN');
  await ctx.store.booksCheck.undismiss(ctx.organizationId, finding.subjectKey);
  const latest = await ctx.store.booksCheck.latest(ctx.organizationId);
  const inLatest = latest?.run.id === finding.runId;
  if (inLatest) await ctx.store.booksCheck.setFindingStatus(finding.id, 'DISMISSED', 'OPEN');
  await audit(ctx, 'books_check.restored', finding.id, { rule: finding.rule });
  // MUT-1364: Restore takes back the other profile's dismissal of the same pair too.
  const otherId = await ownedPairProfile(ctx, finding);
  const rerunOther = otherId && !(await restoreMirror(ctx, otherId, finding)) ? otherId : null;
  return { finding: { ...finding, status: inLatest ? 'OPEN' : 'DISMISSED' }, rerun: !inLatest, rerunOther };
}

/**
 * The other profile's dismissal of the pair goes; its finding is OPEN again when it belongs to that profile's latest
 * report (true), otherwise that profile needs a new check to list it (false; the route runs it).
 */
async function restoreMirror(ctx: ApplyContext, otherId: string, finding: BooksCheckFindingRecord): Promise<boolean> {
  const mirror = (await ctx.store.booksCheck.dismissedFindings(otherId)).find((f) => f.subjectKey === finding.subjectKey);
  await ctx.store.booksCheck.undismiss(otherId, finding.subjectKey);
  const latest = await ctx.store.booksCheck.latest(otherId);
  const inLatest = mirror !== undefined && latest?.run.id === mirror.runId;
  if (inLatest) await ctx.store.booksCheck.setFindingStatus(mirror.id, 'DISMISSED', 'OPEN');
  await audit(ctx, 'books_check.restored', mirror?.id ?? finding.id, { rule: finding.rule }, otherId);
  return inLatest;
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
  const { store, now } = ctx;
  // MUT-1364: an R8 step was taken in the profile it names.
  const organizationId = step.organizationId ?? ctx.organizationId;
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
    case 'resolution':
      throw new Error('a resolution is undone whole');
    case 'splitPayments': {
      if (!ctx.joins) throw new ApiError('READ_ONLY_PROFILE', 'Your role can’t correct payments here', { reason: 'NOT_OWNER' });
      kind = await ctx.joins.payments.splitSame(organizationId, step, now);
      if (kind === 'done') await store.audit.append({ organizationId, actorType: 'USER', actorId: ctx.userId, action: 'payment.restored', entityType: 'payment', entityId: step.dropId, metadata: { splitFrom: step.keepId }, requestId: ctx.requestId });
      break;
    }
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
  // MUT-1284: an entry in the books is never taken back.
  if (finding.action === 'RESYNC_SOURCE') return { undone: false, reason: 'NOT_APPLIED' };
  const steps = (await ctx.store.booksCheck.inverseOf(finding.id)) ?? [];
  // MUT-2819: a resolution is taken back whole, in one write, or not at all.
  const [resolution] = steps;
  if (resolution?.op === 'resolution') return undoResolution(ctx, finding, resolution);
  // MUT-1364: a step in another profile is undone only by someone who owns that profile now.
  for (const id of new Set(steps.flatMap((s) => (s.organizationId && s.organizationId !== ctx.organizationId ? [s.organizationId] : [])))) {
    const organization = await ctx.store.organizations.getById(id);
    if (!organization) return { undone: false, reason: 'GONE' };
    if (!(await callerOwns(ctx, organization))) throw notOwner();
  }
  for (const step of [...steps].reverse()) {
    const outcome = await undoStep(ctx, step);
    if (outcome !== 'done') return { undone: false, reason: outcome };
  }
  await ctx.store.booksCheck.setFindingStatus(finding.id, 'APPLIED', 'UNDONE');
  await audit(ctx, 'books_check.undone', finding.id, { rule: finding.rule, action: finding.action });
  return { undone: true };
}

async function undoResolution(ctx: ApplyContext, finding: BooksCheckFindingRecord, step: Extract<BooksCheckUndoStep, { op: 'resolution' }>): Promise<{ undone: true } | { undone: false; reason: string }> {
  const result = await ctx.store.booksCheck.commit({
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    at: ctx.now,
    finding: { id: finding.id, from: 'APPLIED' },
    expenses: step.expenses.map(({ before, ...change }) => ({ ...change, ...(before ? { patch: toPatch(before) } : {}) })),
    receipts: step.receipts,
    purgeAfter: new Date(ctx.now.getTime() + UNDO_WINDOW_MS),
    maxReceipts: MAX_RECEIPTS_PER_EXPENSE,
    ...(step.forget ? { forget: step.forget } : {}),
  });
  if (result.kind === 'not_open') return { undone: false, reason: 'NOT_APPLIED' };
  if (result.kind !== 'done') return { undone: false, reason: result.kind === 'gone' ? 'GONE' : 'CHANGED' };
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
