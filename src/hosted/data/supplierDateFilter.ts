import type { SupplierDateFilters } from './filters';

/**
 * MUT-1423: Supplier and Date (from–to) on Bills and Needs receipt, pure. The lists page in from the server, so the
 * filter narrows what is loaded; `date` is the row's own date (the bill's due date, the expense's date), compared as
 * `YYYY-MM-DD` text, both ends inclusive.
 */
export function matchesSupplierDate(
  row: { supplier: string | null | undefined; date: string },
  filters: SupplierDateFilters,
): boolean {
  if (filters.supplier && row.supplier !== filters.supplier) return false;
  if (filters.from && row.date < filters.from) return false;
  if (filters.to && row.date > filters.to) return false;
  return true;
}

export function hasSupplierDate(filters: SupplierDateFilters): boolean {
  return Boolean(filters.supplier || filters.from || filters.to);
}

/** The suppliers a list names, each once, in the order they first appear. */
export function suppliersOf(
  rows: readonly { supplier: string | null | undefined }[],
): string[] {
  const seen = new Set<string>();
  for (const { supplier } of rows) if (supplier) seen.add(supplier);
  return [...seen];
}

export function clearedSupplierDate<T extends SupplierDateFilters>(
  search: T,
): T {
  const { supplier: _s, from: _f, to: _t, ...rest } = search; // eslint-disable-line @typescript-eslint/no-unused-vars
  return rest as T;
}
