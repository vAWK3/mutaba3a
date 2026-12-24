import { asciiDigits, foldText, numberQueryOf } from '../../../lib/text/searchFold';

/**
 * MUT-1838: the desk's document results. The minimums are the server's (accountants/document-search.ts
 * `parseDocumentSearch`, which the portal may not import): 2 digits for a number or an amount, 3 characters of text.
 */
export const MIN_TEXT = 3;
export const MIN_DIGITS = 2;
/** `q` of GET /v1/clients/documents. */
export const MAX_QUERY = 80;
export const DOCUMENT_RESULTS = 8;
/** The dropdown's clients; at phone width the groups sit in the page and every match shows. */
export const DROPDOWN_CLIENTS = 3;

export function documentSearchReady(query: string): boolean {
  const term = query.trim();
  const ascii = asciiDigits(term);
  const numeric = numberQueryOf(term) !== null || /^[\d\s.,\u066b\u066c]+$/.test(ascii);
  return numeric ? ascii.replace(/\D/g, '').length >= MIN_DIGITS : foldText(term).length >= MIN_TEXT;
}

export function isOverdue(document: { state?: string | null; dueDate?: string | null }, today: string): boolean {
  return (document.state === 'OPEN' || document.state === 'PARTLY_PAID') && !!document.dueDate && document.dueDate < today;
}

/** `desk_search_result_opened.matched_field` for a document. */
export const documentMatchedField = (matched: 'number' | 'total' | 'customer') => (matched === 'number' ? 'document_number' : matched);

/** What the desk's search box holds, kept in memory for Back (never in the address: it can be a customer's name). */
let remembered: { userId: string; query: string } | null = null;
export const rememberedDeskQuery = (userId: string) => (remembered?.userId === userId ? remembered.query : '');
export const rememberDeskQuery = (userId: string, query: string) => {
  remembered = { userId, query };
};
