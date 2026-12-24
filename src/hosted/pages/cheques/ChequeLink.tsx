import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate } from '../../../lib/utils';
import type { Cheque, HostedProfile } from '../../api/client';
import { useChequesPlace } from './chequesPlace';

/** MUT-2549: from a payment, bill payment or expense to its cheque's record on the Cheques page; nothing while the page is off for this profile. */
export function ChequeLink({ profile, cheque }: { profile: Pick<HostedProfile, 'id' | 'business' | 'role'>; cheque: Pick<Cheque, 'id' | 'number' | 'direction'> }) {
  const { t } = useLanguage();
  const place = useChequesPlace(profile);
  if (!place) return null;
  return (
    <Link className="hp-link-button" data-testid="cheque-link" to={`/p/${profile.id}/cheques` as never} search={{ ...(cheque.direction === 'ISSUED' ? { list: 'to' } : {}), cheque: cheque.id } as never}>
      {t('hosted.cheques.cheque')} <bdi dir="ltr">{isolate(cheque.number)}</bdi> ›
    </Link>
  );
}
