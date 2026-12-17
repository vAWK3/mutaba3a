import { rankMatches, type MatchSide, type Ranked } from '../matching/document-match.js';
import type { BillRecord, ExpenseReceiptRecord, ExpenseRecord, LedgerStore } from '../repositories/ports.js';
import { linkedOfBill, linkedOfExpense, type LinkedItem } from './linked-papers.js';

/** MUT-2177 (ADR-640): the loads behind `linked[]` and the picker's Matches group. Reads only; behind LINKED_PAPERS. */

/** A To-review file is a match within this many days of the target's date (plan MUT-2177 item 5). */
export const MATCH_WINDOW_DAYS = 14;
/** How many To-review files the matcher reads. */
const TO_REVIEW_READ = 100;

export async function linkedOfBillLoad(store: LedgerStore, organizationId: string, bill: BillRecord, receipts: readonly ExpenseReceiptRecord[], withCredits: boolean): Promise<LinkedItem[]> {
  const allocations = await store.bills.allocationsOfBill(organizationId, bill.id);
  // A reversed payment's expense is deleted: its files are not part of the story any more.
  const posted = allocations.filter((a) => a.payment.status === 'POSTED' && a.allocation.expenseId);
  const payments = await Promise.all(posted.slice(0, 50).map(async (a) => ({ billPaymentId: a.payment.id, paidOn: a.payment.paidOn, receipts: await store.expenseReceipts.listByExpense(organizationId, a.allocation.expenseId as string) })));
  const credits = withCredits ? await store.supplierCredits.ofBill(organizationId, bill.id) : [];
  return linkedOfBill({ receipts, payments, credits });
}

export async function linkedOfExpenseLoad(store: LedgerStore, organizationId: string, expenseId: string, receipts: readonly ExpenseReceiptRecord[], withCredits: boolean): Promise<LinkedItem[]> {
  const credits = withCredits ? await store.supplierCredits.ofExpense(organizationId, expenseId) : [];
  return linkedOfExpense({ receipts, credits });
}

export function billSide(bill: BillRecord): MatchSide {
  return { party: bill.vendor, number: bill.reference, amountMinor: bill.grossMinor, currency: bill.currency, date: bill.issueDate };
}

export function expenseSide(expense: ExpenseRecord): MatchSide {
  return { party: expense.vendor, number: null, amountMinor: expense.amountMinor, currency: expense.currency, date: expense.occurredOn };
}

function minorOf(value: string | undefined): bigint | null {
  return value && /^-?\d+$/.test(value) ? BigInt(value) : null;
}

function fileSide(r: ExpenseReceiptRecord): MatchSide & { id: string } {
  const s = r.suggested;
  return { id: r.id, party: s?.vendorName?.value ?? null, number: s?.documentNumber?.value ?? null, amountMinor: minorOf(s?.totalMinor?.value), currency: s?.currency?.value ?? null, date: s?.date?.value ?? null };
}

/** The profile's To-review files that probably belong to `target`, best first. Credit notes go through apply-credit, never here. */
export async function matchesFor(store: LedgerStore, organizationId: string, target: MatchSide): Promise<Ranked<ExpenseReceiptRecord>[]> {
  const page = await store.expenseReceipts.list(organizationId, { filingStatus: 'TO_REVIEW' }, { limit: TO_REVIEW_READ, cursor: null });
  const files = page.items.filter((r) => r.documentKind !== 'CREDIT_NOTE');
  return rankMatches(target, files, fileSide, MATCH_WINDOW_DAYS);
}
