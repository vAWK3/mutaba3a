import { currencyExponent } from '../../lib/utils';
import { ApiError, apiErrorReason, type Bill, type BillDetail, type ExpenseDetail, type CreateSupplierCreditRequest, type Currency, type SupplierCreditSuggestion, type SupplierCreditSuggestions } from '../api/client';
import { amountToMinor, minorToDecimal } from '../lib/expenseVat';
import { canonicalAmount, leftAfter, payAmountError, type PayAmountError } from './billRules';

/**
 * MUT-1809 (epic MUT-1402, ADR-529): the portal's rules for applying a supplier credit note, pure. The wireframe pick is
 * A (2026-12-12): apply inside the To review drawer, up to three suggested targets, only a referenced-number match
 * pre-selected, the amount capped at what the credit and the target have left. Money is string and BigInt only.
 */

/** The drawer lists this many suggestions (the server sends up to five). */
export const CREDIT_SUGGESTION_LIMIT = 3;

export const suggestionKey = (s: Pick<SupplierCreditSuggestion, 'target'>): string => `${s.target.kind}:${s.target.id}`;

/** What the drawer lists: the best three, in the server's order. */
export const visibleSuggestions = (list: readonly SupplierCreditSuggestion[]): SupplierCreditSuggestion[] => list.slice(0, CREDIT_SUGGESTION_LIMIT);

/** Only a number match is chosen for the person; any other fit waits for a pick (never a silent guess). */
export function preselectedKey(list: readonly SupplierCreditSuggestion[]): string | null {
  const match = list.find((s) => s.matchedBy === 'reference');
  return match ? suggestionKey(match) : null;
}

/** The most one application can take: the smaller of what the credit and the target have left. */
export function applyCap(creditLeft: string, targetLeft: string, currency: Currency): string {
  const exponent = currencyExponent(currency);
  const credit = amountToMinor(creditLeft, exponent);
  const target = amountToMinor(targetLeft, exponent);
  if (credit === null || target === null) return targetLeft;
  return minorToDecimal(credit < target ? credit : target, exponent);
}

/** The amount's problem against `cap`, or null when it can be applied. */
export const applyAmountError = (amount: string, cap: string, currency: Currency): PayAmountError | null => payAmountError(amount, cap, currency);

/** What the read gives a credit: every part a credit needs, or null while one is missing (then the receipt's own review is the way). */
export interface CreditRead {
  vendor: string;
  currency: Currency;
  amount: string;
  issueDate: string;
  reference: string | null;
  referencedNumber: string | null;
}

export function creditReadOf(read: SupplierCreditSuggestions['read'] | undefined): CreditRead | null {
  if (!read || !read.vendor?.trim() || !read.currency || !read.amount || !read.issueDate) return null;
  const amount = canonicalAmount(read.amount.replace(/^-/, ''), read.currency);
  if (amount === null || !/[1-9]/.test(amount)) return null;
  return { vendor: read.vendor.trim(), currency: read.currency, amount, issueDate: read.issueDate, reference: read.reference, referencedNumber: read.referencedNumber };
}

/** `POST /v1/supplier-credits`: the credit from the receipt, with a first application when a target is chosen, else kept open. */
export function createCreditBody(receiptId: string, read: CreditRead, apply: { target: SupplierCreditSuggestion['target']; amount: string } | null): CreateSupplierCreditRequest {
  return {
    receiptId,
    vendor: read.vendor,
    currency: read.currency,
    amount: read.amount,
    issueDate: read.issueDate,
    ...(read.reference ? { reference: read.reference } : {}),
    ...(read.referencedNumber ? { referencedNumber: read.referencedNumber } : {}),
    ...(apply ? { apply: { ...(apply.target.kind === 'bill' ? { billId: apply.target.id } : { expenseId: apply.target.id }), amount: apply.amount } } : {}),
  };
}

/** How the target was found, as the events name it (never which bill). */
export type CreditMatch = 'reference' | 'supplier_amount' | 'picked';
export const creditMatchOf = (s: Pick<SupplierCreditSuggestion, 'matchedBy'> | null): CreditMatch => (s?.matchedBy === 'reference' ? 'reference' : s?.matchedBy === 'vendor_amount' ? 'supplier_amount' : 'picked');

/** A bill or expense number compared as digits only, the way the server matches a credit note's referenced number. */
export const digitsOf = (value: string | null | undefined): string => (value ?? '').replace(/\D/g, '');

/** A bill's number is the one the credit note names. */
export const namesBill = (referencedNumber: string | null | undefined, billReference: string | null | undefined): boolean => {
  const a = digitsOf(referencedNumber);
  return a !== '' && a === digitsOf(billReference);
};

export type CreditRefusalReason = 'over_outstanding' | 'currency' | 'already_applied' | 'bill_gone' | 'vendor' | 'closed_month';

export interface CreditRefusal {
  /** The reason as the `supplier_credit_refused` event names it; null for a failure that is no refusal (offline, 5xx). */
  reason: CreditRefusalReason | null;
  key: string;
  /** The most that fits (AMOUNT_OVER_LEFT), to say in the amount field. */
  left?: string;
  /** The drawer should read the record again: it changed on the server. */
  reread?: boolean;
}

const REASONS: Record<string, { reason: CreditRefusalReason; key: string; reread?: boolean }> = {
  AMOUNT_OVER_LEFT: { reason: 'over_outstanding', key: 'hosted.credits.errors.over', reread: true },
  CURRENCY_MISMATCH: { reason: 'currency', key: 'hosted.credits.errors.currency' },
  ALREADY_APPLIED: { reason: 'already_applied', key: 'hosted.credits.errors.alreadyApplied', reread: true },
  TARGET_NOT_LIVE: { reason: 'bill_gone', key: 'hosted.credits.errors.billGone', reread: true },
  VENDOR_MISMATCH: { reason: 'vendor', key: 'hosted.credits.errors.vendor' },
  PERIOD_CLOSED: { reason: 'closed_month', key: 'hosted.credits.errors.closed' },
};

/** What a refused credit write means to the person: the server's `details.reason` mapped to copy and to the event's reason. */
export function creditRefusal(error: unknown): CreditRefusal {
  if (!(error instanceof ApiError)) return { reason: null, key: 'hosted.bills.errors.unreachable' };
  const reason = apiErrorReason(error);
  const known = reason ? REASONS[reason] : undefined;
  if (known) {
    const left = (error.details as { left?: unknown } | null)?.left;
    return { reason: known.reason, key: known.key, ...(typeof left === 'string' ? { left } : {}), ...(known.reread ? { reread: true } : {}) };
  }
  if (reason === 'VERSION_MISMATCH') return { reason: 'already_applied', key: 'hosted.credits.errors.alreadyApplied', reread: true };
  if (error.status === 404) return { reason: 'bill_gone', key: 'hosted.credits.errors.billGone', reread: true };
  if (error.status === 0 || error.status >= 500) return { reason: null, key: 'hosted.bills.errors.unreachable' };
  return { reason: null, key: 'hosted.bills.errors.generic' };
}

/** `supplier_credit_unapplied.age_days_bucket`: how old the application was when it was undone. */
export function ageBucket(createdAt: string, now: Date): 'today' | 'this_week' | 'this_month' | 'older' {
  const days = Math.floor((now.getTime() - new Date(createdAt).getTime()) / 86_400_000);
  return days >= 30 ? 'older' : days >= 7 ? 'this_month' : days >= 1 ? 'this_week' : 'today';
}

/**
 * MUT-1826 (pick A, ux.md edges "No supplier read"): the parts of a credit note the reader did not give, which the drawer asks
 * for before it lists anything. An amount with no currency is taken as given: it is checked once the currency is chosen.
 */
export type CreditAskKey = 'vendor' | 'amount' | 'currency' | 'issueDate';

export function missingOf(read: SupplierCreditSuggestions['read'] | undefined): CreditAskKey[] {
  if (!read) return [];
  const missing: CreditAskKey[] = [];
  if (!read.vendor?.trim()) missing.push('vendor');
  const amount = read.currency && read.amount ? canonicalAmount(read.amount.replace(/^-/, ''), read.currency) : read.amount;
  if (!amount || !/[1-9]/.test(amount)) missing.push('amount');
  if (!read.currency) missing.push('currency');
  if (!read.issueDate) missing.push('issueDate');
  return missing;
}

/** What the person typed for the missing parts, as the suggest route's overrides; null until every asked part is usable. */
export interface CreditAnswers {
  vendor: string;
  amount: string;
  currency: Currency | '';
  issueDate: string;
}
export type CreditOverrides = { vendor?: string; currency?: Currency; amount?: string; issueDate?: string };

export function overridesOf(asked: readonly CreditAskKey[], typed: Partial<CreditAnswers>, read: SupplierCreditSuggestions['read'] | undefined): CreditOverrides | null {
  if (asked.length === 0 || !read) return null;
  const out: CreditOverrides = {};
  const currency = (asked.includes('currency') ? typed.currency : read.currency) || null;
  if (asked.includes('vendor')) {
    if (!typed.vendor?.trim()) return null;
    out.vendor = typed.vendor.trim();
  }
  if (asked.includes('currency')) {
    if (!currency) return null;
    out.currency = currency;
  }
  if (asked.includes('amount')) {
    const canonical = currency && typed.amount ? canonicalAmount(typed.amount, currency) : null;
    if (!canonical || !/[1-9]/.test(canonical)) return null;
    out.amount = canonical;
  }
  if (asked.includes('issueDate')) {
    if (!typed.issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(typed.issueDate)) return null;
    out.issueDate = typed.issueDate;
  }
  return out;
}

/** "Other bill…": the supplier's open bills in the credit's currency, matched by vendor id or, for a supplier just typed, by name. */
export function openBillsOf(bills: readonly Bill[], supplier: { vendorId: string | null; vendor: string }, currency: Currency, exclude: readonly string[]): Bill[] {
  const fold = (v: string) => v.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  return bills.filter((b) => b.status === 'OPEN' && b.currency === currency && !exclude.includes(b.id) && (supplier.vendorId ? b.vendorId === supplier.vendorId : fold(b.vendor) === fold(supplier.vendor)) && /[1-9]/.test(b.outstanding));
}

/** A bill the person picked beside the suggestions, in the suggestions' shape (never matched for them). */
export function suggestionOfBill(bill: Bill): SupplierCreditSuggestion {
  return { target: { kind: 'bill', id: bill.id }, matchedBy: 'vendor_amount', left: bill.outstanding, vendor: bill.vendor, reference: bill.reference, date: bill.issueDate, amount: bill.amount, title: bill.title };
}

/** MUT-2200: what a credit is set against, read the same way from a bill or an expense. */
export interface CreditSubject {
  kind: 'bill' | 'expense';
  id: string;
  vendorId: string | null;
  vendor: string;
  currency: Currency;
  total: string;
  /** What is still to set a credit against: a bill's outstanding; an expense's amount less the credits already on it. */
  left: string;
  /** The number a credit note can name; an expense has none. */
  reference: string | null;
}

export function creditSubjectOf(source: { kind: 'bill'; bill: BillDetail } | { kind: 'expense'; expense: ExpenseDetail }): CreditSubject {
  if (source.kind === 'bill') {
    const { bill } = source;
    return { kind: 'bill', id: bill.id, vendorId: bill.vendorId ?? null, vendor: bill.vendor, currency: bill.currency, total: bill.amount, left: bill.outstanding, reference: bill.reference ?? null };
  }
  const { expense } = source;
  const left = (expense.credits ?? []).reduce((rest, line) => leftAfter(rest, line.amount, expense.currency) ?? rest, expense.amount);
  return { kind: 'expense', id: expense.id, vendorId: expense.vendorId ?? null, vendor: expense.vendor ?? '', currency: expense.currency, total: expense.amount, left, reference: null };
}
