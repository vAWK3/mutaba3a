import type { LedgerStore } from '../repositories/ports.js';

/** MUT-1598: the display names of the distinct people behind a list of entries, one read each (never one per entry). Gone accounts are absent. */
export async function actorNamesOf(store: Pick<LedgerStore, 'users'>, ids: ReadonlyArray<string | null>): Promise<Map<string, string>> {
  const distinct = [...new Set(ids.filter((id): id is string => id !== null))];
  const found = await Promise.all(distinct.map((id) => store.users.getById(id)));
  return new Map(found.flatMap((u) => (u ? [[u.id, u.displayName] as [string, string]] : [])));
}
