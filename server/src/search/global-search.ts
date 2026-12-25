import { DOCUMENT_SEARCH_MIN_DIGITS, parseDocumentSearch, THREE_DECIMAL_CURRENCIES, type DocumentSearch } from '../accountants/document-search.js';
import type { IsoDate } from '../dates.js';
import { documentNumberLabel } from '../issuing/labels.js';
import type { IssuedDocType } from '../issuing/types.js';
import { asciiDigits, foldNumber, foldText, numberQueryOf, phoneDigits } from '../text/search-fold.js';

/**
 * MUT-2546 (epic MUT-2445, ADR-765): the portal's one search, as pure functions both stores apply (the store contract
 * holds the SQL to these). A name matches anywhere, folded (text/search-fold.ts). An amount and a document's number
 * match exactly; a cheque's number, a phone and a registration number from their first digits typed.
 */
export const SEARCH_KINDS = ['customers', 'suppliers', 'quotes', 'documents', 'expenses', 'bills', 'cheques', 'projects', 'matters'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export const SEARCH_MAX_QUERY = 80;
/** Fewer letters answer nothing. */
export const SEARCH_MIN_TEXT = 2;
/** Digits typed before they are looked for inside a name or a reference ("Studio 547"). */
const MIN_DIGITS_IN_TEXT = 3;
const MIN_PHONE_DIGITS = 4;
const MIN_ID_DIGITS = 4;
const MIN_CHEQUE_PREFIX = 3;
/** Between a row's fields, so no match runs from one into the next. A typed one is dropped. */
export const FIELD_SEPARATOR = '\u0001';
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000e-\u001f\u007f]/g;
const CURRENCY_SIGNS = /[₪$€£]/g;

export interface SearchTerm {
  /** Folded, for a contains; null for an amount (1,250.50) and for a number too short to look for inside a name. */
  text: string | null;
  /** The document's number (plain or as shown) and the exact amount in minor units, two and three decimals. */
  document: Pick<DocumentSearch, 'number' | 'labels' | 'totalTwo' | 'totalThree'>;
  /** National digits, for a contains in a phone. */
  phone: string | null;
  /** Digits a VAT, company or ID number starts with. */
  idNumber: string | null;
  /** Digits, no leading zeros. `prefix`: enough of them to match a cheque's number by its start. */
  cheque: { digits: string; prefix: boolean } | null;
}

/** What the typed text can mean; null when it is too short to look for anything. */
export function parseSearchTerm(q: string): SearchTerm | null {
  const typed = q.slice(0, SEARCH_MAX_QUERY).replace(CONTROL, '').replace(CURRENCY_SIGNS, '').trim();
  const document = parseDocumentSearch(typed);
  const folded = foldText(typed);
  const digits = numberQueryOf(typed);
  // "1,250.50" and "12" are figures; "Studio 547" is a name.
  const figure = digits !== null || /^[\d.,\s٫٬]+$/.test(asciiDigits(typed));
  const count = asciiDigits(typed).replace(/\D/g, '').length;
  if (figure ? count < DOCUMENT_SEARCH_MIN_DIGITS : folded.length < SEARCH_MIN_TEXT) return null;
  const phone = digits === null ? '' : phoneDigits(typed);
  const cheque = digits === null ? '' : foldNumber(typed);
  return {
    text: !figure || (count >= MIN_DIGITS_IN_TEXT && !/[.,٫٬]/.test(typed)) ? folded : null,
    document: { number: document?.number ?? null, labels: document?.labels ?? [], totalTwo: document?.totalTwo ?? null, totalThree: document?.totalThree ?? null },
    phone: phone.length >= MIN_PHONE_DIGITS ? phone : null,
    idNumber: digits !== null && digits.length >= MIN_ID_DIGITS ? digits : null,
    cheque: cheque ? { digits: cheque, prefix: cheque.length >= MIN_CHEQUE_PREFIX } : null,
  };
}

export function textFound(term: SearchTerm, fields: ReadonlyArray<string | null | undefined>): boolean {
  return term.text !== null && foldText(fields.map((f) => f ?? '').join(FIELD_SEPARATOR)).includes(term.text);
}
export const phoneFound = (term: SearchTerm, phone: string | null | undefined): boolean => term.phone !== null && !!phone && phoneDigits(phone).includes(term.phone);
export const idNumberFound = (term: SearchTerm, value: string | null | undefined): boolean => term.idNumber !== null && !!value && value.replace(/[^0-9]/g, '').startsWith(term.idNumber);
export function amountFound(term: SearchTerm, minor: bigint, currency: string): boolean {
  return (THREE_DECIMAL_CURRENCIES.includes(currency) ? term.document.totalThree : term.document.totalTwo) === minor;
}
export function chequeNumberFound(term: SearchTerm, number: string): boolean {
  if (!term.cheque) return false;
  const stored = foldNumber(number);
  return term.cheque.prefix ? stored.startsWith(term.cheque.digits) : stored === term.cheque.digits;
}
export function documentNumberFound(term: SearchTerm, docType: IssuedDocType, number: number): boolean {
  return term.document.number === number || term.document.labels.some((l) => l.docType === docType && l.number === number);
}

/**
 * One profile a search reads, and what of it. Built on the server from the person's own access on every request
 * (search/access.ts), never from the request; the store guard narrows `search.expenses` and `search.suppliers` again.
 */
export interface SearchScope {
  organizationId: string;
  /** Only the expenses this person recorded (a submitter). */
  createdByUserId?: string;
  /** Only what stands on a receipt: an accountant's expenses, and the suppliers of those or of an open bill. */
  withReceipt?: boolean;
}

/** One match. Every kind has the same shape; what a kind does not have is null. */
export interface SearchHit {
  organizationId: string;
  id: string;
  /** Whose: the customer, the supplier, the project; an expense's or a bill's supplier, else its title. */
  name: string | null;
  /** What: an expense's or a bill's title, a quote's first line, a project's customer. */
  detail: string | null;
  /** As stored: the document's, the cheque's, the bill's reference. */
  number: string | null;
  amountMinor: bigint | null;
  currency: string | null;
  /** The record's own day: the document's, the expense's; a bill's due date, a cheque's. */
  on: IsoDate | null;
  docType?: IssuedDocType;
  round?: number;
  direction?: 'RECEIVED' | 'ISSUED';
}

export type SearchBalance = { organizationId: string; id: string; currency: string; minor: bigint };

/** 0 the name itself, 1 it starts so, 2 it is inside or something else matched. */
export function nameRank(term: SearchTerm, name: string): 0 | 1 | 2 {
  const folded = foldText(name);
  if (term.text === null) return 2;
  return folded === term.text ? 0 : folded.startsWith(term.text) ? 1 : 2;
}

const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** People and projects: the closest name first, then by name as written, then id. */
export function compareNamed(term: SearchTerm): (a: SearchHit, b: SearchHit) => number {
  return (a, b) => nameRank(term, a.name ?? '') - nameRank(term, b.name ?? '') || byCode(a.name ?? '', b.name ?? '') || byCode(a.id, b.id);
}

/** Records: the newest first, then id. */
export const compareDated = (a: SearchHit, b: SearchHit): number => byCode(b.on ?? '', a.on ?? '') || byCode(b.id, a.id);

/** A document's or a quote's number as people see it. */
export const shownNumber = (hit: Pick<SearchHit, 'docType' | 'number'>): string | null => (hit.docType && hit.number !== null ? documentNumberLabel(hit.docType, Number(hit.number)) : hit.number);

export interface SearchRepository {
  customers(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  suppliers(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  /** Not Malafat's matters. */
  projects(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  /** MUT-2612: Malafat's matters, their own group. */
  matters(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  /** One per negotiation: its latest round, found by any round's number. */
  quotes(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  /** Quotes not sent yet: asked only for a person who may issue. `on` is null. Last saved first. */
  quoteDrafts(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  /** Every issued document that is not a quote. */
  documents(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  expenses(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  bills(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  cheques(scopes: readonly SearchScope[], term: SearchTerm, limit: number): Promise<SearchHit[]>;
  /** What these customers still owe on `asOf` (the profile's today), per currency; only what is more than zero. */
  owedBy(customers: ReadonlyArray<{ organizationId: string; id: string; asOf: IsoDate }>): Promise<SearchBalance[]>;
  /** What is left on these suppliers' open bills, per currency. */
  toPayTo(suppliers: ReadonlyArray<{ organizationId: string; id: string }>): Promise<SearchBalance[]>;
}
