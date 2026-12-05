import { createContext, useContext, useEffect } from 'react';
import { useMomentStore, type ChosenMoment, type NextMoment } from './momentStore';
import { portalMomentOf } from './portalMoments';

/**
 * MUT-1226 (ADR-443): what a moved ask asks the arbiter: may I draw now? Kept apart from the engine so the asks import
 * only this (no cycle through the queries the engine reads).
 */

export const MomentsOnContext = createContext(false);

/** Whether the arbiter drives the portal's asks (the signed-in person's `features.moments`). */
export function useMomentsOn(): boolean {
  return useContext(MomentsOnContext);
}

/**
 * Whether the moment `id` may be drawn now. True with the arbiter off (the ask's own rules alone); with it on, only for
 * the chosen moment, and an open drawer hides an in-page card (a moment that is itself a drawer or sheet stays).
 */
export function useMomentGate(id: string): boolean {
  const on = useMomentsOn();
  const chosen = useMomentStore((state) => state.chosen?.moment.id ?? null);
  const drawerOpen = useMomentStore((state) => state.drawerOpen);
  if (!on) return true;
  if (chosen !== id) return false;
  return portalMomentOf(id)?.overlayOk === true || !drawerOpen;
}

/** The chosen moment, when it is `id` (its payload: the guide a tip opens). Null with the arbiter off or another chosen. */
export function useChosenMoment(id: string | ((candidate: NextMoment) => boolean)): NextMoment | null {
  const chosen = useMomentStore((state) => state.chosen?.moment ?? null);
  if (!chosen) return null;
  return (typeof id === 'string' ? chosen.id === id : id(chosen)) ? chosen : null;
}

/** The slot the chosen moment was asked in (`after_save` draws the card over the page, `idle` the Home notice), or null. */
export function useChosenSlot(): ChosenMoment['slot'] | null {
  return useMomentStore((state) => state.chosen?.slot ?? null);
}

/** A component says it is drawing the moment `id` now: "fully on screen" starts counting. */
export function useMomentRendered(id: string, rendered = true): void {
  const setOnScreen = useMomentStore((state) => state.setOnScreen);
  const on = useMomentsOn();
  useEffect(() => {
    if (!on || !rendered) return;
    setOnScreen(id, true);
    return () => setOnScreen(id, false);
  }, [on, rendered, id, setOnScreen]);
}

