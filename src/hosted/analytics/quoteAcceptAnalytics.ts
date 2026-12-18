import { trackPortal, type QuoteAcceptEvent } from './portalAnalytics';

/**
 * MUT-2214 (contract 2.206.0, epic MUT-2005): the owner's side of a quote's acceptance. `quote_link_created`
 * (`first`: made now, not copied again) and `quote_marked_accepted`. Never the quote, the customer, a name or an amount.
 */
export function trackQuoteAccept(event: QuoteAcceptEvent, properties: { first?: boolean }): void {
  void trackPortal(event, properties);
}
