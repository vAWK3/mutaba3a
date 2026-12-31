import { todayFor, validationError } from '../agreements/compose.js';
import { assertOpenPeriod } from '../close/period.js';
import { ApiError } from '../errors.js';
import { initialApprovalOf } from '../expenses/approval.js';
import { expenseOccurredOn, learnedFromNew, learnedFromPatch, MAX_RECEIPTS_PER_EXPENSE, prepareExpenseCreate, touchExpenseVendor, withResolvedVendor } from '../expenses/compose.js';
import { expenseVat, storedExpenseVat } from '../expenses/vat.js';
import { formatMoney, type Currency } from '../money.js';
import { resolvePaymentAccount } from '../payment-accounts/compose.js';
import type { ApprovedReceiptFields, BooksCheckExpenseChange, BooksCheckFindingRecord, BooksCheckReceiptChange, BooksCheckResolutionInput, CreateExpenseInput, ExpenseReceiptRecord, ExpenseRecord, LedgerStore, Organization, PaymentMethod, UpdateExpensePatch } from '../repositories/ports.js';
import { assertFresh, mustFinding, stale, UNDO_WINDOW_MS, type ApplyContext } from './apply.js';
import { comparedKindOf, matchedToStatement, type LockReason } from './compare.js';
import { dataFingerprint } from './fingerprint.js';
import { receiptFieldsOf } from './snapshot.js';
import { documentKindOf } from './subjects.js';

/**
 * MUT-2819: `POST /v1/books-check/findings/{id}/resolve`: every choice of one side-by-side comparison, saved together or
 * not at all (one store transaction, `booksCheck.commit`), with one Undo of the whole step. A detail is chosen by naming
 * the record whose value wins; a detail not named stays as it is. Only unticked pictures are named, so one added since the
 * screen was drawn is never deleted by omission.
 */

export interface ResolveChoices {
  amountFrom?: string | undefined;
  dateFrom?: string | undefined;
  supplierFrom?: string | undefined;
  removeReceiptIds?: readonly string[] | undefined;
  /** Only when a new expense is recorded (two documents with none yet). */
  categoryId?: string | null | undefined;
  paidWith?: PaymentMethod | undefined;
  paymentAccountId?: string | null | undefined;
}

export interface Resolved {
  finding: BooksCheckFindingRecord;
  affected: { receipts: string[]; expenses: string[] };
  expenseId: string;
}

interface Values {
  amountMinor: bigint | null;
  currency: string | null;
  date: string | null;
  time: string | null;
  supplier: string | null;
}

interface Plan {
  create?: CreateExpenseInput;
  expenses: BooksCheckExpenseChange[];
  receipts: BooksCheckReceiptChange[];
  remember?: BooksCheckResolutionInput['remember'];
  /** The expense before and after, for its audit row and what its vendor learns. */
  edited?: { was: ExpenseRecord; patch: UpdateExpensePatch };
  expenseId: string | null;
}

const locked = (reason: LockReason) =>
  new ApiError('CONFLICT', reason === 'MATCHED_TO_STATEMENT' ? 'This expense is matched to a bank statement' : reason === 'PERIOD_CLOSED' ? 'This month is closed' : 'A bill payment posted this expense', { reason });
const badChoice = (field: string, reason: 'NOT_A_SIDE' | 'NO_VALUE' | 'NOT_A_PICTURE' | 'KEEP_ONE_PICTURE' | 'NOTHING_CHOSEN' | 'NOT_FOR_THIS_FINDING') => validationError('VALIDATION_FAILED', 'That choice does not fit this comparison', { field, reason });

const valuesOfExpense = (e: ExpenseRecord): Values => ({ amountMinor: e.amountMinor, currency: e.currency, date: e.occurredOn, time: e.occurredTime ?? null, supplier: e.vendor });
function valuesOfReceipt(r: ExpenseReceiptRecord): Values {
  const f = receiptFieldsOf(r);
  return { amountMinor: f.totalMinor, currency: f.currency, date: f.date, time: f.time, supplier: f.vendorName?.trim() || null };
}

function sideOf(sides: ReadonlyMap<string, Values>, id: string, field: string): Values {
  const side = sides.get(id);
  if (!side) throw badChoice(field, 'NOT_A_SIDE');
  return side;
}

/** The pictures to delete; every one must be shown, and at least one must be left. */
function removals(choices: ResolveChoices, pictures: readonly ExpenseReceiptRecord[]): Set<string> {
  const removed = new Set(choices.removeReceiptIds ?? []);
  if ([...removed].some((id) => !pictures.some((p) => p.id === id))) throw badChoice('removeReceiptIds', 'NOT_A_PICTURE');
  if (pictures.length > 0 && removed.size >= pictures.length) throw badChoice('removeReceiptIds', 'KEEP_ONE_PICTURE');
  return removed;
}

/** The chosen details as a patch of `expense`: only what differs, its VAT split again at the same rate. */
async function patchFor(ctx: ApplyContext, store: LedgerStore, organization: Organization, expense: ExpenseRecord, choices: ResolveChoices, sides: ReadonlyMap<string, Values>): Promise<UpdateExpensePatch> {
  let patch: UpdateExpensePatch = {};
  if (choices.amountFrom) {
    const side = sideOf(sides, choices.amountFrom, 'amountFrom');
    if (side.amountMinor === null || side.amountMinor <= 0n || side.currency !== expense.currency) throw badChoice('amountFrom', 'NO_VALUE');
    if (side.amountMinor !== expense.amountMinor) {
      if (matchedToStatement(expense)) throw locked('MATCHED_TO_STATEMENT');
      patch.amountMinor = side.amountMinor;
      const vat = storedExpenseVat(expense);
      if (vat) Object.assign(patch, expenseVat(side.amountMinor, vat));
    }
  }
  if (choices.dateFrom) {
    const side = sideOf(sides, choices.dateFrom, 'dateFrom');
    if (!side.date) throw badChoice('dateFrom', 'NO_VALUE');
    if (side.date !== expense.occurredOn) {
      patch.occurredOn = expenseOccurredOn(side.date, todayFor(organization, ctx.now));
      if (side.time || expense.occurredTime) patch.occurredTime = side.time;
    }
  }
  if (choices.supplierFrom) {
    const side = sideOf(sides, choices.supplierFrom, 'supplierFrom');
    if (!side.supplier) throw badChoice('supplierFrom', 'NO_VALUE');
    if (side.supplier !== expense.vendor) patch = { ...patch, ...(await withResolvedVendor(store, organization.id, { vendor: side.supplier }, undefined, ctx.now)) };
  }
  return patch;
}

const changed = (patch: UpdateExpensePatch) => Object.keys(patch).length > 0;

async function liveExpense(store: LedgerStore, organizationId: string, id: string): Promise<ExpenseRecord> {
  const expense = await store.expenses.getById(organizationId, id);
  if (!expense) throw stale();
  return expense;
}

/** The expense's receipts that can be shown and moved; an upload still unfinished stays where it is. */
const picturesOf = async (store: LedgerStore, organizationId: string, expenseId: string): Promise<ExpenseReceiptRecord[]> =>
  (await store.expenseReceipts.listByExpense(organizationId, expenseId)).filter((r) => r.status === 'READY');

async function receiptsNamed(store: LedgerStore, organizationId: string, ids: readonly string[]): Promise<ExpenseReceiptRecord[]> {
  return Promise.all(
    ids.map(async (id) => {
      const receipt = await store.expenseReceipts.getById(organizationId, id);
      if (!receipt) throw stale();
      return receipt;
    }),
  );
}

/** An expense that differs from its receipt: the chosen details go onto the expense; its pictures stay unless unticked. */
async function expenseAndReceipt(ctx: ApplyContext, store: LedgerStore, organization: Organization, finding: BooksCheckFindingRecord, choices: ResolveChoices): Promise<Plan> {
  const expense = await liveExpense(store, organization.id, finding.refs.expenseIds[0]!);
  const [receipt] = await receiptsNamed(store, organization.id, finding.refs.receiptIds.slice(0, 1));
  const pictures = await picturesOf(store, organization.id, expense.id);
  const sides = new Map([[expense.id, valuesOfExpense(expense)], [receipt!.id, valuesOfReceipt(receipt!)]]);
  const removed = removals(choices, pictures);
  const patch = await patchFor(ctx, store, organization, expense, choices, sides);
  if (!changed(patch) && removed.size === 0) throw badChoice('amountFrom', 'NOTHING_CHOSEN');
  // The amount still differs afterwards: the person has decided about it, so the next check does not ask again.
  const stillDiffers = (patch.amountMinor ?? expense.amountMinor) !== sides.get(receipt!.id)!.amountMinor && removed.size === 0;
  const after = [{ id: expense.id, version: expense.version + (changed(patch) ? 1 : 0) }, { id: receipt!.id, version: receipt!.version }];
  return {
    expenses: [{ id: expense.id, version: expense.version, ...(changed(patch) ? { patch } : {}) }],
    receipts: pictures.filter((p) => removed.has(p.id)).map((p) => ({ id: p.id, version: p.version, remove: true })),
    ...(stillDiffers ? { remember: { subjectKey: finding.subjectKey, dataFingerprint: dataFingerprint(after) } } : {}),
    ...(changed(patch) ? { edited: { was: expense, patch } } : {}),
    expenseId: expense.id,
  };
}

/** The first expense's empty details, filled from the second before it goes. */
function filledFrom(first: ExpenseRecord, second: ExpenseRecord): UpdateExpensePatch {
  const patch: UpdateExpensePatch = {};
  if (first.categoryId === null && second.categoryId !== null) patch.categoryId = second.categoryId;
  if (!first.notes?.trim() && second.notes?.trim()) patch.notes = second.notes;
  if (!first.paidWith && second.paidWith) {
    patch.paidWith = second.paidWith;
    if (second.paymentAccountId) patch.paymentAccountId = second.paymentAccountId;
  }
  // A project carries its customer; one that names another customer than the first's is left out.
  if (first.projectId === null && second.projectId !== null && (first.customerId === null || first.customerId === second.customerId)) {
    patch.projectId = second.projectId;
    patch.customerId = second.customerId;
  }
  // Tax records are not lost with the second expense (the amounts are equal, so its split still adds up).
  if (first.vatTreatment === null && second.vatTreatment !== null && first.amountMinor === second.amountMinor) {
    Object.assign(patch, { vatTreatment: second.vatTreatment, vatRateBasisPoints: second.vatRateBasisPoints, netMinor: second.netMinor, vatMinor: second.vatMinor });
  }
  if (!first.allocationNumber && second.allocationNumber) patch.allocationNumber = second.allocationNumber;
  return patch;
}

/** Two expenses made into one: the first stays, the second is deleted, and the pictures kept are on the first. */
async function twoExpenses(ctx: ApplyContext, store: LedgerStore, organization: Organization, finding: BooksCheckFindingRecord, choices: ResolveChoices): Promise<Plan> {
  const first = await liveExpense(store, organization.id, String(finding.actionArgs.keepExpenseId));
  const second = await liveExpense(store, organization.id, String(finding.actionArgs.deleteExpenseId));
  if (first.billPaymentId || second.billPaymentId) throw locked('POSTED_BY_BILL');
  // Its bank row would be left with nothing: that is two payments, not one.
  if (matchedToStatement(second)) throw locked('MATCHED_TO_STATEMENT');
  assertOpenPeriod(organization.closedThroughMonth ?? null, [first.occurredOn, second.occurredOn]);
  const [mine, theirs] = await Promise.all([picturesOf(store, organization.id, first.id), picturesOf(store, organization.id, second.id)]);
  const sides = new Map([[first.id, valuesOfExpense(first)], [second.id, valuesOfExpense(second)]]);
  const removed = removals(choices, [...mine, ...theirs]);
  const chosen = await patchFor(ctx, store, organization, first, choices, sides);
  const filled = filledFrom(first, second);
  const patch = { ...filled, ...chosen };
  return {
    expenses: [
      { id: first.id, version: first.version, ...(changed(patch) ? { patch } : {}) },
      { id: second.id, version: second.version, remove: true },
    ],
    receipts: [
      ...mine.map((p) => ({ id: p.id, version: p.version, ...(removed.has(p.id) ? { remove: true } : {}) })),
      ...theirs.map((p) => ({ id: p.id, version: p.version, ...(removed.has(p.id) ? { remove: true } : { expenseId: first.id }) })),
    ],
    ...(changed(patch) ? { edited: { was: first, patch } } : {}),
    expenseId: first.id,
  };
}

/** The values of the side named, else of the first side that has one. */
function chosenOr(sides: ReadonlyMap<string, Values>, id: string | undefined, field: string, has: (v: Values) => boolean): Values {
  const side = id ? sideOf(sides, id, field) : [...sides.values()].find(has);
  if (!side || !has(side)) throw badChoice(field, 'NO_VALUE');
  return side;
}

/** Two documents of one payment: filed on its expense, or on a new one recorded from the chosen details. */
async function twoDocuments(ctx: ApplyContext, store: LedgerStore, organization: Organization, finding: BooksCheckFindingRecord, choices: ResolveChoices): Promise<Plan> {
  const found = await receiptsNamed(store, organization.id, finding.refs.receiptIds);
  const rank = (r: ExpenseReceiptRecord) => ({ invoice: 0, receipt: 2 })[documentKindOf(r.filename, receiptFieldsOf(r).documentNumber, r.documentKind ?? null) ?? ('document' as never)] ?? 1;
  const documents = [...found].sort((a, b) => rank(a) - rank(b));
  const sides = new Map(documents.map((r) => [r.id, valuesOfReceipt(r)]));
  const removed = removals(choices, documents);
  const kept = documents.filter((r) => !removed.has(r.id));
  const targetId = typeof finding.actionArgs.expenseId === 'string' ? finding.actionArgs.expenseId : null;

  if (targetId) {
    const expense = await liveExpense(store, organization.id, targetId);
    assertOpenPeriod(organization.closedThroughMonth ?? null, [expense.occurredOn]);
    if (expense.billPaymentId && removed.size > 0) throw locked('POSTED_BY_BILL');
    sides.set(expense.id, valuesOfExpense(expense));
    const patch = await patchFor(ctx, store, organization, expense, choices, sides);
    if (changed(patch) && expense.billPaymentId) throw locked('POSTED_BY_BILL');
    return {
      expenses: [{ id: expense.id, version: expense.version, ...(changed(patch) ? { patch } : {}) }],
      receipts: documents.map((r) => ({ id: r.id, version: r.version, ...(removed.has(r.id) ? { remove: true } : r.expenseId === expense.id ? {} : { expenseId: expense.id }) })),
      ...(changed(patch) ? { edited: { was: expense, patch } } : {}),
      expenseId: expense.id,
    };
  }

  if (documents.some((r) => r.documentKind === 'CREDIT_NOTE')) throw new ApiError('CONFLICT', 'A credit note is not an expense', { reason: 'RECEIPT_IS_CREDIT_NOTE' });
  const amount = chosenOr(sides, choices.amountFrom, 'amountFrom', (v) => v.amountMinor !== null && v.amountMinor > 0n && v.currency !== null);
  const date = chosenOr(sides, choices.dateFrom, 'dateFrom', (v) => v.date !== null);
  const supplier = choices.supplierFrom ? chosenOr(sides, choices.supplierFrom, 'supplierFrom', (v) => v.supplier !== null) : ([...sides.values()].find((v) => v.supplier !== null) ?? null);
  const currency = amount.currency as Currency;
  const primary = kept[0]!;
  // The VAT the comparison showed under the chosen amount.
  const amountSide = documents.find((r) => sides.get(r.id) === amount)!;
  const read = receiptFieldsOf(amountSide);
  const business = organization.profileType === 'BUSINESS';
  const vat = business && read.vatMinor !== null && read.vatMinor > 0n && read.vatRateBasisPoints ? { treatment: 'STANDARD_RATED' as const, rateBasisPoints: read.vatRateBasisPoints } : undefined;
  const vendor = supplier?.supplier ? await withResolvedVendor(store, organization.id, { vendor: supplier.supplier }, undefined, ctx.now) : null;
  const categoryId = choices.categoryId !== undefined ? choices.categoryId : vendor?.vendorId ? ((await store.vendors.getById(organization.id, vendor.vendorId))?.lastCategoryId ?? null) : null;
  const paymentAccountId = await resolvePaymentAccount(store, organization.id, 'expense', choices.paidWith, choices.paymentAccountId, { defaultWhenAbsent: true });
  const prepared = await prepareExpenseCreate(store, organization.id, ctx.userId, todayFor(organization, ctx.now), {
    occurredOn: date.date!,
    amount: formatMoney({ minor: amount.amountMinor!, currency }),
    currency,
    ...(vendor ? { vendor: vendor.vendor } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(vat ? { vat } : {}),
    ...(choices.paidWith ? { paidWith: choices.paidWith } : {}),
    ...(date.time ? { occurredTime: date.time } : {}),
  });
  const create: CreateExpenseInput = { ...prepared, ...(vendor ? { vendorId: vendor.vendorId ?? null } : {}), ...(paymentAccountId ? { paymentAccountId } : {}), approval: await initialApprovalOf(store, organization, ctx.userId) };
  const approved: ApprovedReceiptFields = { occurredOn: create.occurredOn, amountMinor: create.amountMinor.toString(), currency: create.currency, vendor: create.vendor, categoryId: create.categoryId };
  return {
    create,
    expenses: [],
    receipts: documents.map((r) => ({ id: r.id, version: r.version, ...(removed.has(r.id) ? { remove: true } : { expenseId: 'new', ...(r.id === primary.id ? { approved } : {}) }) })),
    expenseId: null,
  };
}

export async function resolveFinding(ctx: ApplyContext, store: LedgerStore, findingId: string, choices: ResolveChoices): Promise<Resolved> {
  const finding = await mustFinding(ctx, findingId);
  if (finding.status !== 'OPEN') throw stale('NOT_OPEN');
  const kind = comparedKindOf(finding);
  if (!kind) throw new ApiError('VALIDATION_FAILED', 'This finding has nothing to compare', { reason: 'NOT_APPLICABLE', action: finding.action });
  await assertFresh(ctx, finding);
  const organization = await store.organizations.getById(ctx.organizationId);
  if (!organization) throw stale();
  const creates = kind === 'two-documents' && typeof finding.actionArgs.expenseId !== 'string';
  if (!creates) {
    for (const field of ['categoryId', 'paidWith', 'paymentAccountId'] as const) if (choices[field] !== undefined) throw badChoice(field, 'NOT_FOR_THIS_FINDING');
  }
  const planner = { 'expense-receipt': expenseAndReceipt, 'two-expenses': twoExpenses, 'two-documents': twoDocuments }[kind];
  const plan = await planner(ctx, store, organization, finding, choices);
  const result = await ctx.store.booksCheck.commit({
    organizationId: organization.id,
    userId: ctx.userId,
    at: ctx.now,
    finding: { id: finding.id, from: 'OPEN' },
    ...(plan.create ? { create: plan.create } : {}),
    expenses: plan.expenses,
    receipts: plan.receipts,
    purgeAfter: new Date(ctx.now.getTime() + UNDO_WINDOW_MS),
    maxReceipts: MAX_RECEIPTS_PER_EXPENSE,
    ...(plan.remember ? { remember: plan.remember } : {}),
  });
  if (result.kind === 'not_open') throw stale('NOT_OPEN');
  if (result.kind === 'posted') throw locked('POSTED_BY_BILL');
  if (result.kind === 'too_many_receipts') throw new ApiError('CONFLICT', `An expense holds at most ${MAX_RECEIPTS_PER_EXPENSE} receipts`, { reason: 'TOO_MANY_RECEIPTS' });
  if (result.kind !== 'done') throw stale();

  const expenseId = (result.createdExpenseId ?? plan.expenseId)!;
  const audit = (action: string, entityType: string, entityId: string, metadata: Record<string, string>) =>
    ctx.store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: ctx.userId, action, entityType, entityId, metadata, requestId: ctx.requestId });
  await audit('books_check.applied', 'books_check', finding.id, { rule: finding.rule, action: finding.action, confidence: finding.confidence, via: 'resolve' });
  if (plan.create) {
    await audit('expense.created', 'expense', expenseId, { currency: plan.create.currency, occurredOn: plan.create.occurredOn });
    const created = await store.expenses.getById(organization.id, expenseId);
    if (created) await touchExpenseVendor(store, created, ctx.now, learnedFromNew(created));
  } else if (plan.edited) {
    await audit('expense.updated', 'expense', expenseId, { via: 'books_check' });
    const updated = await store.expenses.getById(organization.id, expenseId);
    if (updated && (plan.edited.patch.vendor !== undefined || plan.edited.patch.categoryId !== undefined)) await touchExpenseVendor(store, updated, ctx.now, learnedFromPatch(plan.edited.was, updated, {}));
  }
  const expenses = new Set([expenseId, ...plan.expenses.map((e) => e.id)]);
  return {
    finding: { ...finding, status: 'APPLIED', appliedAt: ctx.now, appliedByUserId: ctx.userId },
    affected: { receipts: plan.receipts.map((r) => r.id).sort(), expenses: [...expenses].sort() },
    expenseId,
  };
}
