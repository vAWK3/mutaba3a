import type { IsoDate } from '../dates.js';
import { monthsBack } from './rules/r4-no-receipt.js';

/**
 * MUT-1654 (ADR-497 D11, Basel 2026-12-10): how far back the Books check looks. One picker for every rule, applied to the
 * finding's own day (`subjectOn`). The run stores the widest window; the views and the counts filter it.
 *
 *   MONTH  this month
 *   M3     the last three full months and this one (the default; Home's count and the reminder always use it)
 *   M12    the last twelve full months and this one
 */
export const BOOKS_CHECK_WINDOWS = ['MONTH', 'M3', 'M12'] as const;
export type BooksCheckWindow = (typeof BOOKS_CHECK_WINDOWS)[number];

export const DEFAULT_BOOKS_CHECK_WINDOW: BooksCheckWindow = 'M3';
/** What the run keeps: every window reads from it. */
export const WIDEST_BOOKS_CHECK_WINDOW: BooksCheckWindow = 'M12';

const MONTHS_BACK: Record<BooksCheckWindow, number> = { MONTH: 0, M3: 3, M12: 12 };

export function booksCheckWindowOf(value: string | null | undefined): BooksCheckWindow | null {
  return (BOOKS_CHECK_WINDOWS as readonly string[]).includes(value ?? '') ? (value as BooksCheckWindow) : null;
}

/** The first day of the window (it runs to today). */
export function windowFrom(today: IsoDate, window: BooksCheckWindow): IsoDate {
  return monthsBack(today, MONTHS_BACK[window]);
}

/**
 * Whether a finding belongs in the window: its day is on or after the window's first day. A finding about no day (R9's
 * missing business type, R13) is in every window.
 */
export function inWindow(subjectOn: string | null, today: IsoDate, window: BooksCheckWindow): boolean {
  return subjectOn === null || subjectOn >= windowFrom(today, window);
}

export function filterByWindow<T extends { subjectOn: string | null }>(findings: readonly T[], today: IsoDate, window: BooksCheckWindow): T[] {
  const from = windowFrom(today, window);
  return findings.filter((f) => f.subjectOn === null || f.subjectOn >= from);
}
