import { trackPortal } from './portalAnalytics';
import type { countBucket } from '../data/booksCheckRules';

/**
 * MUT-1796 (contract 2.178.0, epic MUT-1402): the VAT line's events. `trackPortal` sends only where the person said yes and
 * never signed out (ADR-024). Closed lists only; never an amount, a supplier, a count or a month.
 */
export function trackVatAtRiskShown(facts: { state: 'ok' | 'count_only'; count_bucket: ReturnType<typeof countBucket>; period_kind: 'monthly' | 'bimonthly' }): void {
  void trackPortal('vat_at_risk_shown', facts);
}

/** `line`: the figure was pressed; `books_check`: R17's Open. */
export function trackVatAtRiskOpened(place: 'line' | 'books_check'): void {
  void trackPortal('vat_at_risk_opened', { place });
}

export function trackVatAtRiskAdd(channel: 'upload' | 'scan' | 'email' | 'share_list'): void {
  void trackPortal('vat_at_risk_add', { channel });
}

/** Once the server has confirmed Later. */
export function trackVatAtRiskLater(): void {
  void trackPortal('vat_at_risk_later', {});
}

/** The last expense of the period left the list while the line was on screen. */
export function trackVatAtRiskCleared(): void {
  void trackPortal('vat_at_risk_cleared', {});
}
