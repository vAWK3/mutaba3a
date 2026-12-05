import { create } from 'zustand';
import type { Schemas } from '../api/client';
import type { MomentSlot } from './portalMoments';

/**
 * How long Home sits still before an idle moment is asked for (plan §1.6), and how long a moment stays fully on screen
 * before it counts as shown (plan §1.8). An object so a test can shorten them.
 */
export const MOMENT_TIMING = { idleMs: 1500, shownMs: 1000 };

export type NextMoment = NonNullable<Schemas['MomentsNextResponse']['moment']>;

/** The moment the arbiter chose for this tab, with the slot it was asked in. */
export interface ChosenMoment {
  moment: NextMoment;
  slot: MomentSlot;
}

interface MomentState {
  chosen: ChosenMoment | null;
  /** Ids a component reports it is drawing right now ("fully on screen" starts here). */
  onScreen: ReadonlySet<string>;
  /** Ids already shown or suppressed this page load: never chosen again before a reload. */
  spent: ReadonlySet<string>;
  /** The `shown` row went out for the chosen moment. */
  shownPosted: boolean;
  /** A drawer or dialog is open over the page (the engine writes it; in-page moments hide while it is). */
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  choose: (chosen: ChosenMoment) => void;
  clear: () => void;
  setOnScreen: (id: string, on: boolean) => void;
  markShown: () => void;
  spend: (id: string) => void;
  reset: () => void;
}

const EMPTY: ReadonlySet<string> = new Set();

export const useMomentStore = create<MomentState>((set) => ({
  chosen: null,
  onScreen: EMPTY,
  spent: EMPTY,
  shownPosted: false,
  drawerOpen: false,
  setDrawerOpen: (drawerOpen) => set((state) => (state.drawerOpen === drawerOpen ? state : { drawerOpen })),
  choose: (chosen) => set({ chosen, shownPosted: false }),
  clear: () => set({ chosen: null, shownPosted: false }),
  setOnScreen: (id, on) =>
    set((state) => {
      if (state.onScreen.has(id) === on) return state;
      const next = new Set(state.onScreen);
      if (on) next.add(id);
      else next.delete(id);
      return { onScreen: next };
    }),
  markShown: () => set({ shownPosted: true }),
  spend: (id) => set((state) => ({ spent: new Set(state.spent).add(id) })),
  reset: () => set({ chosen: null, onScreen: EMPTY, spent: EMPTY, shownPosted: false, drawerOpen: false }),
}));
