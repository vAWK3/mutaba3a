import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useChooseActiveBusiness } from '../data/starterQueries';
import { Button } from '../../components/ui/Button';
import { useLanguage, useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { trackPlanEvent } from '../analytics/portalAnalytics';
import { api, type Me } from '../api/client';
import { BILLING_KEY } from '../data/billingQueries';
import type { ActiveBusinesses, StarterMeter, StarterUsage } from '../data/planUsage';
import { someBusinessOffers } from '../data/jurisdiction';
import { formatDay } from '../format/dates';
import { ME_KEY, useMe } from '../session/me';
import { useAccountDrawers } from '../shell/AccountDrawers';
import { MeterRow } from './MeterRow';
import { usePaymentsClosed } from '../data/usePaymentsClosed';
import { UpgradeToSolo } from './PlanLimitNotice';
import { useToast } from './Toast';
import { useShownName } from '../data/businessName';

/**
 * MUT-731 (ADR-284, wireframes 1, 3, 4): the free Starter plan's pieces. Billing's "This month" meters, the plan's
 * lines and the active business; the pick-your-business list (shared by the blocking dialog and Billing's Change);
 * and Continue free on Starter (the read-only banner after a cancel, and Billing).
 */



/** One meter: its name and "2 of 3" as the shared row (MUT-754), butter from 80%, and what is left under it (wireframe 1). */
export function UsageMeter({ meter }: { meter: StarterMeter }) {
  const t = useT();
  const near = meter.level !== 'ok';
  return (
    <MeterRow testId={`usage-${meter.meter}`} name={t(`hosted.billing.usage.meter.${meter.meter}`)} used={meter.used} cap={meter.limit} tone={near ? 'butter' : 'plain'} level={meter.level}>
      {near && (
        <p className="hp-plan-meter-left">
          <LeftLine meter={meter} />
        </p>
      )}
    </MeterRow>
  );
}

/** "1 document left this month" / "No documents left this month". */
export function LeftLine({ meter }: { meter: Pick<StarterMeter, 'meter' | 'left'> }): string {
  const t = useT();
  const tp = useTp();
  if (meter.left <= 0) return t(meter.meter === 'documents' ? 'hosted.billing.usage.documentsUsedUp' : 'hosted.billing.usage.scansUsedUp');
  return tp(meter.meter === 'documents' ? 'hosted.billing.usage.documentsLeft' : 'hosted.billing.usage.scansLeft', meter.left);
}

/** Billing's Starter body: this month's meters (Upgrade from 90%), the plan's lines, and the active business. */
export function StarterBilling({ usage, activeBusinesses, canUpgrade, onChangeActive }: { usage: StarterUsage; activeBusinesses: ActiveBusinesses | null; canUpgrade: boolean; onChangeActive: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const me = useMe();
  const nudge = [usage.documents, usage.scans].some((m) => m.level === 'nudge' || m.level === 'at_cap');
  return (
    <>
      <section className="hp-billing-plan" aria-labelledby="hp-starter-usage">
        <h4 id="hp-starter-usage" className="hp-starter-heading">
          {t('hosted.billing.usage.title')}
        </h4>
        <div className="hp-meter-rows">
          <UsageMeter meter={usage.documents} />
          <UsageMeter meter={usage.scans} />
        </div>
        <p className="hp-starter-fine">{t('hosted.billing.usage.resets', { date: formatDay(usage.resetsOn, language) })}</p>
        {nudge && canUpgrade && (
          <div>
            <UpgradeToSolo size="sm" />
          </div>
        )}
      </section>
      <section className="hp-billing-plan" aria-labelledby="hp-starter-plan">
        <h4 id="hp-starter-plan" className="hp-starter-heading">
          {t('hosted.plan.name.starter')}
        </h4>
        <p className="hp-starter-fine">{t('hosted.plan.starter.includes')}</p>
        <p className="hp-starter-fine">{t('hosted.plan.starter.monthly')}</p>
        {someBusinessOffers(me, 'CLEARANCE') && <p className="hp-starter-fine">{t('hosted.plan.starter.taxAuthority')}</p>}
      </section>
      {activeBusinesses && <ActiveBusinessRows activeBusinesses={activeBusinesses} onChange={onChangeActive} />}
    </>
  );
}

function ActiveBusinessRows({ activeBusinesses, onChange }: { activeBusinesses: ActiveBusinesses; onChange: () => void }) {
  const bizName = useShownName();
  const t = useT();
  const { profiles } = useMe();
  const nameOf = (id: string) => bizName(profiles.find((p) => p.id === id) ?? { name: '' });
  return (
    <section className="hp-billing-plan hp-billing-profiles" aria-labelledby="hp-starter-active">
      <h4 id="hp-starter-active">{t('hosted.billing.starter.activeBusiness')}</h4>
      <ul>
        {activeBusinesses.active.map((id) => (
          <li key={id}>
            <bdi className="hp-starter-active-name">{nameOf(id)}</bdi>
            <button type="button" className="hp-link-button" onClick={onChange}>
              {t('hosted.billing.starter.changeActive')}
            </button>
          </li>
        ))}
        {activeBusinesses.readOnly.map((id) => (
          <li key={id}>
            <bdi>{nameOf(id)}</bdi>
            <span className="hp-billing-chip hp-billing-chip-rose">{t('hosted.billing.chip.readOnly')}</span>
          </li>
        ))}
        {activeBusinesses.active.length === 0 && (
          <li>
            <button type="button" className="hp-link-button" onClick={onChange}>
              {t('hosted.billing.pickActive.choose')}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

/**
 * Wireframe 3: one radio per business, nothing chosen first (Basel Q5), then "Keep ‹name› active". `onDone` after the
 * server agreed. `idle` labels the button before a choice.
 */
export function PickActiveBusiness({ businesses, onDone, titleId }: { businesses: Me['profiles']; onDone?: () => void; titleId: string }) {
  const bizName = useShownName();
  const t = useT();
  const groupId = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const choose = useChooseActiveBusiness();
  const chosen = businesses.find((b) => b.id === picked) ?? null;
  return (
    <div className="hp-pick-business">
      <p>{t('hosted.billing.pickActive.body')}</p>
      <div className="hp-pick-list" role="radiogroup" aria-labelledby={titleId}>
        {businesses.map((b) => (
          <label key={b.id} className="hp-pick-row" data-testid="pick-business">
            <input type="radio" name={groupId} value={b.id} checked={picked === b.id} onChange={() => setPicked(b.id)} />
            <bdi className="hp-pick-name">{bizName(b)}</bdi>
          </label>
        ))}
      </div>
      <p className="hp-starter-fine">
        {t('hosted.billing.pickActive.personal')} {t('hosted.billing.pickActive.later')}
      </p>
      {choose.isError && (
        <p className="hp-field-error" role="alert">
          {t('hosted.billing.states.loadFailed')}
        </p>
      )}
      <div className="hp-pick-actions">
        <SeePlans />
        <Button
          variant="primary"
          disabled={!chosen}
          isLoading={choose.isPending}
          keepLabelWhileLoading
          data-testid="pick-business-confirm"
          onClick={() => chosen && choose.mutate(chosen.id, { onSuccess: () => onDone?.() })}
        >
          {chosen ? t('hosted.billing.pickActive.confirm', { name: bizName(chosen) }) : t('hosted.billing.pickActive.choose')}
        </Button>
      </div>
    </div>
  );
}

/**
 * Basel (13554 #6): "See plans" on the pick screen (Business keeps 3); Upgrade to Solo everywhere else. It opens
 * Billing's Subscribe step (MUT-705's plan picker replaces it); the blocking dialog steps aside while that is open.
 */
function SeePlans() {
  const t = useT();
  const drawers = useAccountDrawers();
  if (usePaymentsClosed()) return null;
  return (
    <button type="button" className="hp-link-button" onClick={() => drawers.openBilling('subscribe')}>
      {t('hosted.billing.starter.seePlans')}
    </button>
  );
}

/**
 * Wireframe 4: "Continue free on Starter" after a cancel. With one business the toast says so; with more the
 * blocking pick dialog follows on its own (/v1/me says mustChoose).
 */
export function ContinueFreeOnStarter({ size, variant = 'secondary' }: { size?: 'sm'; variant?: 'primary' | 'secondary' }) {
  const t = useT();
  const toast = useToast();
  const queryClient = useQueryClient();
  const choose = useMutation({
    mutationFn: () => api.chooseStarter(),
    onSuccess: async () => {
      trackPlanEvent('starter_continue_chosen');
      await Promise.all([queryClient.invalidateQueries({ queryKey: ME_KEY }), queryClient.invalidateQueries({ queryKey: BILLING_KEY })]);
      const me = queryClient.getQueryData<Me>(ME_KEY);
      if (!me?.plan?.businesses?.mustChoose) toast(t('hosted.billing.starter.chosen'), { tone: 'info' });
    },
  });
  return (
    <Button variant={variant} size={size} isLoading={choose.isPending} keepLabelWhileLoading onClick={() => choose.mutate()} data-testid="continue-starter">
      {t('hosted.lapse.continueStarter')}
    </Button>
  );
}
