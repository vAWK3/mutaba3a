import { useEffect, useRef } from 'react';
import { useLanguage, useT } from '../../lib/i18n/core';
import { pilotCohortOf, trackPilotEvent } from '../analytics/portalAnalytics';
import { useTp } from '../../lib/i18n/plural';
import type { BillingOverview } from '../api/client';
import { useLimitsLine } from '../data/billingPlans';
import { pilotCurrencyOf, pilotDaysLeftFloor, type BillingPilot } from '../data/pilot';
import type { UsageLine, UsageLines } from '../data/usageLines';
import { formatDay } from '../format/dates';
import { SUPPORT_EMAIL } from '../terms';
import { Amount } from './billingParts';
import { MeterRow } from './MeterRow';
import { sentence } from './billingText';

/**
 * MUT-753 (plan T2, design review 1A, 2A, 2B, 6A): the Pilot panel's body under its status: this month's limits,
 * the three plans with their price (Expected until MUT-761's catalog prices) and limits (from `pilot.plans`), one "Write to
 * us" link last. Minimal copy: numbers, labels, one action. Nothing here refuses or upsells (NOT in scope).
 */
export function PilotBilling({ billing, pilot, usage }: { billing: BillingOverview; pilot: BillingPilot; usage: UsageLines | null }) {
  const t = useT();
  usePilotOpenedEvents(pilot, usage);
  return (
    <>
      {usage && usage.lines.length > 0 && <PlanUsageLines usage={usage} titleId="hp-pilot-usage" />}
      {pilot.plans.length > 0 && <PilotPlans billing={billing} pilot={pilot} />}
      <div>
        <a className="hp-pilot-write" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('hosted.billing.pilot.mailSubject'))}`} onClick={() => trackPilotEvent('pilot_contact_tapped', { cohort: pilotCohortOf(pilot.cohort) })} data-testid="pilot-write-to-us">
          {t('hosted.billing.pilot.writeToUs')}
        </a>
      </div>
    </>
  );
}

/**
 * MUT-753 (plan T3), shared: a paid plan's usage lines, "12 of 250 documents" with a bar, butter from 90% (2B), the
 * partners each business may have, and when the month starts again. Each line reads as one sentence to a screen
 * reader; the number always shows beside its tone, so colour never carries the meaning alone.
 */
export function PlanUsageLines({ usage, titleId }: { usage: UsageLines; titleId: string }) {
  const t = useT();
  const tp = useTp();
  const { language } = useLanguage();
  return (
    <section className="hp-billing-plan" aria-labelledby={titleId} data-testid="plan-usage-lines">
      <h4 id={titleId} className="hp-starter-heading">
        {t('hosted.billing.usage.title')}
      </h4>
      <div className="hp-meter-rows">
        {usage.lines.map((line) => (
          <UsageLineRow key={line.key} line={line} />
        ))}
      </div>
      {usage.partnersPerBusiness !== null && <p className="hp-starter-fine">{tp('hosted.billing.pilot.partners', usage.partnersPerBusiness)}</p>}
      <p className="hp-starter-fine">{t('hosted.billing.usage.resets', { date: formatDay(usage.resetsOn, language) })}</p>
    </section>
  );
}

function UsageLineRow({ line }: { line: UsageLine }) {
  const t = useT();
  return <MeterRow testId={`usage-line-${line.key}`} name={t(`hosted.billing.usage.meter.${line.key}`)} used={line.used} cap={line.cap} tone={line.attention ? 'butter' : 'plain'} />;
}

function PilotPlans({ billing, pilot }: { billing: BillingOverview; pilot: BillingPilot }) {
  const t = useT();
  const { language } = useLanguage();
  const limits = useLimitsLine();
  const currency = pilotCurrencyOf(billing, pilot.plans);
  const ref = useSeenOnce(() => trackPilotEvent('pilot_plans_viewed', { cohort: pilotCohortOf(pilot.cohort) }));
  return (
    <section ref={ref} className="hp-billing-plan" aria-labelledby="hp-pilot-plans" data-testid="pilot-plans">
      <h4 id="hp-pilot-plans" className="hp-starter-heading">
        {t('hosted.billing.pilot.plansTitle')}
      </h4>
      <ul className="hp-pilot-plans">
        {pilot.plans.map((plan) => {
          const price = plan.expectedMonthly[currency];
          return (
            <li key={plan.plan} className="hp-pilot-plan" data-current={plan.plan === 'business' || undefined} data-testid={`pilot-plan-${plan.plan}`}>
              <span className="hp-pilot-plan-name">
                {t(`hosted.plan.name.${plan.plan}`)}
                {plan.plan === 'business' && <span className="hp-billing-chip hp-billing-chip-lavender">{t('hosted.billing.chip.pilot')}</span>}
              </span>
              {price !== null && (
                <span className="hp-pilot-plan-price">
                  {pilot.pricesExpected ? (
                    <>
                      <span className="hp-pilot-expected">{t('hosted.billing.pilot.expected')}</span>{' '}
                      {sentence(t, 'hosted.billing.plans.perMonth', { price: <Amount minor={price} currency={currency} language={language} /> })}
                    </>
                  ) : (
                    // MUT-761: the catalog's price, final, with the Subscribe step's own line.
                    <>
                      <Amount minor={price} currency={currency} language={language} /> {t('hosted.billing.subscribe.perMonth')}
                    </>
                  )}
                </span>
              )}
              <span className="hp-starter-fine">{limits(plan.limits)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * MUT-758 (ADR-298): once per opening of the panel, Billing opened with the days left (rounded down), and each usage
 * line at 90% or more (`limit`), each with the cohort (MUT-1663). A ref keeps it to once per mount (StrictMode runs effects twice).
 */
function usePilotOpenedEvents(pilot: BillingPilot, usage: UsageLines | null) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const cohort = pilotCohortOf(pilot.cohort);
    trackPilotEvent('pilot_billing_opened', { days_left: pilotDaysLeftFloor(pilot.endsAt, new Date()), cohort });
    for (const line of usage?.lines ?? []) if (line.attention) trackPilotEvent('pilot_usage_near_cap', { limit: line.key, cohort });
  }, [pilot.endsAt, pilot.cohort, usage]);
}

/** Calls `onSeen` once, the first time the element comes into view (on mount where IntersectionObserver is missing). */
function useSeenOnce(onSeen: () => void) {
  const ref = useRef<HTMLElement>(null);
  const seen = useRef(false);
  const callback = useRef(onSeen);
  useEffect(() => {
    callback.current = onSeen;
  });
  useEffect(() => {
    const el = ref.current;
    const fire = () => {
      if (seen.current) return;
      seen.current = true;
      callback.current();
    };
    if (!el || typeof IntersectionObserver === 'undefined') {
      fire();
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        fire();
        observer.disconnect();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return ref;
}

