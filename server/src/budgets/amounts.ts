import type { IsoMonth } from '../dates.js';
import { MAX_AMOUNT_MINOR } from '../money.js';

/**
 * MUT-1515 (ADR-743): a budget line's money is one map, month → minor units in the line's own currency. Months with
 * nothing are absent, never zero. The timing presets on screen only write this map. Pure.
 */
export type BudgetAmounts = Readonly<Record<IsoMonth, bigint>>;

export type AmountsProblem = 'MONTH_OUTSIDE_YEAR' | 'AMOUNT_INVALID';

export function amountsProblem(amounts: BudgetAmounts, months: readonly IsoMonth[]): AmountsProblem | null {
  const inYear = new Set(months);
  for (const [month, minor] of Object.entries(amounts)) {
    if (!inYear.has(month)) return 'MONTH_OUTSIDE_YEAR';
    if (minor < 0n || minor > MAX_AMOUNT_MINOR) return 'AMOUNT_INVALID';
  }
  return null;
}

/** Sorted by month, zeros dropped, so two equal maps are equal as text too. */
export function normalized(amounts: BudgetAmounts): Record<IsoMonth, bigint> {
  return Object.fromEntries(Object.entries(amounts).filter(([, v]) => v > 0n).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** `next` from month `from` on; what was there before it stays (an approved budget's earlier months, ADR-743 d2). */
export function appliedFrom(current: BudgetAmounts, next: BudgetAmounts, from: IsoMonth | null): Record<IsoMonth, bigint> {
  if (from === null) return normalized(next);
  const kept = Object.entries(current).filter(([m]) => m < from);
  const changed = Object.entries(next).filter(([m]) => m >= from);
  return normalized(Object.fromEntries([...kept, ...changed]));
}

export interface AmountsChange {
  before: Record<IsoMonth, bigint>;
  after: Record<IsoMonth, bigint>;
}

/** Only the months that differ (a missing month reads as zero); null when none does. The line's History row. */
export function changedMonths(before: BudgetAmounts, after: BudgetAmounts): AmountsChange | null {
  const months = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().filter((m) => (before[m] ?? 0n) !== (after[m] ?? 0n));
  if (months.length === 0) return null;
  return { before: Object.fromEntries(months.map((m) => [m, before[m] ?? 0n])), after: Object.fromEntries(months.map((m) => [m, after[m] ?? 0n])) };
}

/** What a line plans for `month`; zero after the line was ended. */
export function amountIn(line: { amounts: BudgetAmounts; deletedAt: Date | null; endedFrom: IsoMonth | null }, month: IsoMonth): bigint {
  if (line.deletedAt !== null && (line.endedFrom === null || month >= line.endedFrom)) return 0n;
  return line.amounts[month] ?? 0n;
}

/** Every month of the year has an amount: the "Every month" group. */
export function isEveryMonth(amounts: BudgetAmounts, months: readonly IsoMonth[]): boolean {
  return months.every((m) => (amounts[m] ?? 0n) > 0n);
}
