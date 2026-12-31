import { useLanguage, useT } from '../../lib/i18n/core';
import type { Currency, HostedProfile } from '../api/client';
import { useProjectDirectory } from '../data/queries';
import { formatDay } from '../format/dates';
import { SettleEntryRow } from './SettleEntryRow';
import type { SettleRow } from './settleRows';
import type { IncomePaysState } from './useIncomePays';

/**
 * MUT-2786: on a Malafat firm whose money MTB3A owns, Add income shows what the client owes and what this amount pays,
 * oldest first. Untouched, an amount that fits what is due covers it in order; more than that covers nothing until the
 * person picks, so a retainer paid ahead stays loose money. The rows are Record payment's.
 */
export function IncomePays({ profile, pays, currency, error }: { profile: HostedProfile; pays: IncomePaysState; currency: Currency; error: string | null }) {
  const t = useT();
  const { language } = useLanguage();
  const projects = useProjectDirectory(profile.id, undefined, 'all');
  if (pays.ordered.length === 0) return null;
  const titleOf = ({ receivable: r }: SettleRow) => r.title ?? (r.projectId ? projects.data?.get(r.projectId)?.name : undefined) ?? t('hosted.settleClient.untitled', { date: formatDay(r.dueDate, language) });
  return (
    <fieldset className="hp-settle-rows" data-testid="income-pays">
      <legend className="form-label">{t('hosted.settleClient.legend')}</legend>
      <ul className="hp-settle-list">
        {pays.ordered.map(({ entry, future }) => (
          <SettleEntryRow key={entry.id} row={entry} title={titleOf(entry)} currency={currency} future={future} selected={pays.selectedIds.has(entry.id)} allocation={pays.allocation} onToggle={pays.toggle} />
        ))}
      </ul>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
