import { addDays, compareIsoDates, type IsoDate } from '../dates.js';
import { billOutstanding } from '../bills/state.js';
import type { BillRecord, ExpenseRecord } from '../repositories/ports.js';
import { expenseLeft, sameVendorName } from './state.js';

/**
 * MUT-1800 (plan T7): where a supplier credit probably belongs, best first. Never applied by itself: the person picks.
 *  0. `filed`: the expense its credit note is already filed on (a document on it, MUT-1799);
 *  1. `reference`: a live bill or expense whose own number equals the number the credit note names (digits only),
 *     of the same vendor when the credit has one;
 *  2. `vendor_amount`: the vendor's open bills in the currency, issued in the 180 days up to the credit's date, that
 *     still owe at least the credit, nearest amount first; then its expenses the same way.
 * At most five, each target once. Pure.
 */
export const SUGGESTION_WINDOW_DAYS = 180;
export const MAX_SUGGESTIONS = 5;

export type SuggestionMatch = 'filed' | 'reference' | 'vendor_amount';

export interface CreditToPlace {
  vendorId: string | null;
  vendor: string | null;
  currency: string;
  amountMinor: bigint;
  issueDate: IsoDate;
  referencedNumber: string | null;
}

export interface ExpenseCandidate {
  expense: ExpenseRecord;
  creditedMinor: bigint;
  documentNumbers: readonly string[];
}

export interface Suggestion {
  target: { kind: 'bill'; bill: BillRecord } | { kind: 'expense'; expense: ExpenseRecord };
  matchedBy: SuggestionMatch;
  leftMinor: bigint;
}

/** Only the digits of a document number ("INV-0012345" → "0012345"); empty when it has none. */
export function digitsOf(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

/** Equal by digits, leading zeros ignored, and never on an empty number. */
export function sameNumber(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = digitsOf(a).replace(/^0+/, '');
  const y = digitsOf(b).replace(/^0+/, '');
  return x !== '' && x === y;
}

/** The earliest issue date the window takes for a credit dated `issueDate`. */
export function windowStart(issueDate: IsoDate): IsoDate {
  return addDays(issueDate, -SUGGESTION_WINDOW_DAYS);
}

function vendorOfBill(credit: CreditToPlace, bill: BillRecord): boolean {
  return credit.vendorId ? bill.vendorId === credit.vendorId : sameVendorName(bill.vendor, credit.vendor);
}

function vendorOfExpense(credit: CreditToPlace, expense: ExpenseRecord): boolean {
  if (credit.vendorId && expense.vendorId) return expense.vendorId === credit.vendorId;
  return sameVendorName(expense.vendor, credit.vendor);
}

function inWindow(credit: CreditToPlace, date: IsoDate): boolean {
  return compareIsoDates(date, credit.issueDate) <= 0 && compareIsoDates(date, windowStart(credit.issueDate)) >= 0;
}

function nearest(credit: CreditToPlace) {
  return (a: { left: bigint; date: IsoDate; id: string }, b: { left: bigint; date: IsoDate; id: string }): number => {
    const da = a.left - credit.amountMinor;
    const db = b.left - credit.amountMinor;
    if (da !== db) return da < db ? -1 : 1;
    return compareIsoDates(b.date, a.date) || (a.id < b.id ? -1 : 1);
  };
}

export function suggestTargets(credit: CreditToPlace, bills: readonly BillRecord[], expenses: readonly ExpenseCandidate[], filedExpenseId: string | null = null): Suggestion[] {
  const out: Suggestion[] = [];
  const taken = new Set<string>();
  const push = (s: Suggestion) => {
    const id = s.target.kind === 'bill' ? s.target.bill.id : s.target.expense.id;
    if (taken.has(id) || s.leftMinor <= 0n || out.length >= MAX_SUGGESTIONS) return;
    taken.add(id);
    out.push(s);
  };
  const liveBills = bills.filter((b) => !b.deletedAt && b.status === 'OPEN' && b.currency === credit.currency);
  const liveExpenses = expenses.filter((e) => !e.expense.deletedAt && e.expense.currency === credit.currency);

  const filed = filedExpenseId ? liveExpenses.find((e) => e.expense.id === filedExpenseId) : undefined;
  if (filed) push({ target: { kind: 'expense', expense: filed.expense }, matchedBy: 'filed', leftMinor: expenseLeft(filed.expense, filed.creditedMinor) });

  if (digitsOf(credit.referencedNumber) !== '') {
    const knownVendor = Boolean(credit.vendorId || (credit.vendor ?? '').trim());
    for (const bill of liveBills) if (sameNumber(bill.reference, credit.referencedNumber) && (!knownVendor || vendorOfBill(credit, bill))) push({ target: { kind: 'bill', bill }, matchedBy: 'reference', leftMinor: billOutstanding(bill) });
    for (const e of liveExpenses) if (e.documentNumbers.some((n) => sameNumber(n, credit.referencedNumber)) && (!knownVendor || vendorOfExpense(credit, e.expense))) push({ target: { kind: 'expense', expense: e.expense }, matchedBy: 'reference', leftMinor: expenseLeft(e.expense, e.creditedMinor) });
  }

  const order = nearest(credit);
  const billMatches = liveBills
    .filter((b) => vendorOfBill(credit, b) && inWindow(credit, b.issueDate) && billOutstanding(b) >= credit.amountMinor)
    .map((bill) => ({ bill, left: billOutstanding(bill), date: bill.issueDate, id: bill.id }))
    .sort(order);
  for (const m of billMatches) push({ target: { kind: 'bill', bill: m.bill }, matchedBy: 'vendor_amount', leftMinor: m.left });
  const expenseMatches = liveExpenses
    .filter((e) => vendorOfExpense(credit, e.expense) && inWindow(credit, e.expense.occurredOn) && expenseLeft(e.expense, e.creditedMinor) >= credit.amountMinor)
    .map((e) => ({ expense: e.expense, left: expenseLeft(e.expense, e.creditedMinor), date: e.expense.occurredOn, id: e.expense.id }))
    .sort(order);
  for (const m of expenseMatches) push({ target: { kind: 'expense', expense: m.expense }, matchedBy: 'vendor_amount', leftMinor: m.left });
  return out;
}
