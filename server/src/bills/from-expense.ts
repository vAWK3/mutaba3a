import { approvalOf } from '../expenses/approval.js';
import type { IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import type { CreateBillFromExpenseInput, ExpenseRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { assertBusinessProfile, assertDueAfterIssue, billDate, resolveBillVendor } from './compose.js';

/**
 * MUT-1468 (epic MUT-1402, plan D1-D3): "Not paid yet" on an expense already logged. The expense becomes a Bill in one
 * transaction (the store's `bills.createFromExpense`): its vendor, money, VAT split, allocation number, category, title
 * and notes carry over, its date becomes the bill's date, its receipts are re-filed to the bill, and the expense is
 * soft-deleted. A bill is not spend until paid (ADR-360), so the money leaves the spent totals until a payment posts it.
 */

/**
 * Inbox decision mut-1420-1208135934-2 (recommended yes, pending Basel): a paid answer may be set on an expense in a
 * closed month, since it changes no money (PATCH with only `paidWith`, audited). false puts it back under the close.
 * make-bill stays refused in a closed month either way.
 */
export const PAID_ANSWER_IN_CLOSED_MONTH = true;

export type MakeBillRefusal = 'POSTED_BY_BILL' | 'FROM_STATEMENT' | 'LINKED_TO_CUSTOMER' | 'LINKED_TO_PROJECT' | 'NOT_APPROVED';

/**
 * Why this expense can't become a bill, or null. A bill payment's expense is already paid; a statement's (made or
 * matched) shows a bank row that paid it; a bill carries no customer or matter, so the link is refused rather than
 * dropped; a firm's waiting or rejected expense goes through approval first.
 */
export function makeBillRefusal(expense: ExpenseRecord): MakeBillRefusal | null {
  if (expense.billPaymentId) return 'POSTED_BY_BILL';
  if (expense.statementConfirmId || expense.statementLinkConfirmId) return 'FROM_STATEMENT';
  if (expense.customerId) return 'LINKED_TO_CUSTOMER';
  if (expense.projectId) return 'LINKED_TO_PROJECT';
  if (approvalOf(expense) !== 'APPROVED') return 'NOT_APPROVED';
  return null;
}

const REFUSAL_MESSAGES: Record<MakeBillRefusal, string> = {
  POSTED_BY_BILL: 'This expense is a bill payment’s; it is already paid',
  FROM_STATEMENT: 'A bank statement row already shows this expense paid',
  LINKED_TO_CUSTOMER: 'A bill has no client; remove the client from this expense first',
  LINKED_TO_PROJECT: 'A bill has no matter; remove the matter from this expense first',
  NOT_APPROVED: 'This expense is waiting for approval or was rejected',
};

export function makeBillRefused(reason: MakeBillRefusal): ApiError {
  return new ApiError('CONFLICT', REFUSAL_MESSAGES[reason], { reason });
}

export interface MakeBillBody {
  dueDate: string;
  reference?: string | null | undefined;
}

/**
 * Every check that needs no lock, in the order the route answers them: a business profile (409 NOT_A_BUSINESS), the
 * expense's own refusals (409), a vendor (422 VENDOR_REQUIRED), the due date (422, on or after the expense's date).
 * The store re-checks the expense under its lock and the month close (409 PERIOD_CLOSED).
 */
export async function prepareBillFromExpense(store: LedgerStore, organization: Organization, userId: string, today: IsoDate, expense: ExpenseRecord, body: MakeBillBody, at: Date): Promise<CreateBillFromExpenseInput> {
  assertBusinessProfile(organization);
  const refusal = makeBillRefusal(expense);
  if (refusal) throw makeBillRefused(refusal);
  const vendor = expense.vendorId && expense.vendor?.trim() ? { vendor: expense.vendor.trim(), vendorId: expense.vendorId } : await resolveBillVendor(store, organization.id, expense.vendor ?? undefined, undefined, at);
  const dueDate = billDate(body.dueDate, today, 'dueDate');
  assertDueAfterIssue(expense.occurredOn, dueDate);
  const reference = body.reference?.trim() ? body.reference.trim() : null;
  return {
    organizationId: organization.id,
    expenseId: expense.id,
    expectedVersion: expense.version,
    bill: {
      organizationId: organization.id,
      ...vendor,
      currency: expense.currency,
      grossMinor: expense.amountMinor,
      vatTreatment: expense.vatTreatment,
      vatRateBasisPoints: expense.vatRateBasisPoints,
      netMinor: expense.netMinor,
      vatMinor: expense.vatMinor,
      allocationNumber: expense.allocationNumber,
      issueDate: expense.occurredOn,
      dueDate,
      title: expense.title,
      reference,
      notes: expense.notes,
      categoryId: expense.categoryId,
      createdByUserId: userId,
    },
  };
}
