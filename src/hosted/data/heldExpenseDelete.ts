import type { QueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { invalidateExpenses } from './expenseQueries';

/**
 * MUT-2206: an expense delete held behind an Undo toast (the held-write pattern of MUT-628, for a delete). Nothing is
 * sent while the toast is up: Undo drops it, and the expense keeps its links and receipts as they were. The delete goes
 * when the toast goes (`send`, from the toast's onClose), or by fetch keepalive as the tab closes. Module-level, so a
 * hold outlives the page that made it: Undo still works after the person leaves Books check, until the toast is gone.
 */
export interface HeldDelete {
  /** Sends the delete now; a second call, or one after `cancel`, does nothing. */
  send: () => void;
  /** Undo: nothing is sent. */
  cancel: () => void;
}

interface Hold {
  profileId: string;
  expenseId: string;
}

const held = new Map<string, Hold>();
let listening = false;

function flushOnPageHide() {
  for (const hold of held.values()) void api.deleteExpense(hold.profileId, hold.expenseId, true).catch(() => {});
  held.clear();
}

export function holdExpenseDelete(options: { profileId: string; expenseId: string; queryClient: QueryClient; onDeleted: () => void; onFailed: () => void }): HeldDelete {
  const { profileId, expenseId, queryClient } = options;
  const key = `${profileId}:${expenseId}`;
  held.set(key, { profileId, expenseId });
  if (!listening && typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushOnPageHide);
    listening = true;
  }
  return {
    send: () => {
      if (!held.delete(key)) return;
      api.deleteExpense(profileId, expenseId).then(
        () => {
          invalidateExpenses(queryClient, profileId);
          options.onDeleted();
        },
        () => options.onFailed(),
      );
    },
    cancel: () => {
      held.delete(key);
    },
  };
}

/** Whether a delete of this expense is being held (its rows stay hidden meanwhile). Tests reset with `resetHeldDeletes`. */
export function isDeleteHeld(profileId: string, expenseId: string): boolean {
  return held.has(`${profileId}:${expenseId}`);
}

export function resetHeldDeletes(): void {
  held.clear();
}
