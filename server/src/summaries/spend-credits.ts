import type { IsoDate } from '../dates.js';
import type { ExpenseCreditInRange, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1810 (ADR-529 §4, Basel 2026-12-12 Q1 = A): a supplier credit applied to an expense lowers spend by its amount,
 * in its currency, on the credit note's date (`appliedOn`), under the expense's category, vendor, client and project.
 * Earlier months never change. Credits on bills change nothing (a bill posts only what was paid). Never a negative
 * expense on the wire: spend readers merge these rows into their sums, and `credit: true` keeps them out of counts.
 * The one source is `store.supplierCredits.expenseCreditsBetween` (live applications on live, counted expenses).
 */
export interface SpendCreditRow {
  credit: true;
  currency: string;
  /** Negative: the credit comes off spend. */
  amountMinor: bigint;
  occurredOn: IsoDate;
  categoryId: string | null;
  customerId: string | null;
  projectId: string | null;
  vendorId: string | null;
}

/** The credits as negative spend rows on their own dates. */
export function spendCreditRows(credits: readonly ExpenseCreditInRange[]): SpendCreditRow[] {
  return credits.map((c) => ({ credit: true, currency: c.currency, amountMinor: -c.amountMinor, occurredOn: c.appliedOn, categoryId: c.categoryId, customerId: c.customerId, projectId: c.projectId, vendorId: c.vendorId }));
}

/** The spend rows of a range: expenses, then the credits dated in it (optionally only one client's or project's). */
export function withSpendCredits<T>(expenses: readonly T[], credits: readonly ExpenseCreditInRange[], only: { customerId?: string | undefined; projectId?: string | undefined; vendorId?: string | undefined; categoryId?: string | undefined } = {}): Array<T | SpendCreditRow> {
  const rows = spendCreditRows(credits).filter((r) => (only.customerId === undefined || r.customerId === only.customerId) && (only.projectId === undefined || r.projectId === only.projectId) && (only.vendorId === undefined || r.vendorId === only.vendorId) && (only.categoryId === undefined || r.categoryId === only.categoryId));
  return [...expenses, ...rows];
}

/** Whether a spend row is a credit (counted in totals, never in an expense count). */
export function isSpendCredit(row: object): row is SpendCreditRow {
  return (row as { credit?: unknown }).credit === true;
}

/** The credits dated in [from, to]; `from` null = since the first record. */
export function spendCreditsBetween(store: LedgerStore, organizationId: string, from: IsoDate | null, to: IsoDate): Promise<ExpenseCreditInRange[]> {
  return store.supplierCredits.expenseCreditsBetween(organizationId, from ?? '0000-01-01', to);
}
