import type { ReceiptSuggestion } from '../repositories/ports.js';

/**
 * MUT-1335 (ADR-463): a receipt's invoice date, the library's invoice-date filter and sort. Filed: the linked bill's
 * issue date or expense's date (while it is live); otherwise the date read from the receipt; otherwise none.
 *
 * This is the one definition. The memory store derives it with this function on every read; Postgres keeps the same
 * rule in the `receipt_invoice_on` trigger function (migration `…_mut1335_receipt_invoice_on`), and the store
 * contract runs both stores against the same cases, so the two cannot drift silently.
 */
export interface InvoiceDateExpense {
  occurredOn: string;
  deletedAt: Date | null;
}

export interface InvoiceDateBill {
  issueDate: string;
  deletedAt: Date | null;
}

/** The trigger's regular expression, character for character. */
export const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Pure: the invoice date of one receipt, given the bill or expense it is filed to (null or absent when none). */
export function receiptInvoiceOn(receipt: { suggested: ReceiptSuggestion | null }, linked: { bill?: InvoiceDateBill | null; expense?: InvoiceDateExpense | null }): string | null {
  const { bill, expense } = linked;
  if (bill && !bill.deletedAt) return bill.issueDate;
  if (expense && !expense.deletedAt) return expense.occurredOn;
  const read = receipt.suggested?.date?.value;
  return typeof read === 'string' && ISO_DAY.test(read) ? read : null;
}
