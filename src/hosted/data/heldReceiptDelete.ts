import type { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { ApiError, api } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { countBucket } from './booksCheckRules';
import { receiptsKey } from './receiptQueries';

/**
 * MUT-430: To-review files deleted behind an Undo toast (the held-write pattern of MUT-2206, for library receipts; no
 * restore endpoint exists, ADR-461). The ids hide at once in every list and the To review count; nothing is sent while
 * the toast is up. Undo shows them again. The DELETEs go when the toast goes (`send`, from the toast's onClose), or by
 * fetch keepalive as the tab closes. Module-level, so a hold outlives the page that made it.
 */
export interface HeldReceiptDelete {
  /** Sends the deletes now; a second call, or one after `cancel`, does nothing. */
  send: () => void;
  /** Undo: nothing is sent, the ids show again. */
  cancel: () => void;
}

export type DeletePlace = 'review' | 'selection';

interface Hold {
  profileId: string;
  ids: string[];
  place: DeletePlace;
}

const holds = new Set<Hold>();
const listeners = new Set<() => void>();
let hiddenByProfile = new Map<string, ReadonlySet<string>>();
const NONE: ReadonlySet<string> = new Set();
let listening = false;

function publish() {
  const next = new Map<string, Set<string>>();
  for (const hold of holds) {
    const set = next.get(hold.profileId) ?? new Set<string>();
    for (const id of hold.ids) set.add(id);
    next.set(hold.profileId, set);
  }
  hiddenByProfile = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The ids of this profile whose delete is held: lists leave them out and the To review count leaves them off. */
export function useHeldReceiptIds(profileId: string): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => hiddenByProfile.get(profileId) ?? NONE, () => NONE);
}

function flushOnPageHide() {
  for (const hold of holds) for (const id of hold.ids) void api.deleteLibraryReceipt(hold.profileId, id, true).catch(() => {});
  holds.clear();
}

export interface HoldReceiptDeleteOptions {
  profileId: string;
  ids: string[];
  place: DeletePlace;
  queryClient: QueryClient;
  /** Some or all of the files were refused: `failed` came back (not filed), `filed` were filed meanwhile (409). */
  onRefused: (outcome: { failed: string[]; filed: string[] }) => void;
}

export function holdReceiptDelete(options: HoldReceiptDeleteOptions): HeldReceiptDelete {
  const { profileId, ids, place, queryClient } = options;
  const hold: Hold = { profileId, ids: [...ids], place };
  holds.add(hold);
  publish();
  if (!listening && typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushOnPageHide);
    listening = true;
  }
  const release = () => {
    holds.delete(hold);
    publish();
  };
  let sending = false;
  return {
    send: () => {
      if (!holds.has(hold) || sending) return;
      sending = true;
      void (async () => {
        const failed: string[] = [];
        const filed: string[] = [];
        let deleted = 0;
        for (const id of hold.ids) {
          try {
            await api.deleteLibraryReceipt(profileId, id);
            deleted += 1;
          } catch (error) {
            (error instanceof ApiError && error.status === 409 ? filed : failed).push(id);
          }
        }
        // The lists refetch before the ids show again, so a deleted file never flashes back.
        await Promise.all(['list', 'counts', 'one'].map((part) => queryClient.invalidateQueries({ queryKey: receiptsKey(profileId, part) })));
        release();
        if (deleted > 0) void trackPortal('receipt_deleted', { place, count_bucket: countBucket(deleted) });
        if (failed.length > 0 || filed.length > 0) options.onRefused({ failed, filed });
      })();
    },
    cancel: () => {
      if (holds.has(hold) && !sending) release();
    },
  };
}

/** Tests reset between cases. */
export function resetHeldReceiptDeletes(): void {
  holds.clear();
  publish();
}
