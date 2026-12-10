import type { IssuedDocumentsQuery } from '../api/client';
import { monthBounds, type DocumentsListSearch } from './filters';

/** MUT-1594: the list query the filters name: the chip, Not sent (only while sending exists), search, sort and the month. */
export function listQueryOf(search: DocumentsListSearch, canSend: boolean, customerId: string | undefined, base: IssuedDocumentsQuery = {}): Omit<IssuedDocumentsQuery, 'cursor'> {
  return {
    ...(customerId ? { customerId } : {}),
    ...base,
    ...(search.month ? monthBounds(search.month) : {}),
    ...(search.state ? { state: search.state } : {}),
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
