import { useEffect, useRef } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage, useT } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import { billingAddressDue } from '../data/jurisdiction';
import { formatLongDay } from '../format/dates';
import { useOptionalProfile } from '../session/me';
import { useProfileDrawers } from '../shell/ProfileDrawers';

/**
 * MUT-2420 (ADR-785, wireframe 4): an existing business whose owner hasn't confirmed its billing address is asked on
 * Home until they do, with the last day where there is one. Past that day the read-only banner asks instead.
 */
export function BillingAddressNotice() {
  const profile = useOptionalProfile();
  if (!profile || !billingAddressDue(profile) || profile.billing?.detailsDue) return null;
  return <Notice key={profile.id} profileId={profile.id} confirmBy={profile.jurisdiction?.confirmBy ?? null} />;
}

function Notice({ profileId, confirmBy }: { profileId: string; confirmBy: string | null }) {
  const t = useT();
  const { language } = useLanguage();
  const drawers = useProfileDrawers();
  const told = useRef(false);
  useEffect(() => {
    if (told.current) return;
    told.current = true;
    void trackPortal('billing_details_prompt_shown', { state: 'open' });
  }, []);
  return (
    <section className="hp-banner hp-banner-info hp-lapse-banner" aria-label={t('hosted.billingAddress.title')} data-testid="billing-address-notice">
      <div className="hp-lapse-banner-body">
        <p className="hp-lapse-banner-title">{confirmBy ? t('hosted.billingAddress.confirmBy', { date: formatLongDay(`${confirmBy}T12:00:00`, language) }) : t('hosted.billingAddress.confirmTitle')}</p>
        <div className="hp-lapse-banner-actions">
          <Button size="sm" onClick={() => drawers.openBillingAddress(profileId)}>
            {t('hosted.billingAddress.confirm')}
          </Button>
        </div>
      </div>
    </section>
  );
}
