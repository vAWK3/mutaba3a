import { useQuery } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { formatMinor } from '../components/billingText';
import { billingQuery } from './billingQueries';
import { savedAddressOf } from './billingPlans';
import { currencyOfCountry } from './billingView';

/**
 * MUT-2630 (wireframe A): what another business costs, before it is made: the free business by name, the price before
 * VAT and month or year. The amount is GET /v1/billing's; nothing here names one. Shekels until a billing country
 * outside Israel is saved.
 */
function usePlanPriceOf(enabled: boolean) {
  const billing = useQuery({ ...billingQuery, enabled });
  const address = savedAddressOf(billing.data);
  const currency = address ? currencyOfCountry(address.country) : 'ILS';
  const pair = billing.data?.plans?.find((p) => p.plan === 'solo')?.catalog[currency] ?? null;
  return { pair, currency };
}

export function useAnotherBusinessPrice(enabled: boolean, interval: 'month' | 'year'): string | null {
  const { language } = useLanguage();
  const { pair, currency } = usePlanPriceOf(enabled);
  return pair ? formatMinor(pair[interval], currency, language) : null;
}
