import { useQuery } from '@tanstack/react-query';
import { useLanguage, useT } from '../../lib/i18n/core';
import { formatMinor } from '../components/billingText';
import { billingQuery } from './billingQueries';
import { savedAddressOf, vatRateOf } from './billingPlans';
import { currencyOfCountry } from './billingView';

/**
 * MUT-2630 (wireframe A): what another business costs, before it is made: the free business by name, the price before
 * VAT and month or year, with "+ VAT" only where the billing country's VAT is on (MUT-2740). The amount is GET /v1/billing's; nothing here names one. Shekels until a billing country
 * outside Israel is saved.
 */
function usePlanPriceOf(enabled: boolean) {
  const billing = useQuery({ ...billingQuery, enabled });
  const address = savedAddressOf(billing.data);
  const currency = address ? currencyOfCountry(address.country) : 'ILS';
  const pair = billing.data?.plans?.find((p) => p.plan === 'solo')?.catalog[currency] ?? null;
  return { pair, currency, taxed: vatRateOf(billing.data, address?.country ?? null) !== null };
}

export function useAnotherBusinessPrice(enabled: boolean, interval: 'month' | 'year'): string | null {
  const t = useT();
  const { language } = useLanguage();
  const { pair, currency, taxed } = usePlanPriceOf(enabled);
  if (!pair) return null;
  const price = formatMinor(pair[interval], currency, language);
  return taxed ? `${price} ${t('hosted.billing.plans.plusVat')}` : price;
}
