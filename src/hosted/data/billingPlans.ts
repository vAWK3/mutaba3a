import { useLanguage, useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import type { Language } from '../../lib/i18n/types';
import type { BillingAddress, BillingOverview, BillingPlan } from '../api/client';
import { formatMinor } from '../components/billingText';
import { planLaunchOf } from './billingView';
import { billingPilotEndedOf, billingPilotOf } from './pilot';
import { countryName } from './countries';

/**
 * MUT-702 Part B (ADR-288, wireframes v3): the plans on sale and the billing address, as the Subscribe step and the
 * onboarding Solo trial read them. Prices and limits come from GET /v1/billing `plans`; nothing here names an amount.
 */

export type { BillingAddress, BillingPlan };
export type PlanName = BillingPlan['plan'];

export interface AddressDraft {
  countryText: string;
  /** The matched country, or null while the text names none. */
  country: string | null;
  line1: string;
  city: string;
  postalCode: string;
}

export const EMPTY_ADDRESS: AddressDraft = { countryText: '', country: null, line1: '', city: '', postalCode: '' };

const ISRAEL = 'IL';

/** The saved address from GET /v1/billing (a nullable union, generated as `unknown`). */
export function savedAddressOf(billing: BillingOverview | undefined): BillingAddress | null {
  return (billing?.billingAddress ?? null) as BillingAddress | null;
}

/** A saved address, ready to edit, its country named in the reader's language. */
export function draftOf(address: BillingAddress | null, language: Language): AddressDraft {
  if (!address) return EMPTY_ADDRESS;
  return { countryText: countryName(address.country, language), country: address.country, line1: address.line1, city: address.city, postalCode: address.postalCode };
}

/** The address to send, or null until every field is filled and the country matched. */
export function addressOf(draft: AddressDraft): BillingAddress | null {
  const [line1, city, postalCode] = [draft.line1.trim(), draft.city.trim(), draft.postalCode.trim()];
  return draft.country && line1 && city && postalCode ? { country: draft.country, line1, city, postalCode } : null;
}

/** The plans on sale less the person's current one (the plan they're on isn't offered), each sellable somewhere. */
export function plansOnOffer(billing: BillingOverview | undefined): BillingPlan[] {
  // MUT-1106: a pilot's (or its grace's) current plan is the grant's, not one the person pays for, so it stays on offer.
  const granted = billing !== undefined && (billingPilotOf(billing) !== null || billingPilotEndedOf(billing) !== null);
  // A running trial reads as Business (`currentPlan`) with nothing paid for, so Business stays on offer too.
  const trialling = billing !== undefined && !billing.subscription && !!billing.trial && Date.parse(billing.trial.endsAt) > Date.now();
  return (billing?.plans ?? []).filter((p) => (granted || trialling || p.plan !== billing?.currentPlan) && p.onSale !== false && (p.catalog.ILS !== null || p.catalog.USD !== null));
}

/** A plan's monthly price: both currencies before a country is known; after, its currency, with "+ VAT" where the server adds one (`rate`). */
export function monthlyPriceOf(plan: BillingPlan, country: string | null, rate: VatRate | null, language: Language, t: (key: string, vars?: Record<string, string>) => string): string | null {
  if (!country) {
    const { ILS, USD } = plan.catalog;
    if (ILS && USD) return `${formatMinor(ILS.month, 'ILS', language)} ${t('hosted.billing.plan.or')} ${formatMinor(USD.month, 'USD', language)}`;
    return ILS ? formatMinor(ILS.month, 'ILS', language) : USD ? formatMinor(USD.month, 'USD', language) : null;
  }
  const currency = country === ISRAEL ? 'ILS' : 'USD';
  const pair = plan.catalog[currency];
  if (!pair) return null;
  const price = formatMinor(pair.month, currency, language);
  return rate?.country === country ? `${price} ${t('hosted.billing.plans.plusVat')}` : price;
}

/** The plan row's price line ("₪39.00 or $12.00 a month", "₪89.00 + VAT a month"). */
export function usePlanPrice(): (plan: BillingPlan, country: string | null, rate: VatRate | null) => string | null {
  const t = useT();
  const { language } = useLanguage();
  return (plan, country, rate) => {
    const price = monthlyPriceOf(plan, country, rate, language, t);
    return price ? t('hosted.billing.plans.perMonth', { price }) : null;
  };
}

/**
 * MUT-703 (offers plan §11.1): the first-year line under a plan row, from the plan's own `launch` (Stripe's amount, never
 * computed here). Only on Yearly, only while the person is eligible; both currencies before a country is known.
 */
export function useOfferLine(): (billing: BillingOverview | undefined, plan: BillingPlan, interval: 'month' | 'year', country: string | null) => string | null {
  const t = useT();
  const { language } = useLanguage();
  return (billing, plan, interval, country) => {
    if (interval !== 'year' || !billing || !plan.launch || !planLaunchOf(billing)) return null;
    const { ILS, USD } = plan.launch.firstYear;
    if (!country) {
      if (ILS !== null && USD !== null) return t('hosted.billing.plans.firstYear', { price: `${formatMinor(ILS, 'ILS', language)} ${t('hosted.billing.plan.or')} ${formatMinor(USD, 'USD', language)}` });
      const only = ILS !== null ? formatMinor(ILS, 'ILS', language) : USD !== null ? formatMinor(USD, 'USD', language) : null;
      return only ? t('hosted.billing.plans.firstYear', { price: only }) : null;
    }
    const currency = country === ISRAEL ? 'ILS' : 'USD';
    const minor = plan.launch.firstYear[currency];
    return minor === null ? null : t('hosted.billing.plans.firstYear', { price: formatMinor(minor, currency, language) });
  };
}

/** Basel Q5 (2026-11-26): one short limits line under each plan. */
export function useLimitsLine(): (limits: BillingPlan['limits']) => string {
  const t = useT();
  const tp = useTp();
  return (limits) =>
    t('hosted.billing.plans.limits', {
      businesses: tp('hosted.billing.plans.businesses', limits.businesses),
      documents: tp('hosted.billing.plans.documents', limits.documentsPerMonth),
      scans: tp('hosted.billing.plans.scans', limits.scansPerMonth),
    });
}

/** MUT-750 slice A, MUT-2740: a country's tax on our price, as GET /v1/billing `vatRates` lists it. */
export interface VatRate {
  country: string;
  percent: number;
}

/** The rate added for `country`, or null: none is, or no country is given. An older server sends only Israel's `vatRate`. */
export function vatRateOf(billing: Pick<BillingOverview, 'vatRate' | 'vatRates'> | undefined, country: string | null): VatRate | null {
  const israel = billing?.vatRate as VatRate | null | undefined;
  const rates = billing?.vatRates ?? (israel ? [israel] : []);
  return rates.find((rate) => rate.country === country) ?? null;
}

/** The lines before Checkout (wireframe mut-750a A): the price, and for the VAT country its VAT and the total. */
export interface PriceLines {
  price: number;
  vat: { percent: number; amount: number } | null;
  total: number;
}

/**
 * MUT-750 slice A: what Checkout will charge, from the catalog amount (minor units) and the server's VAT rate (never a
 * rate written here). Stripe rounds a line's tax half-up in minor units, so the same here: 3900 at 18% is 702.
 */
export function priceLinesOf(amount: number, country: string | null, rate: VatRate | null): PriceLines {
  if (!rate || country !== rate.country) return { price: amount, vat: null, total: amount };
  const vat = Math.round((amount * rate.percent) / 100);
  return { price: amount, vat: { percent: rate.percent, amount: vat }, total: amount + vat };
}

/** One line of what a plan costs: an interval, a currency, and its price, VAT and total. */
export interface PlanPriceRow {
  interval: 'month' | 'year';
  currency: 'ILS' | 'USD';
  lines: PriceLines;
}

const INTERVALS = ['month', 'year'] as const;
const CURRENCIES = ['ILS', 'USD'] as const;

/**
 * MUT-768 follow-up (Basel, 2026-11-30): what the accountant reads out at Take card, monthly and yearly. In the
 * billing country's currency with its VAT; before a country, each currency the plan sells in. List prices only:
 * the accountant's Checkout takes no offer (ADR-295).
 */
export function planPriceRowsOf(plan: BillingPlan, country: string | null, rate: VatRate | null): PlanPriceRow[] {
  const currencies = country ? [country === ISRAEL ? ('ILS' as const) : ('USD' as const)] : CURRENCIES;
  return INTERVALS.flatMap((interval) =>
    currencies.flatMap((currency) => {
      const pair = plan.catalog[currency];
      return pair ? [{ interval, currency, lines: priceLinesOf(pair[interval], country, rate) }] : [];
    }),
  );
}
