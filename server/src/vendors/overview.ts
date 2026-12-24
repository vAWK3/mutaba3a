import { billOutstanding } from '../bills/state.js';
import type { AgingBill } from '../bills/aging.js';
import { formatMoney, type Currency } from '../money.js';
import type { VendorRecord } from '../repositories/ports.js';

/**
 * MUT-2551: the Suppliers list's rows from three reads (the vendors, this year's expense sums, the open bills), so the
 * list costs the same whatever the number of suppliers. Money stays per currency (ADR-004): "most spent first" compares
 * the profile's own currency, then each other currency in turn, then the name. Pure.
 */
export interface SupplierRow {
  vendor: VendorRecord & { nameKeys: string[] };
  expenseCount: number;
  spent: Map<string, bigint>;
  toPay: Map<string, bigint>;
}

export function supplierRows(
  vendors: ReadonlyArray<VendorRecord & { nameKeys: string[] }>,
  spent: ReadonlyArray<{ vendorId: string; currency: string; totalMinor: bigint; count: number }>,
  openBills: ReadonlyArray<AgingBill & { vendorId: string }>,
  currency: string,
): SupplierRow[] {
  const rows = new Map<string, SupplierRow>(vendors.map((vendor) => [vendor.id, { vendor, expenseCount: 0, spent: new Map(), toPay: new Map() }]));
  for (const line of spent) {
    const row = rows.get(line.vendorId);
    if (!row) continue;
    row.expenseCount += line.count;
    row.spent.set(line.currency, (row.spent.get(line.currency) ?? 0n) + line.totalMinor);
  }
  for (const bill of openBills) {
    const row = rows.get(bill.vendorId);
    const left = billOutstanding(bill);
    if (row && bill.status === 'OPEN' && left > 0n) row.toPay.set(bill.currency, (row.toPay.get(bill.currency) ?? 0n) + left);
  }
  const order = [currency, ...[...new Set(spent.map((s) => s.currency))].filter((c) => c !== currency).sort()];
  return [...rows.values()].sort((a, b) => {
    for (const code of order) {
      const diff = (b.spent.get(code) ?? 0n) - (a.spent.get(code) ?? 0n);
      if (diff !== 0n) return diff > 0n ? 1 : -1;
    }
    return a.vendor.canonicalName.localeCompare(b.vendor.canonicalName) || (a.vendor.id < b.vendor.id ? -1 : 1);
  });
}

export const supplierMoney = (sums: Map<string, bigint>) =>
  [...sums].sort(([a], [b]) => (a < b ? -1 : 1)).map(([currency, minor]) => ({ currency: currency as Currency, amount: formatMoney({ minor, currency: currency as Currency }) }));
