import { useMemo } from 'react';
import { create } from 'zustand';
import type { Waiting, WaitingGroup } from '../../data/waitingQueries';
import { offerOf, openedOf, type Offer, type Opened } from './waitingRules';

/**
 * MUT-2542: the item opened last. In memory only and outside the page, so an item finished on another page still offers
 * the next one when the person comes back. Cleared by the next opening, another filter, or closing the offer.
 */
const useStore = create<{ opened: Opened | null }>(() => ({ opened: null }));

export const noteOpened = (scope: string, group: WaitingGroup, id: string): void => useStore.setState({ opened: openedOf(scope, group, id, Date.now()) });
export const clearOpened = (): void => useStore.setState({ opened: null });

export function useOffer(scope: string, data: Waiting | null | undefined, readAt: number): Offer | null {
  const opened = useStore((s) => s.opened);
  return useMemo(() => offerOf(opened, scope, data, readAt), [opened, scope, data, readAt]);
}
