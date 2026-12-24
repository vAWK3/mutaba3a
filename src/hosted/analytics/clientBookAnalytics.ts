import { trackPortal } from './portalAnalytics';

/** MUT-2543 (contract 2.269.0): the accountant's round. Never the client, the period or an amount. */
export const trackPeriodReviewed = (place: 'book' | 'desk', decision: 'confirmed' | 'asked', next: boolean) => void trackPortal('client_period_reviewed', { place, decision, next });
export type BookPanel = 'message' | 'details' | 'contact' | 'period';
export const trackBookPanelOpened = (panel: BookPanel) => void trackPortal('client_book_panel_opened', { panel });
