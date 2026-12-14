import { validationError } from '../agreements/compose.js';
import { MoneyParseError, parseMoney, type Currency } from '../money.js';
import { vendorNameKey } from '../vendors/keys.js';
import { normaliseText, parseAmountQuery } from '../issuing/list-filter.js';

/**
 * MUT-1988: the search and amount filters of the phone's Expenses and Income lists, as pure functions both stores
 * (and the signed-out portal's in-browser store) apply, so they cannot drift (the store contract holds them together).
 */

/** `count=only` answers at most this many: the filter sheet's button reads "9999+" beyond it. */
export const COUNT_ONLY_CAP = 9999;

/** A free-text search term, split into what it can match. */
export interface ListSearch {
  /** NFKC and lower-cased, for a case-insensitive contains. */
  text: string;
  /** The supplier comparison key (`vendorNameKey`): tashkeel, hamza forms and legal suffixes folded; '' when the term has none. */
  nameKey: string;
  /** The amount in minor units the term can mean (digits Western or Arabic-Indic, with or without separators); null when it is not an amount. */
  amountMinor: bigint | null;
}

export function listSearchOf(q: string | undefined): ListSearch | null {
  const term = q?.trim();
  if (!term) return null;
  return { text: normaliseText(term), nameKey: vendorNameKey(term), amountMinor: parseAmountQuery(term) };
}

/** A text field matches the term: case-insensitive contains, `%` and `_` plain characters. */
export function textMatches(field: string | null | undefined, search: ListSearch): boolean {
  return field != null && normaliseText(field).includes(search.text);
}

/** An amount range in minor units of one currency; either end may be absent. */
export interface AmountRange {
  minMinor?: bigint;
  maxMinor?: bigint;
}

/** The request's `amountMin`/`amountMax` in minor units: 422 without a `currency`, on a malformed amount, or when min is above max. */
export function amountRangeOf(q: { amountMin?: string | undefined; amountMax?: string | undefined; currency?: string | undefined }): AmountRange {
  if (q.amountMin === undefined && q.amountMax === undefined) return {};
  if (!q.currency) throw validationError('AMOUNT_NEEDS_CURRENCY', '`amountMin` and `amountMax` need `currency`', { field: q.amountMin !== undefined ? 'amountMin' : 'amountMax' });
  const minor = (text: string, field: string): bigint => {
    try {
      return parseMoney(text, q.currency as Currency).minor;
    } catch (err) {
      if (err instanceof MoneyParseError) throw validationError('AMOUNT_INVALID', err.message, { field });
      throw err;
    }
  };
  const range: AmountRange = {
    ...(q.amountMin !== undefined ? { minMinor: minor(q.amountMin, 'amountMin') } : {}),
    ...(q.amountMax !== undefined ? { maxMinor: minor(q.amountMax, 'amountMax') } : {}),
  };
  if (range.minMinor !== undefined && range.maxMinor !== undefined && range.minMinor > range.maxMinor) throw validationError('AMOUNT_RANGE_INVALID', '`amountMin` is above `amountMax`', { field: 'amountMin' });
  return range;
}

export function inAmountRange(minor: bigint, range: AmountRange): boolean {
  return (range.minMinor === undefined || minor >= range.minMinor) && (range.maxMinor === undefined || minor <= range.maxMinor);
}

export function cappedCount(n: number): number {
  return Math.min(n, COUNT_ONLY_CAP);
}
