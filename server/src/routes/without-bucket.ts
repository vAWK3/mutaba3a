import { z } from '@hono/zod-openapi';
import { SUPPORTED_CURRENCIES } from '../money.js';
import { isIsoDate, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { sharePercent } from '../expenses/without-receipt.js';
import { formatMoney, type Currency } from '../money.js';
import type { WithoutReceiptCurrency } from '../repositories/ports.js';

/**
 * MUT-1651 (ADR-497, D7/D8/D9/D10): the wire shape of a "Without ..." bucket: Without receipt on Expenses, Without
 * document on Income, and the accountant desk's totals. Per currency (ADR-004: never summed across currencies) the
 * total, the count, and the categories with their whole-percent shares. Income has no categories, so its list is empty.
 */

const uuid = z.string().uuid();
const MinorSchema = z.string().regex(/^\d{1,18}$/);

export const WithoutBucketCategorySchema = z.object({
  categoryId: uuid.nullable().openapi({ description: 'Null: uncategorised, listed last.' }),
  totalMinor: MinorSchema.openapi({ description: 'Minor units of the currency, as a decimal string.' }),
  count: z.number().int(),
  share: z.number().int().min(0).max(100).openapi({ description: 'Whole percent of the currency’s total, the way the portal’s category bars round it.' }),
});

export const WithoutBucketCurrencySchema = z
  .object({
    currency: z.enum(SUPPORTED_CURRENCIES),
    totalMinor: MinorSchema,
    total: z.string().openapi({ description: 'The same total as a canonical decimal amount.' }),
    count: z.number().int(),
    categories: z.array(WithoutBucketCategorySchema).openapi({ description: 'Largest first, uncategorised last. Empty for income.' }),
  })
  .openapi('WithoutBucketCurrency');

export function serializeWithoutCurrencies(rows: readonly WithoutReceiptCurrency[]): Array<z.infer<typeof WithoutBucketCurrencySchema>> {
  return rows.map((row) => ({
    currency: row.currency as Currency,
    totalMinor: row.totalMinor.toString(),
    total: formatMoney({ minor: row.totalMinor, currency: row.currency as Currency }),
    count: row.count,
    categories: row.categories.map((c) => ({ categoryId: c.categoryId, totalMinor: c.totalMinor.toString(), count: c.count, share: sharePercent(c.totalMinor, row.totalMinor) })),
  }));
}

/** The optional `profileId` a caller may name: it must be the profile the request is on (the session's). */
export function assertProfileMatches(requested: string | undefined, actual: string): void {
  if (requested !== undefined && requested !== actual) throw new ApiError('VALIDATION_FAILED', 'profileId is not the profile this request is on', { field: 'profileId', reason: 'PROFILE_MISMATCH' });
}

export function assertRange(q: { from?: string | undefined; to?: string | undefined }): { from?: IsoDate; to?: IsoDate } {
  for (const key of ['from', 'to'] as const) if (q[key] !== undefined && !isIsoDate(q[key]!)) throw new ApiError('VALIDATION_FAILED', `${key} is not a date (YYYY-MM-DD)`, { field: key });
  if (q.from && q.to && q.from > q.to) throw new ApiError('VALIDATION_FAILED', 'The range ends before it starts', { reason: 'END_BEFORE_START', field: 'to' });
  return { ...(q.from ? { from: q.from as IsoDate } : {}), ...(q.to ? { to: q.to as IsoDate } : {}) };
}

/** An items cursor: the last row's date and id (newest date first, then id). */
export function encodeDateCursor(cursor: { occurredOn: string; id: string }): string {
  return Buffer.from(JSON.stringify([cursor.occurredOn, cursor.id])).toString('base64url');
}

export function decodeDateCursor(raw: string): { occurredOn: IsoDate; id: string } {
  try {
    const [occurredOn, id] = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown[];
    if (typeof occurredOn === 'string' && isIsoDate(occurredOn) && typeof id === 'string') return { occurredOn: occurredOn as IsoDate, id };
  } catch {
    // Falls through to the refusal.
  }
  throw new ApiError('VALIDATION_FAILED', 'Not a cursor this list gave', { field: 'cursor', reason: 'CURSOR_INVALID' });
}
