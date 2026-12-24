import type { WaitingSource } from '../data/waitingQueries';
import type { AnyFilterKey } from '../pages/waiting/waitingRules';
import { trackPortal } from './portalAnalytics';

/** MUT-2542 (contract 2.267.0): Waiting for you, on a profile or across the accountant's clients. Kinds and counts only; never a name, an amount or an id. */
export type WaitingPlace = 'profile' | 'desk';
export const trackWaitingOpened = (place: WaitingPlace, filter: AnyFilterKey | 'all', count: number) => void trackPortal('waiting_opened', { place, filter, count });
export const trackWaitingItemOpened = (place: WaitingPlace, source: WaitingSource) => void trackPortal('waiting_item_opened', { place, source });
export const trackWaitingNext = (place: WaitingPlace, source: WaitingSource) => void trackPortal('waiting_next_taken', { place, source });
