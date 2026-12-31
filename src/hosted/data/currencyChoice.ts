import type { HostedProfile, Me } from '../api/client';
import { HOSTED_CURRENCIES, type HostedCurrency } from '../format/currencies';
import { useOptionalProfile } from '../session/me';
import { coreInvoicingOn } from './jurisdiction';

/**
 * MUT-2773: a business in a country without rules of its own chooses the currencies it works with. Every picker for a new
 * record offers those; the list is the server's `profile.currencies`, empty while never asked.
 */
export const asksCurrencies = (me: Pick<Me, 'user' | 'countryLayers'> | null | undefined, country: string | null | undefined): boolean =>
  Boolean(me && country && coreInvoicingOn(me) && !me.countryLayers?.some((layer) => layer.country === country));

/** The currencies a picker offers: the chosen ones, plus the one already on the record; all while never asked. */
export function offeredCurrencies(profile: Pick<HostedProfile, 'currencies'> | null | undefined, current?: string | null): readonly HostedCurrency[] {
  const chosen: readonly string[] = profile?.currencies ?? [];
  return chosen.length === 0 ? HOSTED_CURRENCIES : HOSTED_CURRENCIES.filter((code) => chosen.includes(code) || code === current);
}

/** `offeredCurrencies` of the profile the page is on. */
export const useOfferedCurrencies = (current?: string | null): readonly HostedCurrency[] => offeredCurrencies(useOptionalProfile(), current);
