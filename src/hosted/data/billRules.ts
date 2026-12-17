import { DUE_SOON_DAYS } from '../../lib/homeRules';
import { currencyExponent } from '../../lib/utils';
import type { Bill, CreateBillPaymentRequest, Currency, HostedProfile, PayablesBlock, PayablesSummary } from '../api/client';
import { amountToMinor, minorToDecimal } from '../lib/expenseVat';

/**
 * MUT-309 (ADR-360): the portal's bill rules, pure. Who sees bills, how a bill's state reads (DR7 as the brief's D3
 * adjusts it: butter for due soon, never peach), the default due date (D5), the due-soon window (D6), the payment
 * amount check and Home's due list (AC9). Money is string and BigInt only (the portal's money lint).
 */

/** D6: "due soon" is the next seven days (MUT-310's "due this week"); one definition with the phone's Home (MUT-2043). */
export { DUE_SOON_DAYS };
/** D5: a new bill is due this many days after its bill date unless changed. */
export const DEFAULT_TERM_DAYS = 30;
/** The profile's "Bills due after N days" is a whole number of days from 0 to 365 (MUT-1468, `billTermDays`). */
export const TERM_DAYS_MAX = 365;

/** The profile's setting, or the fallback while an older server has none (MUT-1420). */
export function termDaysOf(profile: { billTermDays?: number | null }): number {
  return typeof profile.billTermDays === 'number' ? profile.billTermDays : DEFAULT_TERM_DAYS;
}

/** The due-date chips in the bill form: on the bill date, the profile's N days, and 60 (90 once N reaches 60). */
export function termChips(days: number): number[] {
  const far = days >= 60 ? 90 : 60;
  return [...new Set([0, days, far])].sort((a, b) => a - b);
}

/** The setting as typed: a whole number of days in range, else null. */
export function parseTermDays(text: string): number | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  // A whole number of days, not an amount: read digit by digit (the portal reads no money with Number).
  const days = [...text.trim()].reduce((sum, digit) => sum * 10 + (digit.charCodeAt(0) - 48), 0);
  return days <= TERM_DAYS_MAX ? days : null;
}
/** How many bills Home's Bills due group names. */
export const HOME_BILLS_SHOWN = 5;

type BillAccess = Pick<HostedProfile, 'access'>;

/**
 * Bills exist on every business profile whose role may read them, signed in (MUT-1423, ADR-480: the server publishes
 * `access.bills: none` on a personal profile); a device never has them (ADR-360 d8).
 */
export function billsVisible(profile: BillAccess, local: boolean): boolean {
  const access = profile.access.bills;
  return !local && (access === 'read' || access === 'read-write');
}

/** Adding, paying, editing and reversing need read-write bills on a profile the lapse gate leaves writable. */
export function billsWritable(profile: BillAccess, writable: boolean): boolean {
  return writable && profile.access.bills === 'read-write';
}

const DAY_MS = 86_400_000;

function utc(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

/** A real calendar date written YYYY-MM-DD ('2026-02-30', '2026-12' and '' are not). */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return new Date(utc(value)).toISOString().slice(0, 10) === value;
}

/** A calendar date `days` later (or earlier), YYYY-MM-DD. */
export function addDays(isoDate: string, days: number): string {
  return new Date(utc(isoDate) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Calendar days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

export function defaultDueDate(issueDate: string, days: number = DEFAULT_TERM_DAYS): string {
  return addDays(issueDate, days);
}

type BillState = Pick<Bill, 'status' | 'dueDate' | 'paid' | 'outstanding'>;

export type BillTone = 'paid' | 'overdue' | 'dueToday' | 'dueSoon' | 'partial' | 'open';

function settled(bill: BillState): boolean {
  return bill.status === 'SETTLED' || isZero(bill.outstanding);
}

function isZero(decimal: string): boolean {
  return !/[1-9]/.test(decimal);
}

/** How a bill reads today. `open` is the quiet state: unpaid and due later, no pill (DR7). */
export function billTone(bill: BillState, today: string): BillTone {
  if (settled(bill)) return 'paid';
  const days = daysBetween(today, bill.dueDate);
  if (days < 0) return 'overdue';
  if (days === 0) return 'dueToday';
  if (days <= DUE_SOON_DAYS) return 'dueSoon';
  return isZero(bill.paid) ? 'open' : 'partial';
}

export type BillDueLabel = { key: 'hosted.bills.due.late' | 'hosted.bills.due.inDays'; count: number } | { key: 'hosted.bills.due.today' } | { key: 'hosted.bills.due.on'; date: string };

/** The words beside a bill's due date: how late, how soon, or the date; none once paid. Plurals take `count`. */
export function billDueLabel(bill: BillState, today: string): BillDueLabel | null {
  if (settled(bill)) return null;
  const days = daysBetween(today, bill.dueDate);
  if (days < 0) return { key: 'hosted.bills.due.late', count: -days };
  if (days === 0) return { key: 'hosted.bills.due.today' };
  if (days <= DUE_SOON_DAYS) return { key: 'hosted.bills.due.inDays', count: days };
  return { key: 'hosted.bills.due.on', date: bill.dueDate };
}

export type PayAmountError = 'required' | 'invalid' | 'zero' | 'over';

/** A payment's amount: present, readable in the currency's digits, above zero and not above what is left. */
export function payAmountError(amount: string, outstanding: string, currency: Currency): PayAmountError | null {
  if (!amount.trim()) return 'required';
  const exponent = currencyExponent(currency);
  const minor = amountToMinor(amount, exponent);
  if (minor === null) return 'invalid';
  if (minor <= 0n) return 'zero';
  const left = amountToMinor(outstanding, exponent);
  if (left !== null && minor > left) return 'over';
  return null;
}

/** A typed amount as the canonical decimal the API takes ("1,000.5" → "1000.50"); null when unreadable. */
export function canonicalAmount(amount: string, currency: Currency): string | null {
  const exponent = currencyExponent(currency);
  const minor = amountToMinor(amount, exponent);
  return minor === null ? null : minorToDecimal(minor, exponent);
}

/** What is left after paying `amount`; null while the amount is unusable or above what is left. */
export function leftAfter(outstanding: string, amount: string, currency: Currency): string | null {
  const exponent = currencyExponent(currency);
  const left = amountToMinor(outstanding, exponent);
  const paying = amountToMinor(amount, exponent);
  if (left === null || paying === null || paying <= 0n || paying > left) return null;
  return minorToDecimal(left - paying, exponent);
}

/** The ways a bill is paid, in the order the pane lists them (MUT-1423; a cheque records the method only, MUT-1424). */
export const BILL_PAY_METHODS = ['BANK', 'CASH', 'CARD', 'CHEQUE'] as const;
export type BillPayMethod = (typeof BILL_PAY_METHODS)[number];

/** One bill's payment, fully allocated to it (B308-4, D4: one bill per payment from the portal). */
export function billPaymentBody(bill: Pick<Bill, 'id' | 'currency'>, values: { amount: string; paidOn: string; method: BillPayMethod; reference: string; paymentAccountId?: string | null }): CreateBillPaymentRequest {
  const amount = canonicalAmount(values.amount, bill.currency) ?? values.amount;
  const reference = values.reference.trim();
  return {
    currency: bill.currency,
    amount,
    paidOn: values.paidOn,
    method: values.method,
    ...(values.paymentAccountId && (values.method === 'CARD' || values.method === 'BANK' || values.method === 'CHEQUE') ? { paymentAccountId: values.paymentAccountId } : {}),
    ...(reference ? { reference } : {}),
    allocations: [{ billId: bill.id, amount }],
  };
}

export const BILL_FILTERS = ['open', 'overdue', 'paid'] as const;
export type BillFilter = (typeof BILL_FILTERS)[number];

/** The page filter as the list query: Open by default. */
export function billListQuery(filter: BillFilter | undefined): { status: Bill['status']; overdue?: 'true' } {
  if (filter === 'paid') return { status: 'SETTLED' };
  if (filter === 'overdue') return { status: 'OPEN', overdue: 'true' };
  return { status: 'OPEN' };
}

/** Home's Bills due (AC9): overdue first, most late first, then due within the window, soonest first; at most `limit`. */
export function homeBillsDue(bills: readonly Bill[], today: string, limit: number): Bill[] {
  return bills
    .filter((b) => !settled(b) && daysBetween(today, b.dueDate) <= DUE_SOON_DAYS)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, limit);
}

/** One currency's payables, or zeros in that currency's digits when it has no open bills (never summed, ADR-004). */
export function payablesBlock(summary: PayablesSummary | undefined, currency: Currency): PayablesBlock {
  const found = summary?.currencies.find((b) => b.currency === currency);
  if (found) return found;
  const zero = minorToDecimal(0n, currencyExponent(currency));
  return { currency, outstanding: zero, overdue: zero, openBills: 0, overdueBills: 0, aging: { notDue: zero, days1To30: zero, days31To60: zero, days60Plus: zero } };
}

/** The Owed page's currency switch: what we are owed in, then what we owe in, each once (S8). */
export function owedCurrencies(owedToUs: readonly Currency[], payables: PayablesSummary | undefined): Currency[] {
  const out: Currency[] = [];
  for (const c of [...owedToUs, ...(payables?.currencies.map((b) => b.currency) ?? [])]) if (!out.includes(c)) out.push(c);
  return out;
}
