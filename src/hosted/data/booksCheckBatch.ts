import { useSyncExternalStore } from 'react';

/**
 * The upload batch whose result the Receipts page announces (MUT-1062 AC5). A multi-drop of three or more sends one
 * `batchId`; once its reads finish the server has run the check, and the page shows «{m} matched · {n} need you» until
 * it is opened or has nothing to say. Held in memory and in this tab's session storage (so a reload keeps it), one batch
 * per profile: a newer batch replaces the older.
 */

const STORAGE_KEY = 'mtb3a.booksCheck.batch';
/** A batch is a drop of at least this many files; the server runs its check from the same number. */
export const BATCH_MIN_FILES = 3;

type Watched = Record<string, string>;

let watched: Watched = read();
const listeners = new Set<() => void>();

function read(): Watched {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}');
    if (parsed && typeof parsed === 'object') return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    // Unreadable storage: nothing to restore
  }
  return {};
}

function commit(next: Watched) {
  watched = next;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage is a convenience; the banner still works in memory
  }
  for (const listener of listeners) listener();
}

/** A drop of `files` files carries a batch id when it is big enough to be checked as one. */
export function batchIdFor(fileCount: number, mint: () => string = () => crypto.randomUUID()): string | undefined {
  return fileCount >= BATCH_MIN_FILES ? mint() : undefined;
}

export function watchBatch(profileId: string, batchId: string) {
  commit({ ...watched, [profileId]: batchId });
}

export function clearBatch(profileId: string) {
  if (!(profileId in watched)) return;
  const { [profileId]: _gone, ...rest } = watched;
  void _gone;
  commit(rest);
}

export function useWatchedBatch(profileId: string): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => watched[profileId] ?? null,
    () => null,
  );
}

/** Tests: forget every batch and reread storage. */
export function resetBatches() {
  watched = {};
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing stored
  }
  for (const listener of listeners) listener();
}
