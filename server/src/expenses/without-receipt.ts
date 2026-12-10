import type { WithoutReceiptCurrency } from '../repositories/ports.js';

/**
 * MUT-1651 (ADR-495, D7/D8): the Without receipt bucket's per-currency shape, one function both stores and the routes
 * read. Money is BigInt minor units per currency and never summed across currencies (ADR-004). Share is a whole percent
 * of the currency's total, the way the portal's `shareRows` rounds it.
 */

/** One expense group: a profile's marked expenses of one currency and category. */
export interface WithoutReceiptGroup {
  organizationId: string;
  currency: string;
  categoryId: string | null;
  totalMinor: bigint;
  count: number;
}

const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Groups → per profile, per currency: categories largest first, uncategorised last (ties by id); currencies most rows first, ties by code. */
export function withoutReceiptSummariesOf(groups: readonly WithoutReceiptGroup[]): Map<string, WithoutReceiptCurrency[]> {
  const byOrg = new Map<string, Map<string, WithoutReceiptGroup[]>>();
  for (const g of groups) {
    if (g.totalMinor <= 0n && g.count === 0) continue;
    const currencies = byOrg.get(g.organizationId) ?? new Map<string, WithoutReceiptGroup[]>();
    currencies.set(g.currency, [...(currencies.get(g.currency) ?? []), g]);
    byOrg.set(g.organizationId, currencies);
  }
  const out = new Map<string, WithoutReceiptCurrency[]>();
  for (const [organizationId, currencies] of byOrg) {
    const rows = [...currencies].map(([currency, list]): WithoutReceiptCurrency => ({
      currency,
      totalMinor: list.reduce((sum, g) => sum + g.totalMinor, 0n),
      count: list.reduce((n, g) => n + g.count, 0),
      categories: list
        .map((g) => ({ categoryId: g.categoryId, totalMinor: g.totalMinor, count: g.count }))
        .sort((a, b) => (a.categoryId === null ? 1 : 0) - (b.categoryId === null ? 1 : 0) || (a.totalMinor === b.totalMinor ? byCode(a.categoryId ?? '', b.categoryId ?? '') : a.totalMinor > b.totalMinor ? -1 : 1)),
    }));
    out.set(organizationId, rows.sort((a, b) => b.count - a.count || byCode(a.currency, b.currency)));
  }
  return out;
}

/** A category's share of its currency's total, a whole percent (0 when the total is 0). BigInt all through; no float on money. */
export function sharePercent(partMinor: bigint, totalMinor: bigint): number {
  if (totalMinor <= 0n) return 0;
  return Number((partMinor * 100n * 2n + totalMinor) / (totalMinor * 2n));
}
