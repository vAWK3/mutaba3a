import type { z } from 'zod';
import { todayFor, validationError } from '../agreements/compose.js';
import { ApiError } from '../errors.js';
import { initialApprovalOf } from '../expenses/approval.js';
import type { ApprovalNotices } from '../expenses/approval-notices.js';
import { learnedFromNew, MAX_RECEIPTS_PER_EXPENSE, prepareExpenseCreate, tooManyReceipts, touchExpenseVendor, withCategoryForeignKey, withResolvedVendor } from '../expenses/compose.js';
import { receiptAudit } from '../expenses/receipts-compose.js';
import { resolvePaymentAccount } from '../payment-accounts/compose.js';
import type { IsoDate } from '../dates.js';
import type { ApprovedReceiptFields, BooksCheckFindingRecord, ChequeRecord, ExpenseReceiptRecord, ExpenseRecord, FileReceiptResult, FileWithPairResult, LedgerStore, NewCheque, Organization, PaymentMethod } from '../repositories/ports.js';
import type { ApproveReceiptRequestSchema } from '../schemas.js';

export interface ApproveReceiptInput {
  store: LedgerStore;
  organization: Organization;
  userId: string;
  requestId: string;
  now: Date;
  receiptId: string;
  body: z.infer<typeof ApproveReceiptRequestSchema>;
  /** MUT-1219 (AC10): the OPEN R2 finding that names `body.fileWith`, already checked (`pairForApprove`); null without one. */
  pair: BooksCheckFindingRecord | null;
  /** MUT-2410: checks the cheque the body carries against the expense's method and date (it throws the refusal), before any write; absent when there is none. */
  /** MUT-2525: tells the approvers when the new expense waits. */
  notices: ApprovalNotices;
  chequeFor?: (expense: { paidWith?: PaymentMethod | null; occurredOn: IsoDate }) => Promise<NewCheque | undefined>;
}

export interface ApproveReceiptOutput {
  expense: ExpenseRecord;
  /** The cheque recorded with the expense; undefined when none was sent. */
  cheque?: ChequeRecord | undefined;
  receipt: ExpenseReceiptRecord;
  filedWith: ExpenseReceiptRecord[];
  firstEmailApproval: boolean;
}

/**
 * Approves a To-review receipt: records its expense and files the receipt on it, in one transaction (MUT-255, MUT-1219).
 * The one place that does it: `POST /v1/receipts/{id}/approve` and To review's bulk confirm (MUT-1490) both call it, so a
 * confirmed item is approved by exactly the rules an approval has. Throws the same ApiErrors the route always threw.
 */
export async function approveReceipt(i: ApproveReceiptInput): Promise<ApproveReceiptOutput> {
  const { store, organization, userId, now, receiptId, body, pair } = i;
  const audit = receiptAudit(store, { organizationId: organization.id, userId, requestId: i.requestId });
  // MUT-2410: the card or bank account that paid, as POST /v1/expenses resolves it (absent takes the kind's default).
  const paymentAccountId = await resolvePaymentAccount(store, organization.id, 'expense', body.paidWith, body.paymentAccountId, { defaultWhenAbsent: true });
  const prepared = { ...(await prepareExpenseCreate(store, organization.id, userId, todayFor(organization, now), body)), ...(paymentAccountId ? { paymentAccountId } : {}) };
  // MUT-1059: approving copies the time the reader found beside the same date, unless the person sent one (or the date was changed).
  const stored = await store.expenseReceipts.getById(organization.id, receiptId);
  // MUT-1799: a supplier's credit note is never a purchase. The one place every approval passes (route and bulk confirm), so no path records it as spend.
  if (stored?.documentKind === 'CREDIT_NOTE') throw new ApiError('CONFLICT', 'A credit note is not an expense', { reason: 'RECEIPT_IS_CREDIT_NOTE' });
  const read = stored?.suggested ?? body.suggested;
  if (prepared.occurredTime === undefined && read?.time && read.date?.value === prepared.occurredOn) prepared.occurredTime = read.time.value;
  const cheque = await i.chequeFor?.(prepared);
  // MUT-254: before the receipt lock, after every body check. A replay or an already-filed receipt finds (never
  // duplicates) the vendor; only a filing that succeeded touches it.
  // MUT-307 (§5.1): a submitter's approved receipt becomes an expense waiting for approval where the firm requires it.
  const expense = { ...(await withResolvedVendor(store, organization.id, prepared, body.vendorDetails, now)), approval: await initialApprovalOf(store, organization, userId) };
  const approved: ApprovedReceiptFields = { occurredOn: expense.occurredOn, amountMinor: expense.amountMinor.toString(), currency: expense.currency, vendor: expense.vendor, categoryId: expense.categoryId };
  const filing = { organizationId: organization.id, receiptId, userId, expense, approved, ...(body.suggested ? { suggested: body.suggested } : {}), ...(cheque ? { cheque } : {}) };
  const result = await withCategoryForeignKey<FileReceiptResult | FileWithPairResult>(() =>
    pair && body.fileWith ? store.expenseReceipts.fileAsExpenseWithPair({ ...filing, fileWith: { receiptIds: body.fileWith, findingId: pair.id, maxReceipts: MAX_RECEIPTS_PER_EXPENSE } }, now) : store.expenseReceipts.fileAsExpense(filing, now),
  );
  if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such receipt');
  if (result.kind === 'already_filed') {
    const filed = await store.expenseReceipts.getById(organization.id, receiptId);
    throw new ApiError('CONFLICT', 'This receipt is already filed', { reason: 'RECEIPT_ALREADY_FILED', expenseId: filed?.expenseId ?? null });
  }
  if (result.kind === 'not_ready') throw validationError('ATTACHMENT_NOT_READY', 'The upload has not been completed');
  if (result.kind === 'pair_refused' && result.reason === 'too_many_receipts') throw tooManyReceipts();
  if (result.kind === 'pair_refused' || result.kind === 'finding_stale') {
    // The other document moved since the check (filed, deleted) or the finding was applied meanwhile: never forced.
    if (pair) await store.booksCheck.setFindingStatus(pair.id, 'OPEN', 'STALE');
    throw new ApiError('BOOKS_CHECK_STALE', 'The records this finding was about changed since the check; run it again');
  }
  const filedWith = 'others' in result ? result.others : [];
  await touchExpenseVendor(store, result.expense, now, learnedFromNew(result.expense));
  // The same row POST /v1/expenses writes, same keys, so anything counting expense.created counts these; receiptId marks where it came from.
  await audit('expense.created', 'expense', result.expense.id, { currency: result.expense.currency, occurredOn: result.expense.occurredOn, receiptId: result.receipt.id, ...(body.captureSource ? { captureSource: body.captureSource } : {}) });
  await audit('expense_receipt.filed', 'expense_receipt', result.receipt.id, { expenseId: result.expense.id, mode: 'new' });
  for (const other of filedWith) await audit('expense_receipt.filed', 'expense_receipt', other.id, { expenseId: result.expense.id, mode: 'pair' });
  if (pair) await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: userId, action: 'books_check.applied', entityType: 'books_check', entityId: pair.id, metadata: { rule: pair.rule, action: pair.action, confidence: pair.confidence, via: 'approve' }, requestId: i.requestId });
  // MUT-1142: true once per account, on the first approved receipt that came by email.
  const firstEmailApproval = result.receipt.source === 'EMAIL' ? await store.receiptEmailSenders.markFirstEmailApproved(userId, now) : false;
  const recorded = cheque ? (await store.cheques.forExpenses(organization.id, [result.expense.id])).get(result.expense.id) : undefined;
  await i.notices.submitted(organization, result.expense, now);
  return { expense: result.expense, cheque: recorded, receipt: result.receipt, filedWith, firstEmailApproval };
}
