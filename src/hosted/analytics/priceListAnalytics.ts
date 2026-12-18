import { trackPortal, type PriceListEvent } from './portalAnalytics';

/**
 * MUT-2217 (contract 2.204.0, epic MUT-2005): the price list in the issue drawer and its page. `saved_item_picked`
 * (`from`: suggest, list or recent), `saved_item_created` (`source`: settings, save_line or suggestion), `saved_item_archived`.
 * Never a name or a price.
 */
export function trackPriceList(event: PriceListEvent, properties: Record<string, string> = {}): void {
  void trackPortal(event, properties);
}
