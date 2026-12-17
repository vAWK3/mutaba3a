import type { ProfileHome } from '../api/client';

type IssuedItem = ProfileHome['documents']['items'][number];
type ReceivedItem = ProfileHome['received']['items'][number];

/** MUT-2145: how many rows each of Home's two recent lists shows. */
export const RECENT_SHOWN = 5;

export type RecentDocument = { direction: 'issued'; id: string; on: string; item: IssuedItem } | { direction: 'received'; id: string; on: string; item: ReceivedItem };

/**
 * Recent documents (MUT-2145, `ux.md` 4.5): the issued and the supplier's documents in one list, newest day first, the
 * newest five. On the same day an issued document comes before a received one; within a kind the server's order stays.
 */
export function mergeRecentDocuments(issued: readonly IssuedItem[], received: readonly ReceivedItem[], limit = RECENT_SHOWN): RecentDocument[] {
  const rows: RecentDocument[] = [
    ...issued.map(
      (item): RecentDocument => ({
        direction: 'issued',
        id: item.id,
        on: item.issuedOn,
        item,
      }),
    ),
    ...received.map(
      (item): RecentDocument => ({
        direction: 'received',
        id: item.id,
        on: item.receivedOn,
        item,
      }),
    ),
  ];
  // Array#sort is stable: equal days keep the issued-first, server-order arrangement above.
  return rows.sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : 0)).slice(0, limit);
}
