import { useId } from 'react';
import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { formatMonth } from '../../format/ledger';

/**
 * MUT-312 (DR3, U6): "{Month} not closed" on Home for an owner or a bookkeeper of a firm that closes its months, from
 * the 5th of the month after (calm, not on the 1st). No amounts. It opens Firm › Month close.
 */
export function NotClosedGroup({ profileId, month }: { profileId: string; month: string }) {
  const { t, language } = useLanguage();
  const id = useId();
  return (
    <section className="hp-home-group" aria-labelledby={id} data-testid="home-not-closed">
      <div className="hp-home-group-head">
        <h2 id={id}>
          <Link to={`/p/${profileId}/firm/close`}>{t('hosted.close.home', { month: formatMonth(month, language) })}</Link>
        </h2>
      </div>
    </section>
  );
}
