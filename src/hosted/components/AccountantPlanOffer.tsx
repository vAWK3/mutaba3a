/* eslint-disable react-refresh/only-export-components */
import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { ApiError, apiErrorReason, type AccountantPlanBilling, type ClientBooksSummary, type MeWithClientBooks } from '../api/client';
import { billingQuery, useStartAccountantCheckout } from '../data/billingQueries';
import { checkoutRouteOf, currencyOfCountry, paymentsClosedOf } from '../data/billingView';
import { usePaymentsClosed } from '../data/usePaymentsClosed';
import { Banner, BuyerChoice } from './billingParts';
import { countryName, countryOptions } from '../data/countries';
import { formatDecimal } from '../format/DecimalAmount';
import { countPublicPage, trackPortal } from '../analytics/portalAnalytics';
import { useMeOrNull } from '../session/me';
import { isAccountantRole } from '../pages/client-books/clientBooksRules';

/**
 * MUT-562 over MUT-565's contract (ADR-251): the Accountant plan's offer (SL6): the monthly price from GET /v1/billing
 * `accountantPlan.catalog` (in the chosen country's currency, both before one is picked), a country, who is buying (the
 * Subscribe step's own choice and rule, `BuyerChoice` + `checkoutRouteOf`), and Subscribe → Stripe Checkout
 * (`plan: 'accountant'`), back to `returnPath`. Subscribe stays off until a price shows. Shown only when the server sends the plan's fields.
 *
 * Counts (contract 2.8.0): `accountant_plan_offer_shown {place}` once per view, and `billing_checkout_started
 * {plan: 'accountant'}` when Checkout opens. `invite` is the public accept page, outside the signed-in shell where the
 * consent is read, so it counts the public pages' cookieless way (ADR-250, as `accountant_accepted`); the desk's places
 * use the consented tracker.
 */
/** MUT-1724: `billing` is You › Plan (the Billing drawer). */
export type PlanOfferPlace = 'invite' | 'client_books' | 'billing';

function countOffer(place: PlanOfferPlace): void {
  if (place === 'invite') countPublicPage({ event: 'accountant_plan_offer_shown', properties: { place } });
  else void trackPortal('accountant_plan_offer_shown', { place });
}

function countCheckout(place: PlanOfferPlace, currency: 'ILS' | 'USD'): void {
  const properties = { plan: 'accountant', interval: 'month', currency } as const;
  if (place === 'invite') countPublicPage({ event: 'billing_checkout_started', properties });
  else void trackPortal('billing_checkout_started', properties);
  rememberAccountantCheckout({ place, currency });
}

/**
 * MUT-1724: the Accountant Checkout that is leaving for Stripe, so its return (`?billing=true&checkout=success`) waits
 * for GET /v1/billing `accountantPlan` to cover (the profile `subscription` never shows this plan) and then counts
 * `accountant_plan_subscribed` once.
 */
export interface AccountantCheckoutMemory {
  place: PlanOfferPlace;
  currency: 'ILS' | 'USD';
}

const ACCOUNTANT_CHECKOUT_STORE = 'mtb3a.accountantCheckout';

function rememberAccountantCheckout(memory: AccountantCheckoutMemory): void {
  try {
    sessionStorage.setItem(ACCOUNTANT_CHECKOUT_STORE, JSON.stringify(memory));
  } catch {
    // Only the confirmation and its count read it; the plan itself never depends on it.
  }
}

/** Whether the Checkout returning now is the Accountant plan's (read, not taken). */
export function accountantCheckoutPending(): boolean {
  try {
    return sessionStorage.getItem(ACCOUNTANT_CHECKOUT_STORE) !== null;
  } catch {
    return false;
  }
}

/** Takes the memory: the confirmed return counts once. */
export function takeAccountantCheckout(): AccountantCheckoutMemory | null {
  try {
    const raw = sessionStorage.getItem(ACCOUNTANT_CHECKOUT_STORE);
    sessionStorage.removeItem(ACCOUNTANT_CHECKOUT_STORE);
    return raw ? (JSON.parse(raw) as AccountantCheckoutMemory) : null;
  } catch {
    return null;
  }
}

/** MUT-1724: GET /v1/billing's Accountant plan covers (ACTIVE or GRACE). */
export function accountantPlanCovers(billing: unknown): boolean {
  const state = (billing as { accountantPlan?: { state?: string } | null } | undefined)?.accountantPlan?.state;
  return state === 'ACTIVE' || state === 'GRACE';
}

/** The plan's state covers client books now (paid or retrying a payment). */
export function planCovers(summary: Pick<ClientBooksSummary, 'plan'> | undefined): boolean {
  return summary?.plan.state === 'ACTIVE' || summary?.plan.state === 'GRACE';
}

/** MUT-565's card rule: a cap, at it, and no plan covering. */
export function atFreeCap(summary: ClientBooksSummary | undefined): boolean {
  return summary !== undefined && summary.cap !== null && summary.count >= summary.cap && !planCovers(summary);
}

export function clientBooksOf(me: unknown): ClientBooksSummary | undefined {
  return (me as MeWithClientBooks | undefined)?.clientBooks;
}

/** A minor-unit price as a decimal string, two places (ILS and USD). */
const decimalOf = (minor: number) => `${Math.trunc(minor / 100)}.${String(Math.abs(minor % 100)).padStart(2, '0')}`;

/** What a refused Accountant Checkout tells the person: the Subscribe step's own copy where it has one. */
function checkoutRefusal(error: unknown): 'contactUs' | 'failed' {
  return error instanceof ApiError && apiErrorReason(error) === 'COUNTRY_NEEDS_BUSINESS' ? 'contactUs' : 'failed';
}

/**
 * MUT-787: on the desk the offer shows only to an account with the accountant role (`/v1/me` `user.roles`); a grant alone
 * never shows the plan. The invite page is public, outside the signed-in `/v1/me` context, and it is the accountant
 * context itself (the free books are used and Accept was refused), so its offer is not role-gated.
 */
export function AccountantPlanOffer({ returnPath, place }: { returnPath: string; place: PlanOfferPlace }) {
  const me = useMeOrNull();
  return place === 'invite' || isAccountantRole(me) ? <AccountantPlanOfferBody returnPath={returnPath} place={place} /> : null;
}

/** The sentence above the offer: it asks for the plan, so it waits while nobody can pay (ADR-811). */
export function AccountantPlanLead({ text, className }: { text: string; className?: string }) {
  return usePaymentsClosed() ? null : <p className={className}>{text}</p>;
}

function AccountantPlanOfferBody({ returnPath, place }: { returnPath: string; place: PlanOfferPlace }) {
  const { t, language } = useLanguage();
  const ids = useId();
  const billing = useQuery(billingQuery);
  const checkout = useStartAccountantCheckout();
  const [country, setCountry] = useState('');
  const [buyer, setBuyer] = useState<'person' | 'business'>('person');
  // Once per view: a re-render (a price arriving, a country picked) is the same view
  const counted = useRef(false);
  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    countOffer(place);
  }, [place]);
  const plan = (billing.data as { accountantPlan?: AccountantPlanBilling | null } | undefined)?.accountantPlan ?? null;
  const prices = plan
    ? (['ILS', 'USD'] as const)
        .filter((currency) => plan.catalog[currency] && (!country || currencyOfCountry(country) === currency))
        .map((currency) => formatDecimal(decimalOf(plan.catalog[currency]!.month), currency, language))
    : [];
  // The Subscribe step's rule (checkoutRouteOf): a person in a country we can't sell to individuals is asked to write
  const route = billing.data?.countries && country ? checkoutRouteOf(country, buyer, billing.data.countries) : null;
  const refusal = checkout.isError ? checkoutRefusal(checkout.error) : null;
  const contactUs = route === 'contact-us' || refusal === 'contactUs';
  // Subscribe waits for a price on screen (the catalog) and a country this buyer can pay from
  const canSubscribe = prices.length > 0 && country !== '' && route !== null && !contactUs && !checkout.isPending;
  // ADR-811: nothing to pick or press while nobody can pay.
  if (paymentsClosedOf(billing.data)) return place === 'billing' ? null : <p>{t('hosted.billing.openSoon')}</p>;
  return (
    <div className="hp-plan-offer" data-testid="accountant-plan-offer">
      <p className="hp-plan-offer-price">
        {t('hosted.accountantPlan.name')}
        {prices.length > 0 && <> · {t('hosted.accountantPlan.price', { price: prices.join(' / ') })}</>}
      </p>
      {billing.isError && (
        <p className="hp-field-error" role="alert">
          {t('hosted.accountantPlan.priceFailed')}{' '}
          <button type="button" className="hp-link-button press" onClick={() => void billing.refetch()}>
            {t('hosted.accountantPlan.retry')}
          </button>
        </p>
      )}
      <div className="hp-field">
        <label htmlFor={`${ids}-country`}>{t('hosted.accountantPlan.country')}</label>
        <Select id={`${ids}-country`} value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="">{t('hosted.accountantPlan.pickCountry')}</option>
          {countryOptions(language).map((option) => (
            <option key={option.code} value={option.code}>
              {option.name}
            </option>
          ))}
        </Select>
      </div>
      <BuyerChoice idPrefix={ids} value={buyer} onChange={setBuyer} consumerEverywhere={billing.data?.countries.consumerEverywhere === true} />
      {contactUs && country && <Banner tone="info" text={t('hosted.billing.subscribe.contactUs', { country: countryName(country, language) })} />}
      {refusal === 'failed' && (
        <p className="hp-field-error" role="alert">
          {t('hosted.accountantPlan.failed')}
        </p>
      )}
      <Button variant="primary" className="hp-block" disabled={!canSubscribe} aria-busy={checkout.isPending} onClick={() => checkout.mutate({ country, buyer, returnPath }, { onSuccess: () => countCheckout(place, currencyOfCountry(country)) })}>
        {t('hosted.accountantPlan.subscribe')}
      </Button>
    </div>
  );
}

/**
 * MUT-1724 (ADR-512 §13.3): You › Plan's Accountant plan: while it covers (ACTIVE or GRACE), one line, its name and
 * monthly price in the plan's currency ("Accountant · ₪0.00"); for an approved accountant without it, the offer;
 * otherwise nothing. Reads GET /v1/billing `accountantPlan`, which the server sends only with ACCOUNTANT_ACCESS on.
 */
export function AccountantPlanBilling({ plan, returnPath }: { plan: AccountantPlanBilling | null | undefined; returnPath: string }) {
  const { t, language } = useLanguage();
  const me = useMeOrNull();
  if (!plan) return null;
  if (plan.state === 'ACTIVE' || plan.state === 'GRACE') {
    const currency = plan.currency === 'USD' ? 'USD' : 'ILS';
    const price = plan.catalog[currency];
    return (
      <p className="hp-billing-fine" data-testid="accountant-plan-line">
        {price ? t('hosted.accountantPlan.line', { price: formatDecimal(decimalOf(price.month), currency, language) }) : t('hosted.plan.name.accountant')}
      </p>
    );
  }
  return isAccountantRole(me) ? <AccountantPlanOfferBody returnPath={returnPath} place="billing" /> : null;
}

