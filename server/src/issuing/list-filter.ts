import { documentNumberLabel } from './labels.js';
import type { IssuedDocType } from './types.js';

/**
 * MUT-1635: the documents list's search and sort, over MUT-1641's status model. Pure, so the memory store (and the
 * signed-out portal) and the Postgres queries apply the same rules; the store parity test holds them together.
 */
export const ISSUED_SORTS = ['date_desc', 'date_asc', 'amount_desc', 'amount_asc'] as const;
export type IssuedSort = (typeof ISSUED_SORTS)[number];
export const DEFAULT_ISSUED_SORT: IssuedSort = 'date_desc';

/** What a search reads of one document. `outstandingMinor` comes from the state (null where there is none). */
export interface SearchableDocument {
  customerName: string;
  docType: IssuedDocType;
  number: number;
  grossMinor: bigint;
  outstandingMinor: bigint | null;
  /** MUT-2056: the customer's order number, searched like the customer's name. */
  customerOrderRef?: string | null;
}

/** A search term split into the three things it can match. */
export interface ParsedSearch {
  /** The customer's name, normalised for a case-insensitive contains. */
  text: string;
  /** The term as typed, upper-cased, for the document number (7 or PR-0007). */
  numberTerm: string;
  /** Amounts in minor units the term can mean; empty when it is not an amount. */
  amountsMinor: bigint[];
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EXTENDED_INDIC = '۰۱۲۳۴۵۶۷۸۹';

/** Arabic-Indic and Persian digits to Western; the Arabic thousands and decimal marks to , and . */
export function westernDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(EXTENDED_INDIC.indexOf(d)))
    .replace(/٬/g, ',')
    .replace(/٫/g, '.');
}

/**
 * An amount as a person types it, to minor units (two decimals): "1250", "1,250", "1250.5", "1,250.00", "١٢٥٠".
 * A mark is a thousands separator only between groups of exactly three digits ("4,680", "1,250,000"); the other mark
 * (or the same one, when it is not followed by three digits) is the decimal mark with one to three digits, the third
 * only a zero ("750.000"). Null when it is not an amount.
 */
export function parseAmountQuery(input: string): bigint | null {
  const s = westernDigits(input.trim()).replace(/[\s\u00a0]/g, '');
  const forms: Array<[RegExp, boolean]> = [
    [/^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,3}))?$/, true],
    [/^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,3}))?$/, true],
  ];
  for (const [form] of forms) {
    const m = form.exec(s);
    if (!m) continue;
    const frac = m[2] ?? '';
    if (frac.length === 3 && frac[2] !== '0') continue;
    return BigInt(m[1]!.replace(/[,.]/g, '')) * 100n + BigInt((frac + '00').slice(0, 2));
  }
  return null;
}

export function parseSearch(q: string | undefined): ParsedSearch | null {
  const term = q?.trim();
  if (!term) return null;
  const amount = parseAmountQuery(term);
  return { text: normaliseText(term), numberTerm: westernDigits(term).toUpperCase(), amountsMinor: amount === null ? [] : [amount] };
}

export function normaliseText(s: string): string {
  return s.normalize('NFKC').toLocaleLowerCase();
}

/** The number matches as stored ("7") or as shown (PR-0007). */
export function numberMatches(docType: IssuedDocType, number: number, numberTerm: string): boolean {
  return numberTerm === String(number) || numberTerm === documentNumberLabel(docType, number);
}

export function matchesSearch(search: ParsedSearch | null, d: SearchableDocument): boolean {
  if (!search) return true;
  if (normaliseText(d.customerName).includes(search.text)) return true;
  if (d.customerOrderRef && normaliseText(d.customerOrderRef).includes(search.text)) return true;
  if (numberMatches(d.docType, d.number, search.numberTerm)) return true;
  return search.amountsMinor.some((a) => a === d.grossMinor || a === d.outstandingMinor);
}

/** The sort's keyset for one document: what the next page continues after. */
export interface SortableDocument {
  documentDate: string;
  issuedAt: Date;
  id: string;
  currency: string;
  grossMinor: bigint;
}

export const isAmountSort = (sort: IssuedSort) => sort === 'amount_desc' || sort === 'amount_asc';

/** Date sort: document date, then issue time, then id. Amount sort: currency, then gross, then id (never across currencies, ADR-004). */
export function compareIssued(sort: IssuedSort, a: SortableDocument, b: SortableDocument): number {
  const dir = sort.endsWith('_desc') ? -1 : 1;
  const idOrder = a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  if (isAmountSort(sort)) {
    if (a.currency !== b.currency) return a.currency < b.currency ? -1 : 1;
    return a.grossMinor !== b.grossMinor ? (a.grossMinor < b.grossMinor ? -dir : dir) : dir * idOrder;
  }
  if (a.documentDate !== b.documentDate) return a.documentDate < b.documentDate ? -dir : dir;
  const dt = a.issuedAt.getTime() - b.issuedAt.getTime();
  return dt !== 0 ? dir * Math.sign(dt) : dir * idOrder;
}

/** The cursor's `key` for a row: the document date, or `currency|gross`. */
export function cursorKeyOf(sort: IssuedSort, d: SortableDocument): string {
  return isAmountSort(sort) ? `${d.currency}|${d.grossMinor}` : d.documentDate;
}

/** The row a cursor stands for, as a SortableDocument to compare against. */
export function cursorRow(sort: IssuedSort, cursor: { createdAt: Date; id: string; key?: string }): SortableDocument | null {
  if (cursor.key === undefined) return null;
  if (isAmountSort(sort)) {
    const [currency, gross] = cursor.key.split('|');
    if (!currency || !gross || !/^-?\d+$/.test(gross)) return null;
    return { documentDate: '', issuedAt: cursor.createdAt, id: cursor.id, currency, grossMinor: BigInt(gross) };
  }
  return { documentDate: cursor.key, issuedAt: cursor.createdAt, id: cursor.id, currency: '', grossMinor: 0n };
}
