import { currencyExponent, isSupportedCurrency } from '../money.js';

/** How a note marks each currency, beside its code. */
const MARKS: Readonly<Record<string, string>> = { ILS: '₪|ILS|NIS|ש"ח|ש״ח|שח|شيكل|شيقل', USD: '\\$|USD', EUR: '€|EUR', GBP: '£|GBP', JOD: 'JOD' };
const NUMBER = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,3})?|\\d+(?:[.,]\\d{1,3})?';

/**
 * MUT-2819: whether an expense's note names this amount: a number in it equal to the total, bare or marked with the
 * same currency. A number marked with another currency, or part of a date, time or reference, is not it.
 */
export function noteNamesAmount(notes: string | null, minor: bigint, currency: string): boolean {
  if (!notes) return false;
  const exponent = isSupportedCurrency(currency) ? currencyExponent(currency) : 2;
  let text = notes.normalize('NFKC');
  for (const [other, marks] of Object.entries(MARKS)) {
    if (other === currency) continue;
    text = text.replace(new RegExp(`(?:${marks})\\s?(?:${NUMBER})|(?:${NUMBER})\\s?(?:${marks})`, 'giu'), ' ');
  }
  for (const [found] of text.matchAll(new RegExp(`(?<![\\d/:.\\-])(?:${NUMBER})(?![\\d/:\\-]|\\.\\d)`, 'gu'))) {
    // "1,200" is a thousands separator, except in a three-digit currency where it can be the fraction.
    const grouped = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(found) && (exponent < 3 || found.includes('.') || found.split(',').length > 2);
    const plain = grouped ? found.replaceAll(',', '') : found.replace(',', '.');
    const [whole, fraction = ''] = plain.split('.');
    if (fraction.length > exponent) continue;
    if (BigInt(whole!) * 10n ** BigInt(exponent) + BigInt(fraction.padEnd(exponent, '0') || '0') === minor) return true;
  }
  return false;
}
