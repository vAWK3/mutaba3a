import { ApiError } from '../api/client';

/** MUT-312 (firm-books §9, U6): the portal's month-close rules. Months are YYYY-MM strings; they compare as strings. */

/** The month a PERIOD_CLOSED refusal names (YYYY-MM), or null for any other error. */
export function closedMonthOf(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== 'PERIOD_CLOSED') return null;
  const details = error.details as { month?: unknown } | null;
  return typeof details?.month === 'string' ? details.month : null;
}

/** MUT-312, MUT-1452: whether an entry dated `date` sits in a closed month (it wears the Closed pill). */
export function isInClosedMonth(closedThrough: string | null | undefined, date: string): boolean {
  return Boolean(closedThrough) && date.slice(0, 7) <= (closedThrough as string);
}

/** The month after `month`. */
export function nextMonth(month: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 7);
}

/**
 * U6: the month Home names as not closed, or null. Only a firm that has closed before (it uses the close), once the
 * month after its last closed one has ended, and from the 5th of the month that follows (calm: not on the 1st).
 */
export function monthNotClosed(closedThrough: string | null | undefined, today: string): string | null {
  if (!closedThrough) return null;
  const next = nextMonth(closedThrough);
  const thisMonth = today.slice(0, 7);
  if (next >= thisMonth) return null;
  if (thisMonth === nextMonth(next) && today.slice(8, 10) < '05') return null;
  return next;
}
