import { useEffect, useId, useRef, useState } from 'react';
import { getLocale, useLanguage, useT } from '../../../lib/i18n';
import { useTp } from '../../../lib/i18n/plural';
import { portalHandoffLanguage } from '../../../lib/i18n/languages';
import { withVisitAcquisition } from '../signupDoor';
import { useInView } from '../../../hooks/useInView';
import {
  firstCurrency,
  formatPlanPrice,
  launchSaving,
  PAID_PLAN,
  visitorTimeZone,
  yearlySaving,
  type PlanCurrency,
  type PlanPeriod,
  type PublicPlan,
  type Saving,
} from '../../../lib/pricing/plans';
import { captureLandingEvent } from '../analytics/landingAnalytics';
import './PricingSection.css';

/** The launch offer's last day is told in Israel's time, where the coupon's end is set (ADR-340 d3). */
const OFFER_TIME_ZONE = 'Asia/Jerusalem';
const CURRENCY_SIGNS: Record<PlanCurrency, string> = { ILS: '₪', USD: '$' };

interface Shown {
  amount: number;
  per: 'perMonth' | 'perYear' | 'firstYear';
  saving: Saving | null;
  /** The yearly list price after a launch first year. */
  after: number | null;
}

function shownPrice(plan: PublicPlan, period: PlanPeriod, currency: PlanCurrency): Shown | null {
  if (!plan.prices) return null;
  const pair = plan.prices[currency];
  if (period === 'month') return { amount: pair.month, per: 'perMonth', saving: null, after: null };
  if (plan.launch) return { amount: plan.launch.firstYear[currency], per: 'firstYear', saving: launchSaving(pair, plan.launch.firstYear[currency]), after: pair.year };
  return { amount: pair.year, per: 'perYear', saving: yearlySaving(pair), after: null };
}

function Segmented<T extends string>({ label, name, value, options, onChange }: { label: string; name: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="landing-pricing-switch">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label key={o.value} className="landing-pricing-switch-option">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * MUT-365, MUT-2630 (wireframe A): free Starter and the one paid price, per business; Yearly first, and while it runs
 * the launch offer's first year and the price after it. Every amount comes from GET /v1/plans; the page never adds VAT
 * and names it once. A choice opens the portal's /choose-plan; no buttons while signup is closed.
 */
export function PricingSection({ plans, portalUrl, signupUrl }: { plans: readonly PublicPlan[]; portalUrl: string; signupUrl: string | null }) {
  const t = useT();
  const tp = useTp();
  const { language } = useLanguage();
  const name = useId();
  const [period, setPeriod] = useState<PlanPeriod>('year');
  const [currency, setCurrency] = useState<PlanCurrency>(() => firstCurrency(visitorTimeZone()));
  const sectionRef = useRef<HTMLElement>(null);
  const seen = useInView(sectionRef) === true;
  const launch = plans.find((p) => p.launch)?.launch ?? null;
  const offerShown = period === 'year' && launch !== null;
  const counted = useRef(false);

  useEffect(() => {
    if (!seen || counted.current) return;
    counted.current = true;
    captureLandingEvent('pricing_viewed', { offer: offerShown });
  }, [seen, offerShown]);

  const price = (minor: number) => formatPlanPrice(minor, currency, language);
  const pickPeriod = (next: PlanPeriod) => {
    setPeriod(next);
    captureLandingEvent('pricing_period_switched', { period: next });
  };
  const chosen = (plan: PublicPlan['plan']) => () => captureLandingEvent('pricing_plan_chosen', { plan, period, currency, offer: offerShown });
  const lang = portalHandoffLanguage(language);
  const endDate = launch ? new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long', year: 'numeric', timeZone: OFFER_TIME_ZONE }).format(new Date(launch.endsAt)) : '';

  return (
    <section ref={sectionRef} data-part="pricing" aria-labelledby="pricing-title" className="landing-section landing-pricing">
      <div className="landing-container">
        <h2 id="pricing-title" className="landing-section-headline">
          {t('landing.pricing.title')}
        </h2>
        <p className="landing-pricing-personal">{t('landing.pricing.personal')}</p>
        {offerShown && launch && (
          <p className="landing-pricing-offer">
            <strong>{t('landing.pricing.offer', { percent: launch.percentOff })}</strong>
            <span>{t('landing.pricing.until', { date: endDate })}</span>
          </p>
        )}
        <div className="landing-pricing-switches">
          <Segmented
            label={t('landing.pricing.periodLabel')}
            name={`${name}-period`}
            value={period}
            onChange={pickPeriod}
            options={[
              { value: 'month', label: t('landing.pricing.month') },
              { value: 'year', label: t('landing.pricing.year') },
            ]}
          />
          <Segmented
            label={t('landing.pricing.currencyLabel')}
            name={`${name}-currency`}
            value={currency}
            onChange={setCurrency}
            options={(['ILS', 'USD'] as const).map((c) => ({ value: c, label: CURRENCY_SIGNS[c] }))}
          />
        </div>
        <div className="landing-pricing-cards">
          {plans.map((plan) => {
            const shown = shownPrice(plan, period, currency);
            const paid = plan.plan === PAID_PLAN;
            const planName = t(`landing.pricing.plans.${plan.plan}`);
            // MUT-2266: a paid plan's link carries the visit's acquisition too (signupUrl already does)
            const href = !paid ? signupUrl : signupUrl && withVisitAcquisition(`${portalUrl}/choose-plan?plan=${plan.plan}&period=${period}&lang=${lang}`, { from: 'home' }, language);
            const { limits } = plan;
            const monthFree = shown?.per === 'perYear' && plan.prices !== null && plan.prices[currency].month * 11 === shown.amount;
            return (
              <article key={plan.plan} className={`landing-pricing-card${paid ? ' landing-pricing-card--recommended' : ''}`}>
                <div className="landing-pricing-card-head">
                  <h3>{planName}</h3>
                  {paid && <span className="landing-chip landing-pricing-recommended">{t('landing.pricing.perBusiness')}</span>}
                </div>
                <div className="landing-pricing-price">
                  <p className="landing-pricing-amount">
                    <bdi>{shown ? price(shown.amount) : t('landing.pricing.free')}</bdi>
                    {shown && <span className="landing-pricing-per">{t(`landing.pricing.${shown.per}`)}</span>}
                  </p>
                  {monthFree && plan.prices && <p className="landing-pricing-after">{t('landing.pricing.monthFree', { price: price(plan.prices[currency].month) })}</p>}
                  {shown?.after != null && <p className="landing-pricing-after">{t('landing.pricing.then', { price: price(shown.after) })}</p>}
                </div>
                <ul className="landing-pricing-limits">
                  {paid ? (
                    <>
                      <li>{tp('landing.pricing.limits.documents', limits.documentsPerMonth)}</li>
                      <li>{tp('landing.pricing.limits.receipts', limits.scansPerMonth)}</li>
                      {limits.aiReadsPerMonth > 0 && <li>{tp('landing.pricing.limits.aiReads', limits.aiReadsPerMonth)}</li>}
                      {limits.emailReceiptsPerMonth > 0 && <li>{tp('landing.pricing.limits.emailReceipts', limits.emailReceiptsPerMonth)}</li>}
                      {limits.accountantMessagesPerMonth > 0 && <li>{tp('landing.pricing.limits.accountantMessages', limits.accountantMessagesPerMonth)}</li>}
                      {limits.partners > 0 && <li>{tp('landing.pricing.limits.partners', limits.partners)}</li>}
                      {limits.members > 0 && <li>{tp('landing.pricing.limits.staff', limits.members)}</li>}
                      <li>{t('landing.pricing.accountantFree')}</li>
                    </>
                  ) : (
                    <>
                      <li>{t('landing.pricing.oneBusiness')}</li>
                      <li>{tp('landing.pricing.limits.documents', limits.documentsPerMonth)}</li>
                      <li>{tp('landing.pricing.limits.scans', limits.scansPerMonth)}</li>
                    </>
                  )}
                </ul>
                {href && (
                  <a className={`landing-pricing-cta${paid ? ' landing-pricing-cta--primary' : ''}`} href={href} target="_blank" rel="noopener noreferrer" onClick={chosen(plan.plan)}>
                    {paid ? t('landing.pricing.choose', { plan: planName }) : t('landing.pricing.startFree')}
                  </a>
                )}
              </article>
            );
          })}
        </div>
        <p className="landing-pricing-vat">
          {t('landing.pricing.monthlyLimits')} {t('landing.pricing.vat')}
        </p>
      </div>
    </section>
  );
}
