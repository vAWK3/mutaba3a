import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLanguage, useT } from '../../lib/i18n/core';
import { Button } from '../../components/ui/Button';
import type { BillingOffer, HostedProfile } from '../api/client';
import { billingQuery } from '../data/billingQueries';
import { businessBillsQuery } from '../data/businessBillQueries';
import { billPageUrl, buyPlanUrl, trackBillOpened } from '../pages/profile/billPage';
import { eligibleOfferOf, isSellable, paymentsClosedOf } from '../data/billingView';
import { usePaymentsClosed } from '../data/usePaymentsClosed';
import { lapseNoticeOf, type LapseNotice } from '../data/trialPrompt';
import { billingStarterOf } from '../data/planUsage';
import { formatInstant } from '../format/dates';
import { someBusinessOffers } from '../data/jurisdiction';
import { useMe } from '../session/me';
import { useAccountDrawers } from '../shell/AccountDrawers';
import { useProfileDrawers } from '../shell/ProfileDrawers';
import { trackPortal } from '../analytics/portalAnalytics';
import { ErrorIcon, LockIcon } from '../../components/icons/generated';
import { OfferTopLine } from './OfferTopLine';
import { ContinueFreeOnStarter } from './StarterPlan';

/**
 * MUT-361 (ADR-181): what the portal shows when the open profile's plan isn't running. `LapseBanner` sits above every
 * page of the profile: a failed payment (GRACE) or read-only, and on the You page only, LOCKED (MUT-425). `LockedScreen`
 * replaces every other page on a LOCKED profile:
 * Subscribe and Download my records, nothing else (the server refuses the rest anyway). Both offer Subscribe only
 * where a payment of this person's would cover the profile (`coveredProfileIds`, TD-193): anyone else is told to
 * ask the profile's creator. Every action opens a drawer the shell already has: Billing, or Your data.
 */

type Coverage = { covered: boolean; sellable: boolean; /** ADR-811: nobody can pay now, so nothing here says "subscribe". */ closed: boolean; offer: BillingOffer | null; continueFree: boolean };

/**
 * Whether this person's payment would cover the profile, whether a price can be bought, and the launch offer they'd
 * get (MUT-525): null while unknown.
 */
function useCoverage(profileId: string): Coverage | null {
  const billing = useQuery(billingQuery);
  if (!billing.data) return null;
  // A server older than MUT-362 sends no list: then nobody's payment is known to cover it, so no Subscribe.
  return {
    covered: (billing.data.coveredProfileIds ?? []).includes(profileId),
    sellable: isSellable(billing.data),
    closed: paymentsClosedOf(billing.data),
    offer: eligibleOfferOf(billing.data),
    // MUT-731: a server older than 1.145.0, or Starter off, sends no `starter`: no Continue free.
    continueFree: billingStarterOf(billing.data)?.canContinueFree === true,
  };
}

/** MUT-525 DD13: the offer's line above Subscribe, only where Subscribe itself opens the Subscribe step. */
function OfferAboveSubscribe({ coverage }: { coverage: Coverage | null }) {
  return coverage?.covered && coverage.sellable && coverage.offer ? <OfferTopLine offer={coverage.offer} /> : null;
}

export function LapseBanner({ profile }: { profile: HostedProfile }) {
  const notice = lapseNoticeOf(useMe(), profile);
  if (!notice) return null;
  // A LOCKED profile's pages are the locked screen; only the You page gets through it (MUT-425 eng E1), under this
  if (notice.kind === 'locked') return <LockedNote profile={profile} />;
  if (notice.kind === 'read-only' && notice.detailsDue) return <DetailsDueNote key={profile.id} profile={profile} />;
  return <LapseNote profile={profile} notice={notice} />;
}

/** MUT-425 (eng D7): the locked screen's words and actions as a banner, above the You page of a locked profile. */
function LockedNote({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const drawers = useAccountDrawers();
  const coverage = useCoverage(profile.id);
  const theirs = coverage !== null && !coverage.covered;
  return (
    <section className="hp-banner hp-banner-info hp-lapse-banner" aria-label={t('hosted.billing.gate.label')}>
      <LockIcon className="hp-banner-icon" />
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{t(coverage?.closed ? 'hosted.billing.gate.readOnlyEndedTitle' : 'hosted.billing.gate.lockedTitle')}</p>
        {!coverage?.closed && <p>{t(theirs ? 'hosted.billing.gate.lockedNotYours' : 'hosted.billing.gate.lockedBody')}</p>}
        <OfferAboveSubscribe coverage={coverage} />
        <div className="hp-lapse-banner-actions">
          <SubscribeAction coverage={coverage} size="sm" />
          <Button variant="secondary" size="sm" onClick={drawers.openYourData}>
            {t('hosted.billing.gate.download')}
          </Button>
        </div>
      </div>
    </section>
  );
}

function LapseNote({ profile, notice }: { profile: HostedProfile; notice: Exclude<LapseNotice, { kind: 'locked' }> }) {
  const t = useT();
  const { language } = useLanguage();
  const drawers = useAccountDrawers();
  const coverage = useCoverage(profile.id);
  // MUT-2630: a business billed on its own says where it is bought, whatever made it read-only.
  const bill = useQuery(businessBillsQuery).data?.items.find((b) => b.profileId === profile.id);

  if (bill?.billPage && notice.kind !== 'paused') return <BillPageNote profileId={profile.id} bought={bill.line !== undefined} />;

  if (notice.kind === 'grace') {
    return (
      <section className="hp-banner hp-banner-warning hp-lapse-banner" aria-label={t('hosted.billing.gate.label')}>
        <ErrorIcon className="hp-banner-icon" />
        <div className="hp-lapse-banner-body">
          <p className="hp-lapse-banner-title">{t('hosted.billing.gate.graceTitle')}</p>
          {!coverage?.closed && <p>{t('hosted.billing.gate.graceBody')}</p>}
          {coverage?.covered !== false && (
            <div className="hp-lapse-banner-actions">
              <button type="button" className="hp-link-button" onClick={() => drawers.openBilling()}>
                {t(coverage?.closed ? 'hosted.billing.title' : 'hosted.billing.gate.updateCard')}
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  if (notice.kind === 'paused') return <PausedNote notice={notice} resumable={coverage?.covered !== false && !coverage?.closed} />;
  // MUT-2813: whoever pays got the bill's link above; anyone else is told that it is read-only, not why.
  if (notice.onBill) return <OnBillNote />;
  // MUT-731 (Basel Q5): read-only because the person keeps another business active on Starter; Change is in Billing.
  if (notice.planLimit) return <PlanLimitNote />;
  // MUT-731 (wireframe 4, 13540 Q3): read-only after a cancel offers the free plan beside Subscribe.
  if (notice.source === 'STRIPE' && coverage?.covered && coverage.continueFree) return <CancelledNote coverage={coverage} />;

  const body =
    notice.source === 'TRIAL' && notice.locksAt
      ? t('hosted.billing.gate.readOnlyTrial', { date: formatInstant(notice.locksAt, language) })
      : t(notice.source === 'STRIPE' ? 'hosted.billing.gate.readOnlyPaid' : 'hosted.billing.gate.readOnlyNone');
  return (
    <section className="hp-banner hp-banner-info hp-lapse-banner" aria-label={t('hosted.billing.gate.label')}>
      <LockIcon className="hp-banner-icon" />
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{t('hosted.billing.gate.readOnlyTitle')}</p>
        {!coverage?.closed && <p>{coverage && !coverage.covered ? t('hosted.billing.gate.notYours') : body}</p>}
        <OfferAboveSubscribe coverage={coverage} />
        <div className="hp-lapse-banner-actions">
          <SubscribeAction coverage={coverage} size="sm" />
          <Button variant="secondary" size="sm" onClick={drawers.openYourData}>
            {t('hosted.billing.gate.download')}
          </Button>
        </div>
      </div>
    </section>
  );
}

/**
 * MUT-731 (wireframe 4): the lapse banner keeps its place and lock icon; Starter's limits in one line right above the
 * choice, Continue free on Starter as the second button, Download my records as a text button (three equal buttons
 * would compete).
 */
function CancelledNote({ coverage }: { coverage: Coverage }) {
  const t = useT();
  const drawers = useAccountDrawers();
  const taxAuthority = someBusinessOffers(useMe(), 'CLEARANCE');
  return (
    <section className="hp-banner hp-banner-info hp-lapse-banner" aria-label={t('hosted.billing.gate.label')} data-testid="lapse-cancelled">
      <LockIcon className="hp-banner-icon" />
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{t('hosted.billing.gate.readOnlyEndedTitle')}</p>
        {!coverage.closed && <p>{t('hosted.billing.gate.readOnlyPaidStarter')}</p>}
        {taxAuthority ? (
          <p className="hp-starter-fine">{t('hosted.billing.gate.starterLimits')}</p>
        ) : (
          <>
            <p className="hp-starter-fine">{t('hosted.plan.starter.includes')}</p>
            <p className="hp-starter-fine">{t('hosted.plan.starter.monthly')}</p>
          </>
        )}
        <OfferAboveSubscribe coverage={coverage} />
        <div className="hp-lapse-banner-actions">
          <SubscribeAction coverage={coverage} size="sm" />
          <ContinueFreeOnStarter size="sm" />
          <button type="button" className="hp-link-button" onClick={drawers.openYourData}>
            {t('hosted.billing.gate.download')}
          </button>
        </div>
      </div>
    </section>
  );
}

/** MUT-2630: the way back to the business's bill page, where its plan is bought or its card fixed. */
function BillPageNote({ profileId, bought }: { profileId: string; bought: boolean }) {
  const t = useT();
  const closed = usePaymentsClosed();
  return (
    <section className="hp-banner hp-banner-info hp-lapse-banner" aria-label={t('hosted.billing.gate.label')} data-testid="lapse-bill-page">
      <LockIcon className="hp-banner-icon" />
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{t('hosted.billing.gate.readOnlyTitle')}</p>
        {(bought || !closed) && (
          <div className="hp-lapse-banner-actions">
            <a className="hp-link-button" href={bought ? billPageUrl(profileId) : buyPlanUrl(profileId, 'month')} onClick={trackBillOpened}>
              {t(bought ? 'hosted.billing.action.manage' : 'hosted.billing.business.buy')}
            </a>
          </div>
        )}
      </div>
    </section>
  );
}

/** MUT-2813: the bill is another person's, so there is nothing to press but the records. */
function OnBillNote() {
  const t = useT();
  const drawers = useAccountDrawers();
  return (
    <section className="hp-banner hp-banner-info hp-lapse-banner" aria-label={t('hosted.billing.gate.label')} data-testid="lapse-on-bill">
      <LockIcon className="hp-banner-icon" />
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{t('hosted.billing.gate.readOnlyTitle')}</p>
        <div className="hp-lapse-banner-actions">
          <Button variant="secondary" size="sm" onClick={drawers.openYourData}>
            {t('hosted.billing.gate.download')}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** MUT-731 (Basel Q5): a business kept read-only for Starter's count; Billing's Active business row switches it. */
function PlanLimitNote() {
  const t = useT();
  const drawers = useAccountDrawers();
  return (
    <section className="hp-banner hp-banner-info hp-lapse-banner" aria-label={t('hosted.billing.gate.label')} data-testid="lapse-plan-limit">
      <LockIcon className="hp-banner-icon" />
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{t('hosted.billing.gate.readOnlyTitle')}</p>
        <p>{t('hosted.billing.pickActive.body')}</p>
        <div className="hp-lapse-banner-actions">
          <Button variant="secondary" size="sm" onClick={() => drawers.openBilling()}>
            {t('hosted.billing.starter.changeActive')}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** MUT-2420 (ADR-785, wireframe 4): read-only until an owner confirms the billing address. Anyone else sees why, with nothing to press. */
function DetailsDueNote({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const drawers = useProfileDrawers();
  const told = useRef(false);
  const owner = profile.owned === true;
  useEffect(() => {
    if (told.current || !owner) return;
    told.current = true;
    void trackPortal('billing_details_prompt_shown', { state: 'read_only' });
  }, [owner]);
  return (
    <section className="hp-banner hp-banner-info hp-lapse-banner" aria-label={t('hosted.billingAddress.title')} data-testid="lapse-details-due">
      <LockIcon className="hp-banner-icon" />
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{t('hosted.billingAddress.readOnly')}</p>
        {owner && (
          <div className="hp-lapse-banner-actions">
            <Button size="sm" onClick={() => drawers.openBillingAddress(profile.id)}>
              {t('hosted.billingAddress.confirm')}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * MUT-532: a paused plan is read-only until it restarts on its own. It says so, never "your subscription has ended",
 * and offers no Subscribe or offer line: Resume now lives in Billing, with what it charges today.
 */
function PausedNote({ notice, resumable }: { notice: Extract<LapseNotice, { kind: 'paused' }>; resumable: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const drawers = useAccountDrawers();
  return (
    <section className="hp-banner hp-banner-info hp-lapse-banner" aria-label={t('hosted.billing.gate.label')}>
      <LockIcon className="hp-banner-icon" />
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{t('hosted.billing.chip.paused')}</p>
        <p>{t('hosted.billing.gate.readOnlyPaused', { date: notice.until ? formatInstant(notice.until, language) : '' })}</p>
        <div className="hp-lapse-banner-actions">
          {/* Only the person whose plan it is can resume it (a co-owner's profile is paid by its creator). */}
          {resumable && (
            <Button variant="primary" size="sm" onClick={() => drawers.openBilling()}>
              {t('hosted.billing.action.resumeNow')}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={drawers.openYourData}>
            {t('hosted.billing.gate.download')}
          </Button>
        </div>
      </div>
    </section>
  );
}

/**
 * Subscribe where this person's payment covers the profile and a price exists; Billing (which explains) when no price
 * can be bought or the coverage couldn't be read (review: never leave the person with nothing to press); nothing for a
 * profile someone else pays for.
 */
function SubscribeAction({ coverage, size }: { coverage: Coverage | null; size?: 'sm' }) {
  const t = useT();
  const drawers = useAccountDrawers();
  if (coverage && !coverage.covered) return null;
  const subscribe = coverage?.sellable === true;
  return (
    <Button variant="primary" size={size} onClick={() => drawers.openBilling(subscribe ? 'subscribe' : undefined)}>
      {subscribe ? t('hosted.billing.gate.subscribe') : t('hosted.billing.title')}
    </Button>
  );
}

/** The whole page of a LOCKED profile (the one full-page state the portal has, by design: ticket AC4). */
export function LockedScreen({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const drawers = useAccountDrawers();
  const coverage = useCoverage(profile.id);
  const theirs = coverage !== null && !coverage.covered;
  return (
    <div className="hp-empty hp-locked" role="region" aria-labelledby="hp-locked-title">
      <span className="hp-locked-icon" aria-hidden="true">
        <LockIcon className="hp-banner-icon" />
      </span>
      <h2 id="hp-locked-title">{t(coverage?.closed ? 'hosted.billing.gate.readOnlyEndedTitle' : 'hosted.billing.gate.lockedTitle')}</h2>
      {!coverage?.closed && <p>{t(theirs ? 'hosted.billing.gate.lockedNotYours' : 'hosted.billing.gate.lockedBody')}</p>}
      <OfferAboveSubscribe coverage={coverage} />
      <div className="hp-locked-actions">
        <SubscribeAction coverage={coverage} />
        <Button variant="secondary" onClick={drawers.openYourData}>
          {t('hosted.billing.gate.download')}
        </Button>
      </div>
    </div>
  );
}
