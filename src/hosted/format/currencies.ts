import type { Currency } from '../api/client';
import { currencyExponent } from '../../lib/utils';

/**
 * Every currency the hosted API can accept, in the order every portal picker
 * shows them (MUT-183 R4, TD-125). The type check below fails `typecheck` the
 * day the API's `Currency` grows, so no picker can silently miss a currency
 * (JOD nearly did, MUT-140).
 */
export const ALL_CURRENCIES = ['USD', 'ILS', 'EUR', 'JOD', 'GBP', 'EGP', 'LBP', 'KWD'] as const satisfies readonly Currency[];

export type HostedCurrency = (typeof ALL_CURRENCIES)[number];

const BEFORE_THE_SERVER_SAYS: readonly HostedCurrency[] = ['USD', 'ILS', 'EUR', 'JOD'];

/**
 * The ones the pickers offer: what this server accepts (GET /v1/me `currencies`, MUT-2421), filled in place when it
 * answers, so every picker reading the list follows. The server's MORE_CURRENCIES switch decides, not this build.
 */
export const HOSTED_CURRENCIES: HostedCurrency[] = [...BEFORE_THE_SERVER_SAYS];

export function setServerCurrencies(accepted: readonly string[] | undefined): void {
  const known = ALL_CURRENCIES.filter((code) => accepted?.includes(code));
  HOSTED_CURRENCIES.splice(0, HOSTED_CURRENCIES.length, ...(known.length > 0 ? known : BEFORE_THE_SERVER_SAYS));
}

/** A new profile's currency until the person picks another (New profile; the signup setup page, MUT-368 D9). */
export const DEFAULT_HOSTED_CURRENCY: HostedCurrency = 'ILS';

type MissingFromList = Exclude<Currency, HostedCurrency>;
// Compile-time only: `true` unless the API has a currency this list lacks.
const coversEveryCurrency: [MissingFromList] extends [never] ? true : MissingFromList = true;
void coversEveryCurrency;

/** Minor units as a canonical decimal string with exactly the currency's digits; string arithmetic only. */
export function minorToDecimal(minor: number, currency: Currency): string {
  const exponent = currencyExponent(currency);
  const digits = String(Math.abs(minor)).padStart(exponent + 1, '0');
  const sign = minor < 0 ? '-' : '';
  return exponent === 0 ? `${sign}${digits}` : `${sign}${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}
