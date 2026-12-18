import type { DeliveryState } from './delivery.js';
import { countQuotes, matchesQuoteState, type QuoteCounts, type QuoteStateFilter, type QuoteStatus } from './quote.js';
import type { Settlement } from './settlement.js';

/**
 * MUT-1641 (M3): the documents list's status filters and chip counts, over the state `stateOf` / `deliveryOf` derive.
 * The memory store (and so the signed-out portal) applies these to each document; Postgres applies the same rules to
 * the `issued_document_states` view, and the parity test holds the two together.
 *
 * | filter    | keeps                                                   |
 * | unpaid    | OPEN and PARTLY_PAID (overdue or not)                    |
 * | overdue   | OPEN and PARTLY_PAID whose due date is before today      |
 * | paid      | PAID                                                    |
 * | cancelled | CANCELLED                                               |
 * | notSent   | delivery NOT_SENT (a Sent or Shared document went out); combines with any state |
 *
 * A credit note has no settlement, so it shows only under no state.
 */
export const ISSUED_STATE_FILTERS = ['unpaid', 'overdue', 'paid', 'cancelled'] as const;
export type IssuedStateFilter = (typeof ISSUED_STATE_FILTERS)[number];

export interface StatusRow {
  settlement: Settlement | null;
  overdue: boolean;
  /** MUT-1635: what is still owed (searched as an amount); null where the document has none. */
  outstandingMinor?: bigint | null;
  delivery: DeliveryState;
  /** MUT-1975: a quote's status (quote.ts); null or absent on every other type. */
  quoteStatus?: QuoteStatus | null;
  /** MUT-2010: a quote with an acceptance. */
  accepted?: boolean;
}

export interface StatusFilter {
  state?: IssuedStateFilter;
  notSent?: boolean;
  /** MUT-1975: keeps only quotes in this status. */
  quoteState?: QuoteStateFilter;
  /** MUT-2010: keeps only quotes with an acceptance. */
  accepted?: boolean;
}

/** Chip counts: numbers only, never money (ADR-004). `notSent` is null while sending is off. */
export interface IssuedDocumentCounts {
  all: number;
  unpaid: number;
  overdue: number;
  paid: number;
  cancelled: number;
  notSent: number | null;
  /** MUT-1975: quotes by status, under the same filters (and Not sent). */
  quotes: QuoteCounts;
}

/** MUT-1700: one month of the documents list's month menu: `YYYY-MM` of the document date, and how many documents it holds. */
export interface IssuedMonthCount {
  month: string;
  count: number;
}

/** MUT-1700: the months that have a document, newest first (document dates are already the profile's day). */
export function countMonths(documentDates: readonly string[]): IssuedMonthCount[] {
  const counts = new Map<string, number>();
  for (const date of documentDates) counts.set(date.slice(0, 7), (counts.get(date.slice(0, 7)) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => b.localeCompare(a)).map(([month, count]) => ({ month, count }));
}

const unpaid = (row: StatusRow) => row.settlement === 'OPEN' || row.settlement === 'PARTLY_PAID';

function matchesState(row: StatusRow, state: IssuedStateFilter): boolean {
  switch (state) {
    case 'unpaid':
      return unpaid(row);
    case 'overdue':
      return unpaid(row) && row.overdue;
    case 'paid':
      return row.settlement === 'PAID';
    case 'cancelled':
      return row.settlement === 'CANCELLED';
  }
}

export function matchesStatus(row: StatusRow, filter: StatusFilter): boolean {
  if (filter.notSent && row.delivery !== 'NOT_SENT') return false;
  if (filter.quoteState && !(row.quoteStatus && matchesQuoteState({ status: row.quoteStatus }, filter.quoteState))) return false;
  if (filter.accepted && !row.accepted) return false;
  return !filter.state || matchesState(row, filter.state);
}

/** The counts for rows already narrowed by the list's other filters; `notSent` narrows every chip when on. */
export function countStates(rows: readonly StatusRow[], options: { notSent?: boolean; withNotSent: boolean }): IssuedDocumentCounts {
  const kept = rows.filter((r) => matchesStatus(r, { notSent: options.withNotSent && options.notSent === true }));
  const count = (state: IssuedStateFilter) => kept.filter((r) => matchesState(r, state)).length;
  return {
    all: kept.length,
    unpaid: count('unpaid'),
    overdue: count('overdue'),
    paid: count('paid'),
    cancelled: count('cancelled'),
    notSent: options.withNotSent ? kept.filter((r) => r.delivery === 'NOT_SENT').length : null,
    quotes: countQuotes(kept.map((r) => r.quoteStatus)),
  };
}
