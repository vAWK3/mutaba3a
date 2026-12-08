import { currencyExponent, parseAmountInput } from '../../lib/utils';
import type { Currency } from '../api/client';

/**
 * Minor-unit amounts as the API sends them (decimal strings, ADR-004), to and from the decimal the money components
 * show. Strings all the way, so a large value never passes through a float. MUT-509 moved `minorStringToDecimal` here
 * from the statement review, which now imports it too.
 */

/** "44550" ILS → "445.50"; `negative` signs a non-zero value. A leading minus on the input is dropped. */
export function minorStringToDecimal(minor: string, currency: Currency, negative = false): string {
  const exponent = currencyExponent(currency);
  const digits = minor.replace(/^-/, '').replace(/^0+(?=\d)/, '').padStart(exponent + 1, '0');
  const zero = /^0+$/.test(digits);
  const sign = negative && !zero ? '-' : '';
  return exponent === 0 ? `${sign}${digits}` : `${sign}${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}

/** A typed amount ("1,200.5") as minor units of the currency; null when it isn't one, has too many decimals, or is negative. */
export function decimalToMinorString(value: string, currency: Currency): string | null {
  const minor = parseAmountInput(value, { currency });
  return minor === null || minor < 0 ? null : String(minor);
}
