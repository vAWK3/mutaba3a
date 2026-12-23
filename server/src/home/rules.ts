/**
 * MUT-2043 (epic MUT-2041, ADR-630): the Home thresholds the portal's Home (MUT-657) and the phone's business Home
 * (GET /v1/profiles/{profileId}/home) share, so both read one definition. Pure TS with no imports: the portal reads it
 * through `src/lib/homeRules.ts` (the server is the authority, as with the bank list and the Form 101 rules).
 */

/** Who, not how much: up to three overdue customers by name on Home, the rest one tap away on Owed. */
export const OVERDUE_SHOWN = 3;

/** "Due soon" is the next seven days (bills D6, MUT-310's "due this week"; Home cards' `due` urgency). */
export const DUE_SOON_DAYS = 7;

/** A reporting period that has not ended shows on Home once it closes within this many days (MUT-604). */
export const PERIOD_CLOSING_DAYS = 5;

/** A confirmed period stays on Home this many days after it ended (MUT-604). */
export const PERIOD_CONFIRMED_SHOWN_DAYS = 30;

/** After a Remind, the overdue card for that customer stays hidden this many days (Basel, 2026-12-16; MUT-2045). */
export const REMINDED_HIDDEN_DAYS = 3;

const DAY_MS = 86_400_000;
const dayMs = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`);

/** Calendar days from `from` to `to` (YYYY-MM-DD); negative when `to` is earlier. */
export function calendarDaysBetween(from: string, to: string): number {
  return Math.round((dayMs(to) - dayMs(from)) / DAY_MS);
}

/** The fields of a reporting period the Home pick reads. */
export interface HomePeriodFacts {
  end: string;
  state: string | null;
}

/**
 * MUT-604 (ux.md §4): which period Home shows. The previous period while it is not a confirmed one more than
 * PERIOD_CONFIRMED_SHOWN_DAYS past its end; else the current one when it closes within PERIOD_CLOSING_DAYS
 * (`closing`). Null when neither applies.
 */
export function pickHomePeriod<P extends HomePeriodFacts>(previous: P | null, current: P | null, today: string): { period: P; closing: boolean } | null {
  const todayMs = dayMs(today);
  if (previous && !(previous.state === 'CONFIRMED' && todayMs - dayMs(previous.end) > PERIOD_CONFIRMED_SHOWN_DAYS * DAY_MS)) return { period: previous, closing: false };
  if (current && dayMs(current.end) - todayMs <= PERIOD_CLOSING_DAYS * DAY_MS && dayMs(current.end) >= todayMs) return { period: current, closing: true };
  return null;
}

/** The month after `month` (YYYY-MM). */
export function nextMonth(month: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 7);
}

/**
 * MUT-312 (U6): the month Home names as not closed, or null. Only a firm that has closed before (it uses the close), once
 * the month after its last closed one has ended, and from the 5th of the month that follows (calm: not on the 1st).
 */
export function monthNotClosed(closedThrough: string | null | undefined, today: string): string | null {
  if (!closedThrough) return null;
  const next = nextMonth(closedThrough);
  const thisMonth = today.slice(0, 7);
  if (next >= thisMonth) return null;
  if (thisMonth === nextMonth(next) && today.slice(8, 10) < '05') return null;
  return next;
}
