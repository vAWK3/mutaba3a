import type { IssuedDocumentsQuery } from '../api/client';
import { DOC_STATES, monthBounds, type DocumentsListSearch } from './filters';

/** MUT-1594: the list query the filters name: the chip, Not sent (only while sending exists), search, sort and the month. */
export function listQueryOf(search: DocumentsListSearch, canSend: boolean, customerId: string | undefined, base: IssuedDocumentsQuery = {}): Omit<IssuedDocumentsQuery, 'cursor'> {
  return {
    ...(customerId ? { customerId } : {}),
    ...base,
    ...(search.month ? monthBounds(search.month) : {}),
    // MUT-1975: the Quotes chip is the type QUOTE (and a quote state); the payment chips never apply to a quote.
    // MUT-2171: the Delivery notes chip is the type DELIVERY_NOTE; the payment chips never apply to a note either.
    ...(search.notes ? { docType: 'DELIVERY_NOTE' as const } : search.quotes ? { docType: 'QUOTE' as const, ...(search.quoteState ? { quoteState: search.quoteState } : {}), ...(search.accepted ? { accepted: 'true' as const } : {}) } : search.state && (DOC_STATES as readonly string[]).includes(search.state) ? { state: search.state as (typeof DOC_STATES)[number] } : {}),
    ...(canSend && search.notSent ? { notSent: 'true' as const } : {}),
    ...(search.q ? { q: search.q } : {}),
    ...(search.sort ? { sort: search.sort } : {}),
  };
}

/** The counts take the same filters minus the chip and the sort (the chips are what is being counted). */
export function countFiltersOf(query: Omit<IssuedDocumentsQuery, 'cursor'>): Omit<IssuedDocumentsQuery, 'cursor' | 'state' | 'sort'> {
  const { state, sort, ...rest } = query;
  void state;
  void sort;
  return rest;
}

/**
 * MUT-1700: the month menu's values: the months that have a document under the other filters (the counts' `months`,
 * newest first). A month already chosen stays listed, so the filter in force is always shown.
 */
export function menuMonths(months: readonly { month: string }[] | undefined, chosen: string | undefined): string[] {
  const values = (months ?? []).map((m) => m.month);
  return chosen && !values.includes(chosen) ? [chosen, ...values].sort((a, b) => b.localeCompare(a)) : values;
}

/** MUT-1975: the chips' counts: the list's filters without any chip (payment or Quotes), so every chip keeps its number. */
export function countQueryOf(search: DocumentsListSearch, canSend: boolean, customerId: string | undefined, base: IssuedDocumentsQuery = {}): Omit<IssuedDocumentsQuery, 'cursor' | 'state' | 'sort'> {
  return countFiltersOf(listQueryOf({ ...search, quotes: undefined, quoteState: undefined, accepted: undefined, notes: undefined }, canSend, customerId, base));
}
