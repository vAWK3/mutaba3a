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

/** How many months back the month menu offers (this month first). */
const MONTHS_BACK = 12;

/** The month menu's values: this month and the previous ones, newest first (YYYY-MM, in the profile's day). */
export function recentMonths(today: string, count = MONTHS_BACK): string[] {
  const [year, month] = today.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}
