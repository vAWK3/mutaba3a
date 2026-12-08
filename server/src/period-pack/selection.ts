import { isDownloadable } from '../attachments/rules.js';
import { ApiError } from '../errors.js';
import { validationError } from '../agreements/compose.js';
import { formatMoney, type Currency } from '../money.js';
import type { LedgerStore, ReceiptLibraryFilter, ReceiptLibraryItem } from '../repositories/ports.js';
import { RECEIPT_SOURCE_LABELS, RECEIPT_STATUS_LABELS, SELECTION_INDEX_COLUMNS, headersOf, type Lang } from './columns.js';
import type { CsvCell } from './csv.js';
import { receiptExtension } from './rows.js';
import { SELECTION_MAX_FILES, type SelectionFilterClaim } from './ticket.js';

/**
 * MUT-1336 (ADR-248 addendum): the receipts library's selection zip, picked by id or by "all matching" the library's
 * filter. This file is the selection's rules: which rows, the caps, the zip paths, the file name and the index line.
 * The streaming writer and the ticket are the period download's own (receipts-zip.ts, ticket.ts).
 */
export interface SelectionRequest {
  ids?: readonly string[] | undefined;
  filter?: SelectionFilterClaim | undefined;
}

/** `scope.uploadedByUserId`: a firm SUBMITTER zips only the receipts they uploaded (MUT-305, O7). */
export interface SelectionScope {
  uploadedByUserId?: string | undefined;
}

export interface SelectionCaps {
  maxFiles: number;
  maxBytes: number;
}

export interface SelectionPlan {
  /** Downloadable receipts in zip order. */
  files: ReceiptLibraryItem[];
  /** Matching receipts that can't go in: not scanned clean (or not uploaded). */
  skipped: number;
  bytes: number;
}

/** The receipts the selection names, at most one over the file cap (so the cap is seen), and how many match in all. */
export async function selectionRows(store: LedgerStore, organizationId: string, request: SelectionRequest, scope: SelectionScope = {}): Promise<{ rows: ReceiptLibraryItem[]; matching: number }> {
  // The claim's filter was parsed from JSON, so no key holds `undefined` (exactOptionalPropertyTypes).
  const filter = { ...(request.filter ?? {}), ...(request.ids ? { ids: request.ids } : {}), ...(scope.uploadedByUserId ? { uploadedByUserId: scope.uploadedByUserId } : {}) } as ReceiptLibraryFilter;
  const page = await store.expenseReceipts.list(organizationId, filter, { limit: SELECTION_MAX_FILES + 1, cursor: null });
  return { rows: page.items, matching: page.matchingCount ?? page.items.length };
}

const when = (row: ReceiptLibraryItem): string => row.invoiceOn ?? row.receivedOn;

/** Zip order: by the date the path leads with, then upload order, so the folder sorts as it reads. */
export function inZipOrder(rows: readonly ReceiptLibraryItem[]): ReceiptLibraryItem[] {
  return [...rows].sort((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)));
}

/**
 * Which of the rows go in, and whether the selection is within the caps. Caps first, before any file is read: over them
 * is 422 SELECTION_TOO_LARGE with `{ count, bytes, maxCount, maxBytes }`; none that can go in is 422 NOTHING_TO_DOWNLOAD.
 */
export function planSelection(rows: readonly ReceiptLibraryItem[], matching: number, scanning: boolean, caps: SelectionCaps): SelectionPlan {
  const downloadable = rows.filter((r) => isDownloadable(r, scanning));
  const bytes = downloadable.reduce((sum, r) => sum + r.sizeBytes, 0);
  const count = Math.max(matching, downloadable.length);
  if (count > caps.maxFiles || bytes > caps.maxBytes) {
    throw validationError('SELECTION_TOO_LARGE', 'This selection is too large for one download; pick fewer receipts', { count, bytes, maxCount: caps.maxFiles, maxBytes: caps.maxBytes });
  }
  if (downloadable.length === 0) throw validationError('NOTHING_TO_DOWNLOAD', 'None of these receipts can be downloaded yet');
  return { files: inZipOrder(downloadable), skipped: rows.length - downloadable.length, bytes };
}

/** An id the profile doesn't have (or a deleted receipt, or one for a submitter that isn't theirs): the same 404. */
export function receiptNotFound(): ApiError {
  return new ApiError('NOT_FOUND', 'No such receipt', { reason: 'RECEIPT_NOT_FOUND' });
}

/** Letters, digits and marks of any script (Arabic, Hebrew), the rest folded to dashes; at most 60 characters. */
export function slugOf(text: string): string {
  const slug = text
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return Array.from(slug).slice(0, 60).join('').replace(/-+$/, '');
}

const stemOf = (filename: string): string => filename.replace(/\.[^./\\]*$/, '');

/** The receipt's vendor: the filed expense's, else the one read; null when none. */
export function vendorOf(row: ReceiptLibraryItem): string | null {
  return row.expense?.vendor ?? row.suggested?.vendorName?.value ?? null;
}

/** `receipts/<invoice or upload date>-<vendor or file name>-<n>.<ext>`; n counts the receipts that share the name part. */
export function selectionPaths(rows: readonly ReceiptLibraryItem[]): Map<string, string> {
  const seen = new Map<string, number>();
  const paths = new Map<string, string>();
  for (const row of rows) {
    const base = `${when(row)}-${slugOf(vendorOf(row) ?? stemOf(row.filename)) || 'receipt'}`;
    const key = base.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    paths.set(row.id, `receipts/${base}-${n}.${receiptExtension(row.mimeType)}`);
  }
  return paths;
}

/** The profile-day the zip was made, or the one range the filter holds (invoice or upload, both ends). */
export function selectionFilename(filter: SelectionFilterClaim | undefined, today: string, count: number): string {
  const invoice = filter?.invoiceFrom && filter.invoiceTo ? ([filter.invoiceFrom, filter.invoiceTo] as const) : null;
  const upload = filter?.from && filter.to ? ([filter.from, filter.to] as const) : null;
  const single = invoice && !upload && !filter?.invoiceNone ? invoice : upload && !invoice ? upload : null;
  return single ? `mtb3a-receipts-${single[0]}_${single[1]}.zip` : `mtb3a-receipts-${today}-${count}.zip`;
}

/** One index.csv line, minus the file status the writer fills in last. */
export function selectionIndexCells(row: ReceiptLibraryItem, path: string, lang: Lang): (status: 'ok' | 'missing') => CsvCell[] {
  const money = row.expense
    ? { amount: formatMoney({ minor: row.expense.amountMinor, currency: row.expense.currency as Currency }), currency: row.expense.currency }
    : row.suggested?.totalMinor?.value && row.suggested.currency?.value
      ? { amount: formatMoney({ minor: BigInt(row.suggested.totalMinor.value), currency: row.suggested.currency.value as Currency }), currency: row.suggested.currency.value }
      : { amount: '', currency: '' };
  return (status) => [
    { raw: row.invoiceOn ?? '' },
    { raw: row.receivedOn },
    { text: vendorOf(row) ?? '' },
    { raw: money.amount },
    { raw: money.currency },
    { text: RECEIPT_STATUS_LABELS[row.filingStatus][lang] },
    { text: RECEIPT_SOURCE_LABELS[row.source === 'EMAIL' ? 'EMAIL' : 'UPLOAD'][lang] },
    { text: row.filename },
    { text: path },
    { raw: status },
  ];
}

export const selectionIndexHeaders = (lang: Lang): string[] => headersOf(SELECTION_INDEX_COLUMNS, lang);
