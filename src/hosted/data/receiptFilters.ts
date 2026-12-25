import type { api, ReceiptListItem } from '../api/client';
import type { ReceiptSort, ReceiptsPageSearch } from './filters';
import { rangeOf, type DateFilter, type VatRhythm } from '../lib/receiptDatePresets';

/**
 * MUT-1334: the Receipts page's URL (`inv`, `added`, `sort`) as GET /v1/receipts' filters (MUT-1335), with presets
 * resolved against today in the profile's zone. An invoice range leaves undated receipts out on the server;
 * `inv=none` lists exactly those.
 */
export type ReceiptListFilters = Pick<NonNullable<Parameters<typeof api.listReceipts>[1]>, 'invoiceFrom' | 'invoiceTo' | 'invoice' | 'uploadedFrom' | 'uploadedTo' | 'sort'>;

/** The file's state in words. One nobody recognised is Unassigned everywhere, not To review (MUT-2547). */
export function receiptStatusKey(item: Pick<ReceiptListItem, 'filingStatus' | 'unassigned'>): string {
  if (item.filingStatus === 'FILED') return 'hosted.receipts.status.filed';
  return item.unassigned ? 'hosted.nav.places.unassigned' : 'hosted.receipts.status.to_review';
}

export function receiptListFilters(search: ReceiptsPageSearch, today: string, vat: VatRhythm): ReceiptListFilters {
  const invoice =
    search.inv === 'none'
      ? null
      : rangeOf(
          {
            ...(search.inv ? { preset: search.inv } : {}),
            ...(search.invFrom ? { from: search.invFrom } : {}),
            ...(search.invTo ? { to: search.invTo } : {}),
          },
          today,
          vat,
        );
  const added = rangeOf(
    {
      ...(search.added ? { preset: search.added } : {}),
      ...(search.addedFrom ? { from: search.addedFrom } : {}),
      ...(search.addedTo ? { to: search.addedTo } : {}),
    },
    today,
    vat,
  );
  return {
    ...(search.inv === 'none' ? { invoice: 'none' as const } : {}),
    ...(invoice?.from ? { invoiceFrom: invoice.from } : {}),
    ...(invoice?.to ? { invoiceTo: invoice.to } : {}),
    ...(added?.from ? { uploadedFrom: added.from } : {}),
    ...(added?.to ? { uploadedTo: added.to } : {}),
    ...(search.sort ? { sort: search.sort } : {}),
  };
}

/** Whether a date filter is on (what "Download these N" and the Clear filters action look at); a sort alone is not one. */
export function hasDateFilter(search: ReceiptsPageSearch): boolean {
  return Boolean(search.inv || search.invFrom || search.invTo || search.added || search.addedFrom || search.addedTo);
}

export const hasAnyFilter = (search: ReceiptsPageSearch): boolean => hasDateFilter(search) || Boolean(search.sort);

/** The `receipts_filtered` properties (contract 2.43.0): which filters are on and the sort, never a date or any value. */
export type ReceiptsFilteredProps = {
  invoice_date: boolean;
  no_invoice_date: boolean;
  added_date: boolean;
  sort: 'none' | ReceiptSort;
};

export function filterProps(search: ReceiptsPageSearch): ReceiptsFilteredProps {
  return {
    invoice_date: search.inv !== 'none' && Boolean(search.inv || search.invFrom || search.invTo),
    no_invoice_date: search.inv === 'none',
    added_date: Boolean(search.added || search.addedFrom || search.addedTo),
    sort: search.sort ?? 'none',
  };
}

/** Whether anything is filtered or sorted (nothing to report otherwise). */
export const anyFilterProps = (props: ReceiptsFilteredProps): boolean => props.invoice_date || props.no_invoice_date || props.added_date || props.sort !== 'none';

const FILTER_KEYS = ['inv', 'invFrom', 'invTo', 'added', 'addedFrom', 'addedTo', 'sort'] as const;
const INVOICE_KEYS = ['inv', 'invFrom', 'invTo'] as const;
const ADDED_KEYS = ['added', 'addedFrom', 'addedTo'] as const;

function without(search: ReceiptsPageSearch, keys: readonly (keyof ReceiptsPageSearch)[]): ReceiptsPageSearch {
  return Object.fromEntries(Object.entries(search).filter(([key]) => !(keys as readonly string[]).includes(key))) as ReceiptsPageSearch;
}

/** The search without any filter (Clear filters keeps the tab, the move drawers and nothing else). */
export const withoutFilters = (search: ReceiptsPageSearch): ReceiptsPageSearch => without(search, FILTER_KEYS);

/** What one date chip holds: a preset or custom range, `none` (No date yet, Invoice date only), or nothing. */
export type DateChoice = DateFilter | 'none' | null;

/** The Invoice date choice as the chip shows it. */
export const invoiceChoice = (s: ReceiptsPageSearch): DateChoice =>
  s.inv === 'none'
    ? 'none'
    : s.inv || s.invFrom || s.invTo
      ? {
          ...(s.inv ? { preset: s.inv } : {}),
          ...(s.invFrom ? { from: s.invFrom } : {}),
          ...(s.invTo ? { to: s.invTo } : {}),
        }
      : null;

export const addedChoice = (s: ReceiptsPageSearch): DateChoice =>
  s.added || s.addedFrom || s.addedTo
    ? {
        ...(s.added ? { preset: s.added } : {}),
        ...(s.addedFrom ? { from: s.addedFrom } : {}),
        ...(s.addedTo ? { to: s.addedTo } : {}),
      }
    : null;

/** The search with the Invoice date choice replaced (a preset or `none` clears the custom ends, and the other way round). */
export function withInvoice(search: ReceiptsPageSearch, next: DateChoice): ReceiptsPageSearch {
  const rest = without(search, INVOICE_KEYS);
  if (next === null) return rest;
  if (next === 'none') return { ...rest, inv: 'none' };
  return {
    ...rest,
    ...(next.preset ? { inv: next.preset } : {}),
    ...(next.from ? { invFrom: next.from } : {}),
    ...(next.to ? { invTo: next.to } : {}),
  };
}

export function withAdded(search: ReceiptsPageSearch, next: DateChoice): ReceiptsPageSearch {
  const rest = without(search, ADDED_KEYS);
  if (next === null || next === 'none') return rest;
  return {
    ...rest,
    ...(next.preset ? { added: next.preset } : {}),
    ...(next.from ? { addedFrom: next.from } : {}),
    ...(next.to ? { addedTo: next.to } : {}),
  };
}

/** From this width the receipts are a list; below it the grid of cards. */
export const WIDE_QUERY = '(min-width: 1024px)';

/** Newest first, then oldest first, then newest again: the invoice date header toggles between the two. */
export const nextSort = (sort: ReceiptSort | undefined): ReceiptSort => (sort === 'invoice_desc' ? 'invoice_asc' : 'invoice_desc');

/** What a receipt is called in the list: its expense's vendor or title, the vendor read, else its file name. */
export const vendorOf = (item: ReceiptListItem): string => item.expense?.vendor ?? item.expense?.title ?? item.suggested?.vendorName?.value ?? item.filename;
