import { trackPortal, type AccountantMessageEvent } from './portalAnalytics';

/** MUT-982/983/984: counts an accountant-message event (opt-in, anonymous; closed lists and counts only, contract 2.26.0). */
export function trackAccountantMessage(event: AccountantMessageEvent, properties: Record<string, string | boolean> = {}): void {
  void trackPortal(event, properties);
}
