import { useEffect } from 'react';
import { useLocation } from '@tanstack/react-router';
import type { CreateId } from '../shell/create/createEntries';
import { quickEntryOpen, type QuickEntryId } from '../shell/quickEntries';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-1935 (contract 2.162.0, MUT-1944): `quick_entry_completed {item, outcome}` from the portal's ✦ corner tiles. A tile
 * starts an entry; the drawers it opens say when they saved something (`markQuickEntrySaved`, a no-op when no tile
 * started them); the shell watches the address and sends the event once, when the flow the tile opened is no longer
 * open. In memory only: a reload drops a started entry (nothing is sent for it). Never a name, an amount or an id.
 */

type Started = ({ from: 'corner'; item: QuickEntryId } | { from: 'plus'; item: CreateId }) & {
  /** The address showed the flow open at least once (navigation is not instant). */
  seen: boolean;
  saved: boolean;
};

let started: Started | null = null;

/** `plus`: started from the + menu (MUT-2541), whose form is open while the address carries `?create=`. */
export function startQuickEntry(item: QuickEntryId): void;
export function startQuickEntry(item: CreateId, from: 'plus'): void;
export function startQuickEntry(item: QuickEntryId | CreateId, from: 'corner' | 'plus' = 'corner'): void {
  started = { from, item, seen: false, saved: false } as Started;
}

/** A drawer saved what it records. Called by the drawers themselves; harmless when no tile opened them. */
export function markQuickEntrySaved(): void {
  if (started) started.saved = true;
}

/** Reads the address once: sends the event when the started flow has closed. Exported for the tests. */
export function settleQuickEntry(pathname: string, search: Record<string, unknown>): void {
  if (!started) return;
  if (started.from === 'plus' ? search.create !== undefined : quickEntryOpen(started.item, pathname, search)) {
    started.seen = true;
    return;
  }
  if (!started.seen) return;
  const { item, saved, from } = started;
  started = null;
  void trackPortal('quick_entry_completed', { item, outcome: saved ? 'saved' : 'cancelled', ...(from === 'plus' ? { entry_point: 'plus' } : {}) });
}

/** Mounted once by the shell (the ✦ corner), on every page of a profile. */
export function useQuickEntryCompletion(): void {
  const pathname = useLocation({ select: (location) => location.pathname });
  const search = useLocation({ select: (location) => location.search as Record<string, unknown> });
  useEffect(() => settleQuickEntry(pathname, search), [pathname, search]);
}

/** Tests only. */
export function resetQuickEntry(): void {
  started = null;
}
