import { isMalafatMoney, ownsItsRecords } from '../data/profileRules';
import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { incomeAffordancesFor } from '../data/incomeAffordances';
import { LockIcon } from '../../components/icons/generated';

/**
 * Income views explain why nothing can be edited (hosted-portal.md §7.4), in the
 * IncomeDrawer locked-notice pattern: reason and next step, `role="note"`. The
 * reason comes from the profile the server described, not a hard-coded list.
 *
 * A profile the user owns (MUT-93's personal one, or one they created,
 * MUT-182) is checked before the read-write early return. Since MUT-133 it can
 * write income from the portal, so it gets no notice, the rule every other
 * writable profile already follows (design review 12A). The personal copy
 * remains only as the fallback for an owned profile whose published rules ever
 * offer no income writes.
 */
export function ReadOnlyNotice({ profile }: { profile: HostedProfile }) {
  const t = useT();
  // MUT-712: on a Malafat firm the role decides; a role that records no income gets the one line, anything else none.
  if (isMalafatMoney(profile)) {
    if (incomeAffordancesFor(profile).kinds.length > 0) return null;
    return (
      <p className="hp-readonly" role="note">
        <LockIcon className="hp-banner-icon" />
        <span>{t('hosted.readOnly.role')}</span>
      </p>
    );
  }
  if (ownsItsRecords(profile)) {
    if (incomeAffordancesFor(profile).kinds.length > 0) return null;
    return (
      <p className="hp-readonly" role="note">
        <LockIcon className="hp-banner-icon" />
        <span>{t('hosted.readOnly.personal')}</span>
      </p>
    );
  }
  if (profile.access.payments === 'read-write') return null;
  return (
    <p className="hp-readonly" role="note">
      <LockIcon className="hp-banner-icon" />
      <span>{t(profile.writerOfRecord === 'MALAFAT' ? 'hosted.readOnly.malafat' : 'hosted.readOnly.none')}</span>
    </p>
  );
}
