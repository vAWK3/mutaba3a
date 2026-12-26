import { trackPortal } from './portalAnalytics';

/** MUT-2546 (contract 2.279.0): the search over every page. Never what was typed, its length, a name, an amount or an id. */
export type SearchScopeKind = 'business' | 'all' | 'clients';
export type SearchResultKind = 'customers' | 'suppliers' | 'quotes' | 'documents' | 'expenses' | 'bills' | 'cheques' | 'projects' | 'matters' | 'clients' | 'page';

const rowsOf = (count: number) => (count === 0 ? 'none' : count <= 5 ? 'few' : 'many');

export const trackSearchOpened = (by: 'button' | 'key', scope: SearchScopeKind) => void trackPortal('portal_search_opened', { by, scope });
/** Once per answer the person paused on. */
export const trackSearchAnswered = (scope: SearchScopeKind, count: number) => void trackPortal('portal_search_answered', { scope, results: rowsOf(count) });
export const trackSearchResultOpened = (kind: SearchResultKind, scope: SearchScopeKind) => void trackPortal('portal_search_result_opened', { kind, scope });
