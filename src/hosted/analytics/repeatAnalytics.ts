import { trackPortal, type RepeatEvent } from './portalAnalytics';

/**
 * MUT-2219 (contract 2.203.0, MUT-2008, epic MUT-2005): a repeat schedule was set, changed (the part that changed) or
 * had a date skipped. Never the customer, an amount or a date.
 */
export function trackRepeat(event: RepeatEvent, properties: Record<string, string | number> = {}): void {
  void trackPortal(event, properties);
}
