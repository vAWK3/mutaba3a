import { useMemo, useReducer } from 'react';

/**
 * MUT-1333 (epic MUT-1331): which receipts are picked on the Receipts page. Not in the URL. It belongs to one result: a
 * different tab, filter or sort (the `key`) starts it over, so what is selected is what is matched. Selecting every
 * receipt that matches the date filters (`allMatching`) never lists their ids: the zip is asked for by the filter.
 * Pure reducer; the hook only holds it.
 */
export interface SelectionState {
  /** The result this selection belongs to (tab, filters, sort). */
  key: string;
  /** Touch: the Select button entered selection with nothing picked yet. */
  mode: boolean;
  /** Picked receipts, in the order they were picked. */
  ids: readonly string[];
  /** Every receipt matching the date filters, whatever has loaded. */
  allMatching: boolean;
  /** The last receipt picked or unpicked: where a Shift-range starts. */
  anchor: string | null;
}

export type SelectionAction =
  | { type: 'enter' }
  | { type: 'toggle'; id: string }
  | { type: 'range'; id: string; ordered: readonly string[] }
  | { type: 'selectLoaded'; ids: readonly string[] }
  | { type: 'selectAllMatching' }
  | { type: 'drop'; ids: readonly string[] }
  | { type: 'restore'; ids: readonly string[]; allMatching: boolean }
  | { type: 'clear' };

export const emptySelection = (key: string): SelectionState => ({ key, mode: false, ids: [], allMatching: false, anchor: null });

/** The receipts between two in an ordered list, both ends included, whichever comes first. */
export function between(ordered: readonly string[], from: string, to: string): string[] {
  const a = ordered.indexOf(from);
  const b = ordered.indexOf(to);
  if (a < 0 || b < 0) return [to];
  return ordered.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/**
 * `loaded` is what the page shows now: unpicking one receipt while "all matching" is on falls back to the loaded rows
 * minus that one (the bar says how many), since "all but one" can't be sent as a filter.
 */
export function selectionReducer(state: SelectionState, action: SelectionAction, loaded: readonly string[] = []): SelectionState {
  switch (action.type) {
    case 'enter':
      return { ...state, mode: true };
    case 'toggle': {
      if (state.allMatching) return { ...state, allMatching: false, ids: loaded.filter((id) => id !== action.id), anchor: action.id };
      const has = state.ids.includes(action.id);
      return { ...state, ids: has ? state.ids.filter((id) => id !== action.id) : [...state.ids, action.id], anchor: action.id };
    }
    case 'range': {
      const base = state.allMatching ? loaded : state.ids;
      const picked = between(action.ordered, state.anchor ?? action.id, action.id);
      return { ...state, allMatching: false, ids: [...base, ...picked.filter((id) => !base.includes(id))], anchor: action.id };
    }
    case 'selectLoaded':
      return { ...state, allMatching: false, ids: [...action.ids], anchor: action.ids.at(-1) ?? null };
    case 'selectAllMatching':
      return { ...state, allMatching: true, ids: [] };
    case 'drop': {
      const gone = new Set(action.ids);
      return { ...state, ids: state.ids.filter((id) => !gone.has(id)) };
    }
    case 'restore':
      return { ...state, mode: true, allMatching: action.allMatching, ids: action.allMatching ? [] : [...action.ids], anchor: null };
    case 'clear':
      return emptySelection(state.key);
  }
}

export interface ReceiptSelection {
  state: SelectionState;
  /** Selecting at all: touch's Select, or anything picked. */
  active: boolean;
  isSelected: (id: string) => boolean;
  enter: () => void;
  toggle: (id: string) => void;
  range: (id: string, ordered: readonly string[]) => void;
  selectLoaded: (ids: readonly string[]) => void;
  selectAllMatching: () => void;
  drop: (ids: readonly string[]) => void;
  /** MUT-1343: the selection a refused zip download took the page away from. */
  restore: (ids: readonly string[], allMatching: boolean) => void;
  clear: () => void;
}

/**
 * The selection of one result. A change of `key` reads as an empty selection at once (nothing is reset in an effect), and
 * the first action after it starts from that empty one. `loaded` lets a fallback from "all matching" know what is on screen.
 */
export function useReceiptSelection(key: string, loaded: readonly string[]): ReceiptSelection {
  const [stored, dispatch] = useReducer(
    (state: SelectionState, action: SelectionAction & { key: string; loaded: readonly string[] }) => selectionReducer(state.key === action.key ? state : emptySelection(action.key), action, action.loaded),
    key,
    emptySelection,
  );
  const state = stored.key === key ? stored : emptySelection(key);
  return useMemo(() => {
    const send = (action: SelectionAction) => dispatch({ ...action, key, loaded });
    return {
      state,
      active: state.mode || state.allMatching || state.ids.length > 0,
      isSelected: (id) => state.allMatching || state.ids.includes(id),
      enter: () => send({ type: 'enter' }),
      toggle: (id) => send({ type: 'toggle', id }),
      range: (id, ordered) => send({ type: 'range', id, ordered }),
      selectLoaded: (ids) => send({ type: 'selectLoaded', ids }),
      selectAllMatching: () => send({ type: 'selectAllMatching' }),
      drop: (ids) => send({ type: 'drop', ids }),
      restore: (ids, allMatching) => send({ type: 'restore', ids, allMatching }),
      clear: () => send({ type: 'clear' }),
    };
  }, [state, key, loaded]);
}

/**
 * MUT-1343: a refused zip download (the stream answers with the page and `#download-error=`) reloads the Receipts page.
 * The selection is kept in sessionStorage as the ticket is posted and handed back once on that page, so the person can
 * drop a few receipts and try again. It belongs to one result (`key`: tab, filters, sort) and is stale after ten
 * minutes. Every storage access is guarded: with no storage the selection is simply lost, as before.
 */
export interface SavedSelection {
  key: string;
  ids: string[];
  allMatching: boolean;
  savedAt: number;
}

const SAVED_TTL_MS = 10 * 60_000;
const savedKey = (profileId: string): string => `mtb3a.receipts.selection.${profileId}`;

export function saveSelectionForRetry(profileId: string, state: Pick<SelectionState, 'key' | 'ids' | 'allMatching'>, now: number = Date.now()): void {
  try {
    const saved: SavedSelection = { key: state.key, ids: [...state.ids], allMatching: state.allMatching, savedAt: now };
    sessionStorage.setItem(savedKey(profileId), JSON.stringify(saved));
  } catch {
    // No storage: a refused download then loses the selection, as it did.
  }
}

export function clearSelectionForRetry(profileId: string): void {
  try {
    sessionStorage.removeItem(savedKey(profileId));
  } catch {
    // Nothing to clear.
  }
}

/** The saved selection when it is this result's and fresh; removed either way, so it is handed back once. */
export function takeSelectionForRetry(profileId: string, key: string, now: number = Date.now()): SavedSelection | null {
  try {
    const raw = sessionStorage.getItem(savedKey(profileId));
    sessionStorage.removeItem(savedKey(profileId));
    if (!raw) return null;
    const saved = JSON.parse(raw) as SavedSelection;
    const valid = saved.key === key && Array.isArray(saved.ids) && typeof saved.allMatching === 'boolean' && now - saved.savedAt < SAVED_TTL_MS;
    return valid ? saved : null;
  } catch {
    return null;
  }
}
