import { useEffect, useRef } from 'react';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { getLocale, useLanguage, useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { formatPlanPrice, launchSaving, RECOMMENDED_PLAN, yearlySaving, type PlanPeriod, type PublicPlan, type PublicPlanName } from '../../../lib/pricing/plans';
import { countPublicPage } from '../../analytics/portalAnalytics';
import type { SignupPick } from './signupPick';

/**
 * MUT-365: the plan picker under /signup's form. The prices are GET /v1/plans (the Stripe catalog, before VAT); the
 * page adds no VAT and says so in one line (Basel, 2026-12-07). The paid plan picked rides the sign-up as `wantedPlan`
 * and, after setup, opens Billing › Subscribe on it. No prices, no picker: the form works as before.
 */

const hasOffer = (plans: readonly PublicPlan[]) => plans.some((p) => p.launch !== null);

export function SignupPlans({ plans, pick, onPick }: { plans: readonly PublicPlan[]; pick: SignupPick; onPick: (pick: SignupPick) => void }) {
  const t = useT();
  const { language } = useLanguage();
  const offer = hasOffer(plans);
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    countPublicPage({ event: 'pricing_viewed', properties: { offer } });
  }, [offer]);

  const solo = plans.find((p) => p.plan === 'solo');
  const best = solo?.prices ? (solo.launch ? launchSaving(solo.prices[pick.currency], solo.launch.firstYear[pick.currency]) : yearlySaving(solo.prices[pick.currency])) : null;
  const launch = plans.find((p) => p.launch)?.launch ?? null;
  const showOffer = launch !== null && pick.period === 'year';
  const money = (minor: number) => formatPlanPrice(minor, pick.currency, language);

  const choosePeriod = (period: PlanPeriod) => {
    onPick({ ...pick, period });
    countPublicPage({ event: 'pricing_period_switched', properties: { period } });
  };
  const choosePlan = (plan: PublicPlanName) => {
    onPick({ ...pick, plan });
    countPublicPage({ event: 'pricing_plan_chosen', properties: { plan, period: pick.period, currency: pick.currency, offer: pick.period === 'year' && offer && plan !== 'starter' } });
  };

  return (
    <section className="hp-signup-plans" data-testid="signup-plans">
      {showOffer && (
        <p className="hp-signup-plans-offer">
          <strong>{t('hosted.signup.plans.offer', { percent: launch.percentOff })}</strong>{' '}
          <span>{t('hosted.signup.plans.until', { date: endDateOf(launch.endsAt, language) })}</span>
        </p>
      )}
      <div className="hp-signup-plans-switches">
        <SegmentedControl
          ariaLabel={t('hosted.signup.plans.period')}
          value={pick.period}
          onChange={choosePeriod}
          options={[
            { value: 'month', label: t('hosted.signup.plans.month') },
            { value: 'year', label: best ? `${t('hosted.signup.plans.year')} −${best.percent}%` : t('hosted.signup.plans.year') },
          ]}
        />
        <SegmentedControl
          ariaLabel={t('hosted.signup.plans.currency')}
          value={pick.currency}
          onChange={(currency) => onPick({ ...pick, currency })}
          options={[
            { value: 'ILS', label: '₪' },
            { value: 'USD', label: '$' },
          ]}
        />
      </div>
      <span id="signup-plans-label" className="sr-only">
        {t('hosted.signup.plans.label')}
      </span>
      <div className="hp-type-cards hp-signup-plans-rows" role="radiogroup" aria-labelledby="signup-plans-label">
        {plans.map((plan) => (
          <PlanChoice key={plan.plan} plan={plan} pick={pick} money={money} onChoose={choosePlan} />
        ))}
      </div>
      <p className="hp-field-hint">{t('hosted.signup.plans.vat')}</p>
    </section>
  );
}

function PlanChoice({ plan, pick, money, onChoose }: { plan: PublicPlan; pick: SignupPick; money: (minor: number) => string; onChoose: (plan: PublicPlanName) => void }) {
  const t = useT();
  const on = pick.plan === plan.plan;
  return (
    <label className={`hp-type-card hp-signup-plan ${on ? 'hp-type-card-on' : ''}`}>
      <input type="radio" name="signup-plan" value={plan.plan} checked={on} onChange={() => onChoose(plan.plan)} />
      <span className="hp-type-card-text">
        <span className="hp-signup-plan-head">
          <span className="hp-type-card-label">{t(`hosted.plan.name.${plan.plan}`)}</span>
          {plan.plan === RECOMMENDED_PLAN && <span className="hp-signup-plan-badge">{t('hosted.signup.plans.recommended')}</span>}
        </span>
        <PlanPrice plan={plan} pick={pick} money={money} />
        <LimitsLine plan={plan} />
      </span>
    </label>
  );
}

function PlanPrice({ plan, pick, money }: { plan: PublicPlan; pick: SignupPick; money: (minor: number) => string }) {
  const t = useT();
  if (!plan.prices) return <span className="hp-signup-plan-price">{t('hosted.signup.plans.free')}</span>;
  const pair = plan.prices[pick.currency];
  if (pick.period === 'month') {
    return (
      <span className="hp-signup-plan-price">
        <bdi>{money(pair.month)}</bdi> {t('hosted.signup.plans.perMonth')}
      </span>
    );
  }
  const first = plan.launch?.firstYear[pick.currency];
  const saving = first !== undefined ? launchSaving(pair, first) : yearlySaving(pair);
  return (
    <>
      <span className="hp-signup-plan-price">
        <bdi>{money(first ?? pair.year)}</bdi> {first !== undefined ? t('hosted.signup.plans.firstYear') : t('hosted.signup.plans.perYear')}
      </span>
      {saving && (
        <span className="hp-type-card-seed hp-signup-plan-saving">
          <s>{money(saving.full)}</s> · <span>{first !== undefined ? t('hosted.signup.plans.then', { price: money(pair.year) }) : t('hosted.signup.plans.save', { percent: saving.percent })}</span>
        </span>
      )}
    </>
  );
}

function LimitsLine({ plan }: { plan: PublicPlan }) {
  const t = useT();
  const tp = useTp();
  const { limits } = plan;
  const counts = [tp('hosted.billing.plans.businesses', limits.businesses)];
  if (limits.partners > 0) counts.push(tp('hosted.signup.plans.partners', limits.partners));
  if (limits.members > 0) counts.push(tp('hosted.signup.plans.members', limits.members));
  return (
    <span className="hp-type-card-seed">
      {t('hosted.billing.plans.limits', { businesses: counts.join(' · '), documents: tp('hosted.billing.plans.documents', limits.documentsPerMonth), scans: tp('hosted.billing.plans.scans', limits.scansPerMonth) })}
    </span>
  );
}

/** The offer's last day, in Israel's calendar (where the coupon's date is set). */
function endDateOf(endsAt: string, language: Parameters<typeof getLocale>[0]): string {
  return new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jerusalem' }).format(new Date(endsAt));
}
