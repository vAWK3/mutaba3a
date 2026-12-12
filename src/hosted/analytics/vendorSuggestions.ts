import { isLocalMode } from '../session/mode';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-1031 (contract 2.115.0, epic MUT-1027, ADR-525): vendor suggestions in the Record expense drawer. Counts and closed
 * lists only; never a vendor name, an amount or a category name. Never signed out (ADR-024): the local app shows the same
 * suggestions and sends nothing.
 */
export type SuggestionMode = 'ranked' | 'recent';
export type PayeeSource = 'suggestion' | 'picked' | 'typed' | 'none';

const PLACE = 'expense_drawer';

/** The contract's `mode`: `ranking: context` is ranked, anything else the plain recent list. */
export function modeOfRanking(ranking: string | undefined): SuggestionMode {
  return ranking === 'context' ? 'ranked' : 'recent';
}

export function trackSuggestionShown(count: number, mode: SuggestionMode): void {
  if (isLocalMode()) return;
  void trackPortal('suggestion_shown', { place: PLACE, count, mode });
}

export function trackSuggestionAccepted(rank: number, field: 'vendor' | 'category'): void {
  if (isLocalMode()) return;
  void trackPortal('suggestion_accepted', { place: PLACE, rank, field });
}

/** Where a saved expense's vendor came from, for `expense_recorded.payee_source`. */
export function payeeSourceOf(vendor: string, origin: { source: 'suggestion' | 'picked'; name: string } | null): PayeeSource {
  const typed = vendor.trim();
  if (!typed) return 'none';
  return origin && origin.name === typed ? origin.source : 'typed';
}
