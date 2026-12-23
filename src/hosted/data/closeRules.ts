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
