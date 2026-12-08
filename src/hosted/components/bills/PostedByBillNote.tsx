import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { LockIcon } from '../../../components/icons/generated';

/**
 * MUT-309 (S10, AC8; D7, ADR-360 d3): the top of an expense a bill payment posted. It says which vendor's bill it came
 * from, links to that bill, and why nothing here can change (only reversing the payment does).
 */
export function PostedByBillNote({ profileId, billId, vendor }: { profileId: string; billId: string; vendor: string }) {
  const { t } = useLanguage();
  return (
    <div className="hp-posted-by-bill" role="note">
      <p className="hp-readonly">
        <LockIcon className="hp-banner-icon" />
        <span>{t('hosted.bills.posted.lock')}</span>
      </p>
      <p className="hp-posted-by-bill-line">
        <span>{t('hosted.bills.posted.from', { vendor })}</span>
        <Link to={`/p/${profileId}/expenses`} search={{ view: 'bills', bill: billId }} className="hp-link-button press">
          {t('hosted.bills.posted.open')}
        </Link>
      </p>
    </div>
  );
}
