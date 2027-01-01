import { useLanguage } from '../../lib/i18n/core';
import { formatDate } from '../../lib/utils';
import type { EarlierAccess } from '../data/earlierAccess';

/**
 * MUT-2781 (ADR-834): shown in an invite form when the address had access to this business before: what it had, and what
 * the new role sees. Sending again confirms; only the new role is given, so there is no choice to offer.
 */
export function EarlierAccessNotice({ earlier, invitedAs }: { earlier: EarlierAccess; invitedAs: EarlierAccess['role'] }) {
  const { t, language } = useLanguage();
  const role = earlier.role === 'ACCOUNTANT' ? t('hosted.earlierAccess.accountant') : t(`hosted.members.firmRole.${earlier.role}`);
  const had = earlier.from && earlier.until
    ? t('hosted.earlierAccess.hadBetween', { role, from: formatDate(earlier.from, language), until: formatDate(earlier.until, language) })
    : t('hosted.earlierAccess.had', { role });
  return (
    <div className="hp-banner" role="status" data-testid="earlier-access">
      <span>
        {had} {t(invitedAs === 'SUBMITTER' ? 'hosted.earlierAccess.seesOwn' : 'hosted.earlierAccess.seesAll')}
      </span>
    </div>
  );
}
