import { Link } from '@tanstack/react-router';
import { Badge } from '../../components/ui/Badge';
import { useLanguage } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { formatMonth } from '../format/ledger';
import { ErrorIcon } from '../../components/icons/generated';

/**
 * MUT-312 (DR4, ux §3.3): a write refused because its month is closed. Inline in the open drawer or row, naming the
 * month, never a toast alone; an owner also gets "Reopen {month}" (Firm › Month close). The form keeps every field.
 */

export function ClosedMonthNotice({ month, profile, className }: { month: string; profile: Pick<HostedProfile, 'id' | 'role'>; className?: string }) {
  const { t, language } = useLanguage();
  const name = formatMonth(month, language);
  return (
    <div className={`hp-banner hp-banner-error${className ? ` ${className}` : ''}`} role="alert" data-testid="closed-month-notice">
      <ErrorIcon className="hp-banner-icon" />
      <span>
        {profile.role === 'OWNER' ? t('hosted.close.refusedOwner', { month: name }) : t('hosted.close.refused', { month: name })}
        {profile.role === 'OWNER' && (
          <>
            {' '}
            <Link to={`/p/${profile.id}/firm/close`} className="hp-link-button">
              {t('hosted.close.reopenMonth', { month: name })}
            </Link>
          </>
        )}
      </span>
    </div>
  );
}

/** MUT-1452: an Owed's or a Received's date in a closed month, with the Closed pill beside it. */
export function ClosedDate({ date, testId }: { date: string; testId: string }) {
  const { t } = useLanguage();
  return (
    <>
      {date}{' '}
      <Badge variant="neutral" size="sm" className="hp-pill-closed" data-testid={testId}>
        {t('hosted.close.closed')}
      </Badge>
    </>
  );
}
