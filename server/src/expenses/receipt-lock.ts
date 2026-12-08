import { assertNotPostedByBill } from '../bills/posted.js';
import { assertOpenPeriod } from '../close/period.js';
import type { FirmRole } from '../auth/firm-roles.js';
import type { ExpenseRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { assertSubmitterMayChange } from './approval.js';

/**
 * MUT-1327/1328 (ADR-461): a receipt on an expense changes only while that expense may change, with the refusals an
 * expense edit gives: 409 CONFLICT POSTED_BY_BILL (MUT-308), 403 ROLE_NOT_PERMITTED for a submitter's approved row
 * (MUT-307), 409 PERIOD_CLOSED for a closed month (MUT-312; thrown as PeriodClosed). Null expense (a To-review
 * receipt) or one this caller can't see: nothing to check. Answers the expense it checked.
 */
export async function assertReceiptExpenseWritable(
  store: Pick<LedgerStore, 'expenses'>,
  organization: Organization,
  role: FirmRole | null,
  expenseId: string | null,
): Promise<ExpenseRecord | null> {
  if (!expenseId) return null;
  const expense = await store.expenses.getById(organization.id, expenseId);
  if (!expense) return null;
  assertExpenseHoldsReceipts(expense, organization, role);
  return expense;
}

/** The same checks on an expense already read. */
export function assertExpenseHoldsReceipts(expense: ExpenseRecord, organization: Organization, role: FirmRole | null): void {
  assertNotPostedByBill(expense);
  assertSubmitterMayChange(expense, role, organization);
  assertOpenPeriod(organization.closedThroughMonth ?? null, [expense.occurredOn]);
}
