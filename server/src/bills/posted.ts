import { ApiError } from '../errors.js';
import type { ExpenseRecord } from '../repositories/ports.js';

/**
 * MUT-308 (ADR-360, firm-books D7): an expense a bill payment posted is read-only. It changes only through its payment
 * (reverse it, record it again), so the bill and the spend can never drift apart (AC3). PATCH, DELETE and move refuse it.
 */
export function assertNotPostedByBill(expense: Pick<ExpenseRecord, 'billId' | 'billPaymentId'>): void {
  if (expense.billPaymentId && expense.billId) throw new ApiError('CONFLICT', 'This expense came from a bill payment; reverse the payment to change it', { reason: 'POSTED_BY_BILL', billId: expense.billId });
}
