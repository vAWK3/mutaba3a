import type { BooksMonth } from '../../data/booksMonths';

/** MUT-2817: each month's five steps. The server counts them (`GET /v1/books/months`); this only orders what it says. */

export const STEP_KEYS = ['review', 'statements', 'needs', 'check', 'close'] as const;
export type StepKey = (typeof STEP_KEYS)[number];

/** The names the pages already have (the approved drawing's). */
export const STEP_TITLE: Record<StepKey, string> = {
  review: 'hosted.expenses.views.review',
  statements: 'hosted.booksCheck.g.recon',
  needs: 'hosted.expenses.views.needs',
  check: 'hosted.booksCheck.title',
  close: 'hosted.close.tab',
};

export interface Step {
  key: StepKey;
  /** Null for the close, which is not a count. */
  count: number | null;
}

/** A step the profile does not have is not listed; the current month has no close. */
export function stepsOf(month: BooksMonth): Step[] {
  const { review, statements, needsReceipt, booksCheck, close } = month.steps;
  const counted: Array<[StepKey, number | null]> = [['review', review], ['statements', statements], ['needs', needsReceipt], ['check', booksCheck]];
  const steps: Step[] = counted.flatMap(([key, count]) => (count === null ? [] : [{ key, count }]));
  return close === null || month.current ? steps : [...steps, { key: 'close', count: null }];
}

export function nextStepOf(month: BooksMonth): StepKey | null {
  return stepsOf(month).find((step) => (step.count ?? 0) > 0)?.key ?? (month.closable && month.steps.close === 'OPEN' ? 'close' : null);
}

export type MonthState = 'closed' | 'ready' | 'left';
export const stateOf = (month: BooksMonth): MonthState => (month.closed ? 'closed' : month.left === 0 ? 'ready' : 'left');

const byMonth = (a: BooksMonth, b: BooksMonth) => a.month.localeCompare(b.month);

/**
 * Open months oldest first, then the closed ones newest first. Of the year before, only the months that still have
 * something, or may be closed next, and its last month, which has only just ended.
 */
export function listedMonths(current: readonly BooksMonth[], previous: readonly BooksMonth[], closedThrough: string | null): BooksMonth[] {
  const kept = previous.filter((m, i) => !m.closed && (m.left > 0 || (closedThrough !== null && m.closable) || i === previous.length - 1));
  const all = [...kept, ...current];
  return [...all.filter((m) => !m.closed).sort(byMonth), ...all.filter((m) => m.closed).sort(byMonth).reverse()];
}

export const oldestOpen = (months: readonly BooksMonth[]): BooksMonth | undefined => [...months].sort(byMonth).find((m) => !m.closed && m.left > 0);

export const totalLeft = (months: readonly BooksMonth[]): number => months.reduce((sum, m) => sum + (m.closed ? 0 : m.left), 0);
