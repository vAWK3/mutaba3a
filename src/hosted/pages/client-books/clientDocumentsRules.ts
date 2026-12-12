import type { ExternalInvoice, IssuedDocumentListItem, ReceiptListItem } from '../../api/client';
import type { KindFilter } from './clientBooksRules';

/**
 * MUT-1451: the client book's documents gallery, pure so each rule is a unit test. A client's documents are read
 * from three places that have no common list (the receipts library, the issued documents, the invoices issued
 * elsewhere); the portal merges them by document date, newest first. The receipts are paged by the server; the
 * issued documents and the invoices issued elsewhere are read whole (a period is at most a year).
 */

/** Documents a gallery page adds; the server's own receipt page is the same size. */
export const DOCUMENTS_PAGE = 48;

export type DocumentKind = 'receipt' | 'issued' | 'external';
/** The gallery's All / Income / Expenses control: the table's `kind` filter, or all. */
export type DocumentSide = 'all' | 'income' | 'expenses';

interface DocumentBase {
  /** `kind:id`: the URL's `doc` value and the React key. */
  key: string;
  /** The document's date (`YYYY-MM-DD`): a receipt's invoice date, else its upload day; an issued document's date. */
  date: string;
}

export type ClientDocument =
  | (DocumentBase & { kind: 'receipt'; item: ReceiptListItem })
  | (DocumentBase & { kind: 'issued'; item: IssuedDocumentListItem })
  | (DocumentBase & { kind: 'external'; item: ExternalInvoice });

export const documentKey = (kind: DocumentKind, id: string) => `${kind}:${id}`;

const DOC_KEY = /^(receipt|issued|external):[0-9a-f-]{36}$/i;

/** A `doc` search value, or undefined when it is not one. */
export function parseDocumentKey(value: unknown): string | undefined {
  return typeof value === 'string' && DOC_KEY.test(value) ? value : undefined;
}

export const receiptDocument = (item: ReceiptListItem): ClientDocument => ({ kind: 'receipt', key: documentKey('receipt', item.id), date: item.invoiceOn ?? item.receivedOn, item });
export const issuedDocument = (item: IssuedDocumentListItem): ClientDocument => ({ kind: 'issued', key: documentKey('issued', item.id), date: item.documentDate, item });
export const externalDocument = (item: ExternalInvoice): ClientDocument => ({ kind: 'external', key: documentKey('external', item.id), date: item.documentDate, item });

/** Income is issued documents and invoices issued elsewhere; expenses are receipts. */
export const isIncomeDocument = (doc: ClientDocument) => doc.kind !== 'receipt';

export function sideOf(kind: KindFilter | undefined): DocumentSide {
  return kind === 'income' ? 'income' : kind === 'expense' ? 'expenses' : 'all';
}

export function kindOfSide(side: DocumentSide): KindFilter | undefined {
  return side === 'income' ? 'income' : side === 'expenses' ? 'expense' : undefined;
}

/** One place the documents come from, as far as it has been read. Items are newest first. */
export interface DocumentSource {
  items: readonly ClientDocument[];
  /** Nothing more to read from it. */
  exhausted: boolean;
}

const newestFirst = (a: ClientDocument, b: ClientDocument) => (a.date === b.date ? (a.key < b.key ? 1 : -1) : a.date < b.date ? 1 : -1);

/**
 * The sources merged newest first. `safe` is how many of the first merged documents can no longer be preceded by one
 * the sources have not read yet: those dated after the newest unread boundary (a source's last read date bounds
 * everything it still holds). A source not exhausted and not yet read at all makes nothing safe.
 */
export function mergeDocumentsByDate(sources: readonly DocumentSource[]): { items: ClientDocument[]; safe: number } {
  const items = sources.flatMap((source) => source.items).sort(newestFirst);
  let boundary: string | null = null;
  for (const source of sources) {
    if (source.exhausted) continue;
    const last = source.items.at(-1)?.date;
    if (last === undefined) return { items, safe: 0 };
    if (boundary === null || last > boundary) boundary = last;
  }
  if (boundary === null) return { items, safe: items.length };
  const edge = boundary;
  return { items, safe: items.filter((doc) => doc.date > edge).length };
}

/** The index of the source to read next: the unexhausted one whose last read date is newest (unread first); -1 when none. */
export function nextSourceToRead(sources: readonly DocumentSource[]): number {
  let best = -1;
  let bestDate = '';
  sources.forEach((source, index) => {
    if (source.exhausted) return;
    const last = source.items.at(-1)?.date ?? '9999-99-99';
    if (best === -1 || last > bestDate) {
      best = index;
      bestDate = last;
    }
  });
  return best;
}

/** The documents the side keeps. */
export function onSide(items: readonly ClientDocument[], side: DocumentSide): ClientDocument[] {
  return side === 'all' ? [...items] : items.filter((doc) => isIncomeDocument(doc) === (side === 'income'));
}

/** The previewable types: a PDF or an image the browser draws. */
export function isPreviewable(mimeType: string | null | undefined): boolean {
  return mimeType === 'application/pdf' || mimeType === 'image/jpeg' || mimeType === 'image/png' || mimeType === 'image/webp' || mimeType === 'image/gif';
}

/** The next index when stepping `delta` from `index`, or null at the ends (no wrap). */
export function stepIndex(index: number, delta: -1 | 1, length: number): number | null {
  const next = index + delta;
  return next < 0 || next >= length ? null : next;
}

/** What an arrow key does while reading: ← goes to the earlier document on the start side. In RTL, ← is Next. */
export function arrowDelta(key: string, rtl: boolean): -1 | 1 | null {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  const toward = key === 'ArrowRight' ? 1 : -1;
  return rtl ? ((-toward) as -1 | 1) : (toward as -1 | 1);
}
