import type { ReactNode } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import type { HostedProfile, Me } from '../api/client';
import { countryName } from '../data/countries';
import { billingAddressDue } from '../data/jurisdiction';
import { isBusinessProfile } from '../data/profileKind';
import { useMe } from '../session/me';
import { useProfileDrawers } from '../shell/ProfileDrawers';
import { BillingAccountRow } from './BillingAddressFields';
import { RowButton, RowGroup } from './YouRows';
import { useShownName } from '../data/businessName';

/** The businesses whose billing address this person keeps: their own, where the server asks for one. */
const billedProfilesOf = (me: Pick<Me, 'profiles'>): HostedProfile[] => me.profiles.filter((p) => p.owned === true && isBusinessProfile(p) && Boolean(p.jurisdiction));

/** MUT-2420 (ADR-785, wireframe 5): one business's billing address: its country, or that it waits to be confirmed. */
export function BillingAddressRow({ profile, label }: { profile: HostedProfile; label: ReactNode }) {
  const { t, language } = useLanguage();
  const drawers = useProfileDrawers();
  const country = profile.jurisdiction?.country;
  const sub = billingAddressDue(profile) ? t('hosted.billingAddress.confirmTitle') : country ? countryName(country, language) : undefined;
  return (
    <RowButton
      label={label}
      {...(sub ? { sub } : {})}
      onClick={() => drawers.openBillingAddress(profile.id)}
      tail={
        <span className="hp-you-row-tail" aria-hidden="true">
          ›
        </span>
      }
    />
  );
}

/** Billing's own part: every business's address, and the one account that pays for them all. */
export function BillingAddresses() {
  const bizName = useShownName();
  const { t } = useLanguage();
  const me = useMe();
  const profiles = billedProfilesOf(me);
  if (profiles.length === 0) return null;
  return (
    <>
      <RowGroup label={t('hosted.billingAddress.title')}>
        {profiles.map((profile) => (
          <BillingAddressRow key={profile.id} profile={profile} label={<bdi>{bizName(profile)}</bdi>} />
        ))}
      </RowGroup>
      <BillingAccountRow me={me} />
    </>
  );
}
