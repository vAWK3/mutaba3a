import { useEffect, useRef, useState } from 'react';
import { useSavedFlashStore } from '../../lib/savedFlashStore';
import { isStaleAnchor, type SearchWriteOptions } from './filters';

/**
 * A list that Show can start at a saved record (MUT-91; ExpensesList and
 * ConversionsList). One place for what both need:
 * - `show(id)`: replace the filters with `{ anchor: id }` (a history entry of its
 *   own, so Back restores the filters, MUT-901) and ask the note above the list to
 *   take focus. When the list already is exactly `{ anchor: id }` nothing would
 *   navigate, so the save is re-armed and the list refetched instead;
 * - `showLatest()`: drop the anchor, keep the other filters, and move focus to the
 *   page heading (the note that held it is gone);
 * - a stale anchor (the server's ANCHOR_NOT_FOUND 404: the record is gone, or a
 *   bookmark outlived it) drops itself instead of reading as a lost profile.
 */
export function useAnchoredList<F extends { anchor?: string }>(
  filters: F,
  setFilters: (next: F, options?: SearchWriteOptions) => void,
  listError: unknown,
  refetch?: () => void,
) {
  const [focusRequest, setFocusRequest] = useState(0);
  const staleAnchor = Boolean(filters.anchor) && isStaleAnchor(listError);

  // Once per stale anchor: setFilters is a new function every render, so read the latest through a ref.
  const latest = useRef({ filters, setFilters });
  useEffect(() => {
    latest.current = { filters, setFilters };
  });
  useEffect(() => {
    if (staleAnchor) latest.current.setFilters({ ...latest.current.filters, anchor: undefined });
  }, [staleAnchor]);

  const show = (anchor: string) => {
    setFocusRequest((n) => n + 1);
    const onlyAnchor = Object.entries(filters).every(([key, value]) => key === 'anchor' || value === undefined);
    if (filters.anchor === anchor && onlyAnchor) {
      // The URL would not change, so the list's own effect never re-runs: reopen the claim and read the list again.
      const store = useSavedFlashStore.getState();
      if (store.pending && store.pending.ids[0] === anchor) store.rearm({ ...store.pending, messaged: true });
      refetch?.();
      return;
    }
    setFilters({ anchor } as F, { push: true });
  };
  const showLatest = () => {
    setFilters({ ...filters, anchor: undefined });
    focusPageHeading();
  };

  return { staleAnchor, focusRequest, show, showLatest };
}

/** The page's h1, after the next paint (the note that had focus is leaving): it is not a tab stop, only a landing. */
function focusPageHeading() {
  requestAnimationFrame(() => {
    const heading = document.querySelector<HTMLElement>('main h1, .hp-page h1, h1');
    if (!heading) return;
    if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
    heading.focus();
  });
}
