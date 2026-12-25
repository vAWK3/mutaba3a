import { describe, expect, it } from 'vitest';
import { parseReceiptsPage } from '../filters';
import { anyFilterProps, filterProps, hasAnyFilter, hasDateFilter, receiptListFilters, receiptStatusKey, withoutFilters } from '../receiptFilters';

/** MUT-1334: the Receipts page's URL model and its mapping to GET /v1/receipts' filters. */
describe('parseReceiptsPage', () => {
  it('keeps presets, none, custom ranges and the sort; drops junk', () => {
    expect(parseReceiptsPage({ inv: 'lastMonth', added: 'thisYear', sort: 'invoice_asc', status: 'filed' })).toEqual({ inv: 'lastMonth', added: 'thisYear', sort: 'invoice_asc', status: 'filed' });
    expect(parseReceiptsPage({ inv: 'none' })).toEqual({ inv: 'none' });
    expect(parseReceiptsPage({ invFrom: '2026-09-01', invTo: '2026-10-31', addedFrom: '2026-11-01' })).toEqual({ invFrom: '2026-09-01', invTo: '2026-10-31', addedFrom: '2026-11-01' });
    expect(parseReceiptsPage({ inv: 'someday', invFrom: '09/01/2026', added: 'x', sort: 'amount_desc', addedTo: 'tomorrow' })).toEqual({});
  });
  it('swaps an inverted custom range; a preset (or none) wins over dates beside it', () => {
    expect(parseReceiptsPage({ invFrom: '2026-10-31', invTo: '2026-09-01' })).toEqual({ invFrom: '2026-09-01', invTo: '2026-10-31' });
    expect(parseReceiptsPage({ inv: 'none', invFrom: '2026-09-01' })).toEqual({ inv: 'none' });
    expect(parseReceiptsPage({ added: 'lastMonth', addedFrom: '2026-09-01' })).toEqual({ added: 'lastMonth' });
  });
  it('round-trips through the URL (a parse of what it produced is the same)', () => {
    const search = { inv: 'vat', added: 'thisMonth', sort: 'invoice_desc', move: '7c2b3c1e-0000-4000-8000-000000000001' };
    expect(parseReceiptsPage(search)).toEqual(search);
    expect(parseReceiptsPage(parseReceiptsPage(search))).toEqual(search);
  });
});

describe('receiptListFilters', () => {
  const today = '2026-12-06';
  it('resolves presets in the profile zone to the server\'s params', () => {
    expect(receiptListFilters({ inv: 'lastMonth', added: 'thisMonth', sort: 'invoice_desc' }, today, null)).toEqual({ invoiceFrom: '2026-11-01', invoiceTo: '2026-11-30', uploadedFrom: '2026-12-01', uploadedTo: '2026-12-31', sort: 'invoice_desc' });
    expect(receiptListFilters({ inv: 'vat' }, today, 'BIMONTHLY')).toEqual({ invoiceFrom: '2026-09-01', invoiceTo: '2026-10-31' });
    expect(receiptListFilters({ inv: 'vat' }, today, null)).toEqual({});
  });
  it('No date yet is invoice=none with no invoice range; a half-set custom range sends one end', () => {
    expect(receiptListFilters({ inv: 'none' }, today, null)).toEqual({ invoice: 'none' });
    expect(receiptListFilters({ invFrom: '2026-09-01' }, today, null)).toEqual({ invoiceFrom: '2026-09-01' });
    expect(receiptListFilters({}, today, null)).toEqual({});
  });
});

describe('filter state helpers', () => {
  it('names the kinds on, never their values; a sort alone is a filter for Clear but not a date filter', () => {
    expect(filterProps({ inv: 'none', added: 'thisMonth', sort: 'invoice_asc' })).toEqual({ invoice_date: false, no_invoice_date: true, added_date: true, sort: 'invoice_asc' });
    expect(filterProps({ invFrom: '2026-09-01' })).toEqual({ invoice_date: true, no_invoice_date: false, added_date: false, sort: 'none' });
    expect(anyFilterProps(filterProps({ status: 'filed' }))).toBe(false);
    expect(hasDateFilter({ sort: 'invoice_asc' })).toBe(false);
    expect(hasAnyFilter({ sort: 'invoice_asc' })).toBe(true);
    expect(hasDateFilter({ addedTo: '2026-10-01' })).toBe(true);
  });
  it('Clear filters keeps the tab and the open drawers', () => {
    expect(withoutFilters({ status: 'all', move: 'x', inv: 'none', added: 'thisYear', sort: 'invoice_asc', invFrom: '2026-01-01' })).toEqual({ status: 'all', move: 'x' });
  });
});

it('a file nobody recognised is Unassigned, not To review (MUT-2547)', () => {
  expect(receiptStatusKey({ filingStatus: 'FILED' })).toBe('hosted.receipts.status.filed');
  expect(receiptStatusKey({ filingStatus: 'TO_REVIEW' })).toBe('hosted.receipts.status.to_review');
  expect(receiptStatusKey({ filingStatus: 'TO_REVIEW', unassigned: true })).toBe('hosted.nav.places.unassigned');
});
