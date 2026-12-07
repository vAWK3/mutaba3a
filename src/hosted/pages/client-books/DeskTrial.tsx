import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Switch } from '../../../components/ui/Switch';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Schemas } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { Amount } from '../../components/billingParts';
import { mapDeskError, type DeskBanner } from '../../components/accountantErrors';
import { ProfileBanner } from '../../components/ProfileBanner';
import { useAttemptKey } from '../../data/attemptKey';
import { useChangeTrial } from '../../data/accountantCustomersQueries';
import { planPriceRowsOf } from '../../data/billingPlans';
import { billingQuery } from '../../data/billingQueries';
import { formatDay, trialLastDayOf, trialTodayOf } from '../../format/dates';
import { trialBadgeOf, type DeskTrial } from './deskRules';

/**
 * MUT-1353 (epic MUT-1351, ADR-469, wireframe A "One form"): the accountant's trial on the desk.
 *
 *   TrialFields   Add client's trial section: a switch that starts on, the plan after the pilot (no preselection,
 *                 VAT-exclusive monthly prices), the days at the cap, and the last day as it is typed.
 *   TrialBadge    the desk row's "Trial until <date>", butter "Trial ends in N days" in the last week.
 *   TrialSummary  the customer drawer's trial, with Change length in place (days from the first day, up to the cap).
 */
export type TrialPolicy = NonNullable<Schemas['ProvisionedCustomers']['trialPolicy']>;
export type TrialPlan = 'SOLO' | 'BUSINESS' | 'FIRM';
const PLANS: readonly TrialPlan[] = ['SOLO', 'BUSINESS', 'FIRM'];

export interface TrialValue {
  on: boolean;
  /** The field's text, so a half-typed number stays as typed. */
  days: string;
  plan: TrialPlan | null;
}

/** Q3 (Basel): on by default, at the cap; after the pilot no plan is chosen for the accountant (T16). */
export function initialTrial(policy: TrialPolicy): TrialValue {
  return { on: true, days: String(policy.maxDays), plan: policy.phase === 'pilot' ? 'BUSINESS' : null };
}

export type TrialFieldError = { field: 'days'; max: number } | { field: 'plan' } | null;

/** The section's own checks before Add: 1..cap whole days, and a plan after the pilot. */
export function checkTrial(policy: TrialPolicy, value: TrialValue): TrialFieldError {
  if (!value.on) return null;
  if (policy.phase === 'after' && !value.plan) return { field: 'plan' };
  const days = Number(value.days);
  if (!Number.isInteger(days) || days < 1 || days > policy.maxDays) return { field: 'days', max: policy.maxDays };
  return null;
}

/** The request's `trial`, or undefined when it is off. In the pilot the plan is left out (always Business). */
export function trialRequestOf(policy: TrialPolicy, value: TrialValue): Schemas['ProvisionCustomerRequest']['trial'] {
  if (!value.on) return undefined;
  return policy.phase === 'pilot' ? { days: Number(value.days) } : { days: Number(value.days), plan: value.plan! };
}

const planKey = (plan: string) => `hosted.plan.name.${plan.toLowerCase()}`;

function useMonthlyPrice(country: string) {
  const billing = useQuery(billingQuery).data;
  return (plan: TrialPlan) => {
    const priced = billing?.plans?.find((p) => p.plan === plan.toLowerCase());
    // VAT-exclusive (ADR-467): no rate passed, so the line is the list price.
    return priced ? (planPriceRowsOf(priced, country, null).find((row) => row.interval === 'month') ?? null) : null;
  };
}

export function TrialFields({ idPrefix, policy, value, error, country, onChange }: { idPrefix: string; policy: TrialPolicy; value: TrialValue; error: TrialFieldError; country: string; onChange: (value: TrialValue) => void }) {
  const { t, language } = useLanguage();
  const priceOf = useMonthlyPrice(country);
  const labelId = `${idPrefix}-trial-label`;
  const daysId = `${idPrefix}-trial-days`;
  const days = Number(value.days);
  const valid = Number.isInteger(days) && days >= 1 && days <= policy.maxDays;
  const lastDay = valid ? trialLastDayOf(trialTodayOf(), days) : null;
  return (
    <fieldset className="hp-desk-trial">
      <div className="hp-desk-trial-head">
        <span id={labelId} className="form-label">
          {policy.phase === 'pilot' ? t('hosted.desk.trial.titlePlan', { plan: t(planKey('BUSINESS')) }) : t('hosted.desk.trial.title')}
        </span>
        <Switch checked={value.on} labelledBy={labelId} onChange={(on) => onChange({ ...value, on })} />
      </div>
      {value.on && (
        <>
          {policy.phase === 'after' && (
            <div className="form-group" role="radiogroup" aria-label={t('hosted.desk.trial.plan')} aria-describedby={error?.field === 'plan' ? `${idPrefix}-trial-plan-error` : undefined}>
              <span className="form-label">{t('hosted.desk.trial.plan')}</span>
              {PLANS.map((plan) => {
                const price = priceOf(plan);
                return (
                  <label key={plan} className="hp-desk-trial-plan">
                    <input type="radio" name={`${idPrefix}-trial-plan`} value={plan} checked={value.plan === plan} onChange={() => onChange({ ...value, plan })} />
                    <span>{t(planKey(plan))}</span>
                    {price && <PerMonth minor={price.lines.price} currency={price.currency} />}
                  </label>
                );
              })}
              <p className="hp-muted">{t('hosted.signup.plans.vat')}</p>
              {error?.field === 'plan' && (
                <p className="form-error" id={`${idPrefix}-trial-plan-error`}>
                  {t('hosted.desk.trial.errors.plan')}
                </p>
              )}
            </div>
          )}
          <div className="form-group">
            <label className="form-label" htmlFor={daysId}>
              {t('hosted.desk.trial.days')}
            </label>
            <input
              id={daysId}
              className="input hp-desk-trial-days"
              inputMode="numeric"
              dir="ltr"
              value={value.days}
              aria-invalid={error?.field === 'days' || undefined}
              aria-describedby={`${daysId}-hint`}
              onChange={(event) => onChange({ ...value, days: event.target.value.replace(/[^0-9]/g, '') })}
            />
            <p id={`${daysId}-hint`} className={error?.field === 'days' ? 'form-error' : 'hp-muted'}>
              {error?.field === 'days' ? t('hosted.desk.trial.errors.range', { max: String(error.max) }) : t('hosted.desk.trial.upTo', { max: String(policy.maxDays) })}
            </p>
            <p className="hp-muted" aria-live="polite">
              {lastDay ? t('hosted.desk.trial.endsOn', { date: formatDay(lastDay, language) }) : ''}
            </p>
          </div>
        </>
      )}
    </fieldset>
  );
}

const SLOT = '\u0000';

/** "{price} a month" with the amount as an `Amount` (bdi), in any word order. */
function PerMonth({ minor, currency }: { minor: number; currency: 'ILS' | 'USD' }) {
  const { t, language } = useLanguage();
  const [before = '', after = ''] = t('hosted.desk.trial.perMonth', { price: SLOT }).split(SLOT);
  return (
    <span className="hp-muted">
      {before}
      <Amount minor={minor} currency={currency} language={language} />
      {after}
    </span>
  );
}

export function TrialBadge({ trial }: { trial: DeskTrial | null | undefined }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const badge = trialBadgeOf(trial, trialTodayOf());
  if (!trial || !badge) return null;
  if (badge.kind === 'until') {
    return (
      <Badge variant="info" size="sm" className="hp-desk-trial-badge">
        {t('hosted.desk.trial.until', { date: formatDay(trial.lastDay, language) })}
      </Badge>
    );
  }
  return (
    <Badge variant="warning" size="sm" className="hp-desk-trial-badge">
      {badge.daysLeft === 0 ? t('hosted.desk.trial.endsToday') : tp('hosted.desk.trial.endsIn', badge.daysLeft)}
    </Badge>
  );
}

/** The customer drawer's trial. Change length only while `changeable` (closed window or other cover: no action). */
export function TrialSummary({ userId, trial }: { userId: string; trial: DeskTrial }) {
  const { t, language } = useLanguage();
  const change = useChangeTrial();
  const attempt = useAttemptKey();
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(String(trial.days));
  const [banner, setBanner] = useState<DeskBanner | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const today = trialTodayOf();
  const typed = Number(days);
  // The last day can't move before today.
  const minDays = Math.max(1, daysToToday(trial.startDay, today));
  const valid = Number.isInteger(typed) && typed >= minDays && typed <= trial.maxDays;
  const lastDay = valid ? trialLastDayOf(trial.startDay, typed) : null;

  const save = async () => {
    if (!valid) {
      setFieldError(typed > trial.maxDays || !Number.isInteger(typed) || typed < 1 ? t('hosted.desk.trial.errors.range', { max: String(trial.maxDays) }) : t('hosted.desk.trial.errors.min', { min: String(minDays) }));
      return;
    }
    setFieldError(null);
    setBanner(null);
    try {
      const changed = await change.mutateAsync({ userId, days: typed, idempotencyKey: attempt.keyFor({ userId, days: typed }) });
      attempt.succeeded();
      if (changed) void trackPortal('desk_trial_changed', { phase: changed.phase, days: changed.days });
      setOpen(false);
    } catch (error) {
      setBanner(mapDeskError(error).banner);
    }
  };

  return (
    <section className="hp-desk-trial-summary" aria-label={t('hosted.desk.trial.title')}>
      {banner && <ProfileBanner banner={banner} />}
      <p>
        <strong>{t('hosted.desk.trial.titlePlan', { plan: t(planKey(trial.tier)) })}</strong>
        <br />
        <span className="hp-muted">{t('hosted.desk.trial.until', { date: formatDay(trial.lastDay, language) })}</span>
      </p>
      {trial.changeable && !open && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
          {t('hosted.desk.trial.change')}
        </Button>
      )}
      {trial.changeable && open && (
        <div className="hp-confirm hp-confirm-inline" role="group" aria-label={t('hosted.desk.trial.change')}>
          <label className="form-label" htmlFor={fieldId}>
            {t('hosted.desk.trial.days')}
          </label>
          <input
            id={fieldId}
            className="input hp-desk-trial-days"
            inputMode="numeric"
            dir="ltr"
            autoFocus
            value={days}
            aria-invalid={fieldError !== null || undefined}
            aria-describedby={`${fieldId}-hint`}
            onChange={(event) => setDays(event.target.value.replace(/[^0-9]/g, ''))}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                setOpen(false);
              }
            }}
          />
          <p id={`${fieldId}-hint`} className={fieldError ? 'form-error' : 'hp-muted'}>
            {fieldError ?? t('hosted.desk.trial.upToStarted', { max: String(trial.maxDays), date: formatDay(trial.startDay, language) })}
          </p>
          <p className="hp-muted" aria-live="polite">
            {lastDay ? t('hosted.desk.trial.endsOn', { date: formatDay(lastDay, language) }) : ''}
          </p>
          <div className="hp-confirm-actions">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" onClick={() => void save()} isLoading={change.isPending}>
              {change.isPending ? t('hosted.desk.trial.saving') : t('hosted.desk.trial.save')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Days from the trial's first day to today, both counted: the fewest a change can keep (its last day can't be before today). */
function daysToToday(startDay: string, today: string): number {
  const at = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y!, m! - 1, d!);
  };
  return Math.round((at(today) - at(startDay)) / 86_400_000) + 1;
}
