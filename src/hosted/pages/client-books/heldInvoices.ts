import type { Waiting } from '../../data/waitingQueries';

/** MUT-2543: how many invoices are held for each client, from the desk's Waiting for you reading. */
export function heldByClient(waiting: Waiting | null | undefined): ReadonlyMap<string, number> {
  const held = new Map<string, number>();
  for (const item of waiting?.groups.find((group) => group.source === 'allocation_hold')?.items ?? []) {
    const id = item.client?.profileId;
    if (id) held.set(id, (held.get(id) ?? 0) + 1);
  }
  return held;
}
