import { MAX_AMOUNT_MINOR, SUPPORTED_CURRENCIES, currencyExponent } from '../money.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { parseAmountQuery, westernDigits } from '../issuing/list-filter.js';
import type { IssuedDocType } from '../issuing/types.js';
import { asciiDigits, foldText, numberQueryOf } from '../text/search-fold.js';

/**
 * MUT-1837: what an accountant's search over their clients' issued documents looks for, as pure functions both stores
 * apply (the store contract holds the SQL to `documentMatch`). A number and a total match exactly, never as a prefix;
 * a customer's name matches anywhere, folded (text/search-fold.ts).
 */
export const DOCUMENT_SEARCH_MIN_TEXT = 3;
export const DOCUMENT_SEARCH_MIN_DIGITS = 2;
/** The document numbers are 32-bit integers in Postgres. */
const MAX_NUMBER = 2_147_483_647;
/** The types whose shown number is not the plain one (PR-0007, QT-0007, 200-0007). */
const LABELLED_TYPES: readonly IssuedDocType[] = ['PAYMENT_REQUEST', 'QUOTE', 'DELIVERY_NOTE'];
/** Currencies with three decimals; every other has two. */
export const THREE_DECIMAL_CURRENCIES: readonly string[] = SUPPORTED_CURRENCIES.filter((c) => currencyExponent(c) === 3);

export interface DocumentSearch {
  /** The number as stored, of any type. */
  number: number | null;
  /** The number as shown, with the type that shows it so. */
  labels: ReadonlyArray<{ docType: IssuedDocType; number: number }>;
  /** Folded text the customer's name must contain. */
  customer: string | null;
  /** The total in minor units, for a two-decimal and for a three-decimal currency (never compared across the two). */
  totalTwo: bigint | null;
  totalThree: bigint | null;
}

export type DocumentMatched = 'number' | 'total' | 'customer';

export interface SearchedDocument {
  docType: IssuedDocType;
  number: number;
  customerName: string;
  grossMinor: bigint;
  currency: string;
}

function labelsOf(term: string): DocumentSearch['labels'] {
  const shown = asciiDigits(term).toUpperCase();
  const digits = /-(\d{1,10})$/.exec(shown)?.[1];
  if (!digits || Number(digits) > MAX_NUMBER) return [];
  return LABELLED_TYPES.filter((docType) => documentNumberLabel(docType, Number(digits)) === shown).map((docType) => ({ docType, number: Number(digits) }));
}

const inRange = (minor: bigint): bigint | null => (minor <= MAX_AMOUNT_MINOR ? minor : null);

/** The amount for a three-decimal currency: "12.345" is itself, anything else is the two-decimal reading times ten. */
function threeDecimals(term: string, two: bigint | null): bigint | null {
  const plain = /^(\d{1,3}(?:,\d{3})+|\d+)\.(\d{3})$/.exec(westernDigits(term).replace(/\s/g, ''));
  if (plain) return BigInt(plain[1]!.replace(/,/g, '') + plain[2]!);
  return two === null ? null : two * 10n;
}

/** What the typed text can mean; null below the minimum (three letters, two digits), so nothing is read. */
export function parseDocumentSearch(q: string): DocumentSearch | null {
  const term = q.trim();
  const amount = parseAmountQuery(term);
  const three = threeDecimals(term, amount);
  const numeric = numberQueryOf(term) !== null || amount !== null || three !== null;
  const digits = asciiDigits(term).replace(/\D/g, '');
  const text = foldText(term);
  if (numeric ? digits.length < DOCUMENT_SEARCH_MIN_DIGITS : text.length < DOCUMENT_SEARCH_MIN_TEXT) return null;
  const plain = asciiDigits(term).replace(/\s/g, '');
  return {
    number: /^\d+$/.test(plain) && Number(plain) <= MAX_NUMBER ? Number(plain) : null,
    labels: labelsOf(term),
    // "Studio 547": a number of three digits or more is looked for in the names too.
    customer: !numeric || digits.length >= DOCUMENT_SEARCH_MIN_TEXT ? text : null,
    totalTwo: amount === null ? null : inRange(amount),
    totalThree: three === null ? null : inRange(three),
  };
}

/** The issued document as the search reads it: its customer's name is in the snapshot taken at issue. */
export function searchedDocument(d: { docType: IssuedDocType; number: number; customer: Readonly<Record<string, unknown>>; grossMinor: bigint; currency: string }): SearchedDocument {
  return { docType: d.docType, number: d.number, customerName: String(d.customer.name ?? ''), grossMinor: d.grossMinor, currency: d.currency };
}

/** What of the document the search matched, or null. */
export function documentMatch(search: DocumentSearch, d: SearchedDocument): DocumentMatched | null {
  if (search.number === d.number || search.labels.some((l) => l.docType === d.docType && l.number === d.number)) return 'number';
  const total = THREE_DECIMAL_CURRENCIES.includes(d.currency) ? search.totalThree : search.totalTwo;
  if (total !== null && total === d.grossMinor) return 'total';
  return search.customer !== null && foldText(d.customerName).includes(search.customer) ? 'customer' : null;
}
