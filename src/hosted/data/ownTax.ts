import type { IssuerDetails, IssuerDetailsRequest, IssuingRules } from '../api/client';

/**
 * MUT-2420 (ADR-785): the tax a business sets itself where its country sets none: a name and a rate, or no tax. A line may
 * change the rate, 0 included. Rates travel in basis points and are read digit by digit, never through a float.
 */
export type OwnTax = NonNullable<IssuerDetails['tax']>;

/** What the form holds; `charges` is null until the person answers. */
export interface OwnTaxDraft {
  charges: boolean | null;
  name: string;
  rate: string;
}
export type OwnTaxField = 'charges' | 'name' | 'rate';

export const TAX_NAME_MAX = 40;
export const TAX_RATE_MAX_LENGTH = 6;
const MAX_BASIS_POINTS = 10_000;

/** The rules leave the tax to the business (read strictly: an older answer says nothing). */
export const taxSetByBusiness = (rules: IssuingRules | null | undefined): boolean => rules?.rules?.vat.setByBusiness === true;

/** "8.25" as 825; null for anything that isn't a rate from 0 to 100 with at most two decimals. */
export function basisPointsOf(typed: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(typed.trim());
  if (!match) return null;
  // A rate, not an amount: at most five digits.
  // eslint-disable-next-line no-restricted-syntax
  const points = Number.parseInt(`${match[1]}${(match[2] ?? '').padEnd(2, '0')}`, 10);
  return points <= MAX_BASIS_POINTS ? points : null;
}

/** 825 as "8.25", 2000 as "20". */
export function rateText(basisPoints: number): string {
  const digits = String(basisPoints).padStart(3, '0');
  const decimals = digits.slice(-2).replace(/0+$/, '');
  return decimals ? `${digits.slice(0, -2)}.${decimals}` : digits.slice(0, -2);
}

/** The saved answer; nothing saved yet is not an answer. */
export function ownTaxDraftOf(issuer: Pick<IssuerDetails, 'tax'> | null): OwnTaxDraft {
  if (!issuer) return { charges: null, name: '', rate: '' };
  return issuer.tax ? { charges: true, name: issuer.tax.name, rate: rateText(issuer.tax.rateBasisPoints) } : { charges: false, name: '', rate: '' };
}

/** The fields still to fill, in screen order. */
export function ownTaxProblems(draft: OwnTaxDraft): OwnTaxField[] {
  if (draft.charges === null) return ['charges'];
  if (!draft.charges) return [];
  return [...(draft.name.trim() ? [] : ['name' as const]), ...(basisPointsOf(draft.rate) === null ? ['rate' as const] : [])];
}

/** What a save sends; call it only once `ownTaxProblems` is empty. */
export const ownTaxOf = (draft: OwnTaxDraft): NonNullable<IssuerDetailsRequest['tax']> | null => (draft.charges ? { name: draft.name.trim(), rateBasisPoints: basisPointsOf(draft.rate) ?? 0 } : null);

/** A line's tax as the issue form holds it: its own rate as typed, or "no tax" from the price list. */
export interface TaxedLine {
  taxRate?: string;
  vatExempt?: boolean;
}

/** The line's own rate as text; undefined while it follows the business's. */
export const lineRateText = (line: TaxedLine): string | undefined => line.taxRate ?? (line.vatExempt ? '0' : undefined);

/** A document line's rate, carried into a form that starts from it. The form ignores it where the country sets the rate. */
export const carriedRate = (basisPoints: number | undefined): Pick<TaxedLine, 'taxRate'> => (basisPoints === undefined ? {} : { taxRate: rateText(basisPoints) });

/**
 * MUT-2743: the rate a credit note's one line starts at, for part of a document. With several rates on the document only
 * the person knows which one is given back: empty, so the form asks.
 */
export function creditRateOf(lines: readonly { vatRateBasisPoints: number }[]): Pick<TaxedLine, 'taxRate'> {
  const rates = new Set(lines.map((l) => l.vatRateBasisPoints));
  return rates.size > 1 ? { taxRate: '' } : carriedRate(lines[0]?.vatRateBasisPoints);
}

/** What a line sends: "exempt" where the country sets the rate, else its own rate (none while the business charges no tax). */
export function lineTaxOf(line: TaxedLine, ownRules: boolean, ratesOnLines: boolean): { vatExempt?: true; taxRateBasisPoints?: number } {
  if (!ownRules) return line.vatExempt ? { vatExempt: true } : {};
  const typed = lineRateText(line);
  const points = ratesOnLines && typed !== undefined ? basisPointsOf(typed) : null;
  return points === null ? {} : { taxRateBasisPoints: points };
}

/** The tax per rate on a document's lines, highest first, as its PDF prints it. */
export function taxTotalsOf(lines: readonly { vatRateBasisPoints: number; vat: string }[]): { rateBasisPoints: number; tax: string }[] {
  const rates = [...new Set(lines.map((l) => l.vatRateBasisPoints))].sort((a, b) => b - a);
  return rates.map((rateBasisPoints) => ({ rateBasisPoints, tax: sumOf(lines.filter((l) => l.vatRateBasisPoints === rateBasisPoints).map((l) => l.vat)) }));
}

/** Exact: the server's strings share one currency, so one number of decimals. */
function sumOf(amounts: readonly string[]): string {
  const decimals = amounts[0]?.split('.')[1]?.length ?? 0;
  const total = amounts.reduce((sum, amount) => sum + BigInt(amount.replace('.', '')), 0n);
  const digits = String(total < 0n ? -total : total).padStart(decimals + 1, '0');
  const text = decimals ? `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` : digits;
  return total < 0n ? `-${text}` : text;
}
