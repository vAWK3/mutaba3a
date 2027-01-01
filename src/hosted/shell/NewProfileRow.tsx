import { useEffect } from 'react';
import { useLanguage, useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { trackPlanEvent } from '../analytics/portalAnalytics';
import { AskUsForBusiness } from '../components/AskUsForBusiness';
import { RowButton } from '../components/YouRows';
import { atProfileCap, businessLimitOf, canCreateProfile, paysPerBusiness } from '../data/profileRules';
import { nextPlanOf } from '../data/planUsage';
import { useIncludedAccount } from '../data/useIncludedAccount';
import { usePaymentsClosed } from '../data/usePaymentsClosed';
import { formatInstant } from '../format/dates';
import { usePortalNav } from '../session/features';
import { useMe } from '../session/me';
import { useAccountDrawers } from './AccountDrawers';
import { useProfileDrawers } from './ProfileDrawers';

/**
 * The sheet's New profile row. BAR-76 (layout A, bar-37-1221110959): where a plan caps the person's businesses the row
 * carries the count before the tap ("2 of 3 businesses"); at the cap it is inert with Change plan beside it (Billing,
 * existing; none above Firm; MUT-2607: an included account gets who to ask instead). Elsewhere, MUT-182's profile count at the flat cap, or the lapse gate's line.
 */
export function NewProfileRow() {
  const t = useT();
  const { language } = useLanguage();
  const tp = useTp();
  const me = useMe();
  const nav = usePortalNav();
  const drawers = useProfileDrawers();
  const account = useAccountDrawers();
  const limit = businessLimitOf(me);
  const canCreate = canCreateProfile(me);
  // MUT-2630: where the next business is bought on its own, the cap is not a wall: no count, no plan change.
  const perBusiness = paysPerBusiness(me);
  const next = limit?.atCap && !perBusiness ? nextPlanOf(limit.plan) : null;
  const included = useIncludedAccount();
  const closed = usePaymentsClosed();
  useEffect(() => {
    if (limit?.atCap) trackPlanEvent('plan_cap_reached', { limit: 'businesses', plan: limit.plan, place: 'new_profile_row' });
  }, [limit?.atCap, limit?.plan]);

  // MUT-896: the person's own plan is on their personal profile.
  const own = me.profiles.find((p) => p.isPersonalDefault)?.billing;
  const pausedUntil = own?.paused === true ? own.until : null;
  const sub = perBusiness && canCreate
    ? undefined
    : limit
    ? t('hosted.billing.usage.businesses', { used: String(limit.owned), cap: String(limit.cap) })
    : atProfileCap(me)
      ? tp('hosted.profiles.used', me.limits.maxOwnedProfiles, { owned: String(me.limits.ownedProfiles) })
      : !canCreate
        ? pausedUntil
          ? t('hosted.billing.gate.newProfileBlockedPaused', { date: formatInstant(pausedUntil, language) })
          : t(closed ? 'hosted.billing.gate.readOnlyEndedTitle' : 'hosted.billing.gate.newProfileBlocked')
        : undefined;
  const row = <RowButton tone="action" inert={!canCreate} label={t(nav ? 'hosted.nav.addBusiness' : 'hosted.shell.switcher.newProfile')} sub={sub} onClick={drawers.openNew} />;
  if (limit?.atCap && included && !perBusiness) {
    return (
      <div className="hp-profile-row-gear hp-new-profile-row" data-testid="new-profile-row">
        {row}
        <AskUsForBusiness className="hp-link-button hp-new-profile-change" />
      </div>
    );
  }
  if (!limit || !next || closed) return row;

  const changePlan = () => {
    trackPlanEvent('plan_upgrade_chosen', { from: limit.plan, to: next, place: 'new_profile_row' });
    // MUT-734: a subscriber changes plan in Billing; Starter subscribes there.
    if (limit.plan === 'starter') account.openUpgrade(next);
    else account.openChangePlan(next);
  };
  return (
    <div className="hp-profile-row-gear hp-new-profile-row" data-testid="new-profile-row">
      {row}
      <button type="button" className="hp-link-button hp-new-profile-change" onClick={changePlan} data-testid="new-profile-change-plan">
        {t('hosted.billing.change.title')}
      </button>
    </div>
  );
}
