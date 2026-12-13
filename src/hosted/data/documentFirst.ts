import type { Currency, HostedProfile, WithoutBucketCurrency } from '../api/client';
import { currencyExponent } from '../../lib/utils';
import { minorToDecimal } from '../lib/expenseVat';
import { UNCATEGORIZED, type CategoryRow } from './expenseGroups';

/**
 * MUT-1652 (ADR-497, MUT-1650 D1-D10): the pure rules of the document-first pages, so they are unit tests.
 */

/**
 * D5: Needs receipt, the Without receipt row and the documents-only list are a business profile's; a personal one keeps a plain list.
 * MUT-1862: a firm's submitter cannot read Needs receipt or the Without receipt bucket (firm-wide totals), so they keep the
 * plain list of their own expenses, with or without a receipt.
 */
export function isDocumentFirst(profile: Pick<HostedProfile, 'type' | 'isPersonalDefault'> & { role?: HostedProfile['role'] }): boolean {
  return profile.type !== 'PERSONAL' && !profile.isPersonalDefault && profile.role !== 'SUBMITTER';
}

/** How many rows the bucket holds, across its currencies (a count, never a money sum). */
export function bucketCount(currencies: readonly WithoutBucketCurrency[]): number {
  return currencies.reduce((sum, c) => sum + c.count, 0);
}

/** D7: the row shows only when something is in it. */
export function bucketShown(currencies: readonly WithoutBucketCurrency[] | undefined): currencies is WithoutBucketCurrency[] {
  return !!currencies && bucketCount(currencies) > 0;
}

/** The currency the drawer opens on: the one asked for if the bucket has it, else the server's first (most rows). */
export function bucketCurrency(currencies: readonly WithoutBucketCurrency[], asked: string | undefined): WithoutBucketCurrency | undefined {
  return currencies.find((c) => c.currency === asked) ?? currencies[0];
}

/**
 * D8/D10: one currency's categories as `CategoryBars` rows. The server already ranks them (largest first, uncategorised
 * last) and rounds the share the way `shareRows` does, so the portal only names them.
 */
export function bucketCategoryRows(bucket: WithoutBucketCurrency, nameOf: (categoryId: string) => string | undefined, noCategory: string): CategoryRow[] {
  const currency = bucket.currency as Currency;
  return bucket.categories.map((c) => ({
    key: c.categoryId ?? UNCATEGORIZED,
    name: c.categoryId ? (nameOf(c.categoryId) ?? noCategory) : noCategory,
    total: minorToDecimal(BigInt(c.totalMinor), currencyExponent(currency)),
    count: c.count,
    share: c.share,
  }));
}
