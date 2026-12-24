import { useEffect } from 'react';
import type { QuoteState } from '../pages/quotes/quotesRules';
import { trackPortal } from './portalAnalytics';

/** MUT-2545 (contract 2.273.0): the Quotes page. States and buckets only; never a customer, a number, a note or an amount. */
export function useQuotesViewed(state: QuoteState): void {
  useEffect(() => {
    void trackPortal('quotes_viewed', { state });
  }, [state]);
}

const bucket = (round: number) => (round <= 1 ? 'first' : round === 2 ? 'second' : round === 3 ? 'third' : 'later');
export const trackQuoteDraftSaved = (round: number, again: boolean) => void trackPortal('quote_draft_saved', { round: bucket(round), again });
export const trackQuoteRoundSent = (round: number, fromDraft: boolean) => void trackPortal('quote_round_sent', { round: bucket(round), from_draft: fromDraft });
